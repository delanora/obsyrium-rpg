/** Componentes reais de conjuração/adjudicação; Chromium e API simulada. */
import {build} from 'esbuild';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
const root=process.cwd(),options=JSON.parse(fs.readFileSync(process.env.AREA_OPTIONS_OUTPUT,'utf8')),intent=JSON.parse(fs.readFileSync(process.env.AREA_INTENT_OUTPUT,'utf8'));
options.resources=options.resources.filter(resource=>resource.level<=2);options.targeting=options.targeting.filter(targeting=>targeting.castAtLevel<=2);
const source=options.sources[0],dir=options.targets.find(target=>target.kind==='combatant');assert.ok(dir);assert.ok(intent.area.requiredDecisions.length);
const repertoire={characterId:'character-fixture',version:1,sources:[{source:{...source,label:'Mago Fixture'},mode:'spellbook-prepared',modeLabel:'Preparadas',maxSpellLevel:9,manualLimit:3,activeCount:1,plannedCount:1,hasPlan:false,planPending:false,entries:[{spellId:'burning-hands',name:options.spell.name,level:1,availabilityKind:'prepared',executable:true,active:true,planned:true,recorded:true,known:true,alwaysPrepared:false}],candidates:[]}]};
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'areas-conjuracao-browser-'));
await build({nodePaths:[path.join(root,'client/node_modules')],stdin:{resolveDir:path.join(root,'client'),loader:'tsx',contents:`import React from 'react';import{createRoot}from'react-dom/client';import{SpellRepertoirePanel}from'./src/components/SpellRepertoirePanel';import{MasterSpellIntentsPanel}from'./src/components/MasterSpellIntentsPanel';import './src/styles.css';import './src/fonts.css';createRoot(document.getElementById('root')).render(<main style={{maxWidth:740,padding:20,margin:'auto'}}>{location.pathname==='/mestre'?<MasterSpellIntentsPanel/>:<SpellRepertoirePanel characterId="character-fixture"/>}</main>);`},bundle:true,jsx:'automatic',external:['/archive/*','/creation/*','/brand/*','/fonts/*','/dice-tray/*'],outfile:path.join(temp,'app.js')});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright'),browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1200,height:1000}}),calls=[],errors=[];let master=false,approved=false;
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',async route=>{
  const request=route.request(),p=new URL(request.url()).pathname;
  if(p.startsWith('/api/spells/repertoire/'))return route.fulfill({json:repertoire});
  if(p.startsWith('/api/spells/cast-options/'))return route.fulfill({json:options});
  if(p==='/api/spells/intents')return route.fulfill({json:{intents:master&&!approved?[intent]:[]}});
  if(p==='/api/spells/cast'){calls.push(request.postDataJSON());return route.fulfill({status:201,json:{cast:{id:'cast-fixture'},pendingIds:[],replayed:false}});}
  if(p.endsWith('/approve')){calls.push(request.postDataJSON());approved=true;return route.fulfill({status:201,json:{cast:{id:'cast-fixture'}}});}
  if(p.startsWith('/api/'))throw new Error('Rota indevida '+p);
  if(p==='/'||p==='/mestre')return route.fulfill({contentType:'text/html',body:'<html data-theme="dark"><link rel="stylesheet" href="/app.css"><div id="root"></div><script src="/app.js"></script></html>'});
  if(p==='/app.js'||p==='/app.css')return route.fulfill({path:path.join(temp,p.slice(1)),contentType:p.endsWith('.js')?'text/javascript':'text/css'});
  const asset=path.join(root,'client/public',p);return fs.existsSync(asset)&&fs.statSync(asset).isFile()?route.fulfill({path:asset}):route.fulfill({status:404,body:''});
 });
 const configure=async()=>{await page.getByRole('button',{name:'Conjurar',exact:true}).click();await page.getByRole('combobox',{name:'Direção da área'}).waitFor();const flow=page.locator('.spell-cast-flow');assert.equal(await flow.getByText(/Alvos \d/).count(),0);await flow.locator('input[type="radio"]').first().check();assert.equal(await flow.getByRole('button',{name:'Conjurar',exact:true}).isDisabled(),true);await page.getByRole('combobox',{name:'Direção da área'}).selectOption(`${dir.kind}:${dir.id}`);assert.equal(await flow.getByRole('button',{name:'Conjurar',exact:true}).isEnabled(),true);return flow;};
 await page.goto('http://fixture.test/');const flow=await configure();await page.screenshot({path:path.join(temp,'jogador-desktop.png')});await flow.getByRole('button',{name:'Conjurar',exact:true}).click();await page.getByText('Conjuração realizada.',{exact:true}).waitFor();
 assert.deepEqual(calls[0].targets,[]);assert.deepEqual(calls[0].areaPlacement,{requestedOrigin:{kind:'self'},direction:{kind:'toward-entity',entity:{kind:dir.kind,id:dir.id}},includeOrigin:false});assert.equal(calls[0].castingResource.level,1);assert.ok(!JSON.stringify(calls[0]).includes('damage'));
 await page.reload();await page.setViewportSize({width:390,height:1000});await configure();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:path.join(temp,'jogador-celular.png')});
 master=true;await page.goto('http://fixture.test/mestre');const approve=page.getByRole('button',{name:'Aprovar',exact:true});await approve.waitFor();assert.equal(await approve.isDisabled(),true);
 for(const select of await page.getByRole('combobox').all())await select.selectOption('yes');for(const checkbox of await page.getByRole('checkbox').all())await checkbox.check();assert.equal(await approve.isEnabled(),true);await page.screenshot({path:path.join(temp,'mestre-celular.png')});await approve.click();await page.getByText('Nenhuma pendência.',{exact:true}).waitFor();assert.deepEqual(calls[1].unknownTargetDecisions,intent.area.requiredDecisions.map(targetKey=>({targetKey,affected:true})));
 assert.deepEqual(errors,[]);console.log('Chromium: direção, espaço, payload, celular e adjudicação do Mestre aprovados; '+temp);
}finally{await browser.close();}
