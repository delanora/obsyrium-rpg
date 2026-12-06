/** Lote de áreas PHB 2014: servidor e cluster próprios, sem dados da campanha. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {prisma} from '../config/prisma.js';
import {signToken} from '../lib/jwt.js';
import {seedSpellRepertoire,grantCastingComponents} from './spell-slot-fixtures.js';
import {resolveSaveDamagePending} from '../modules/spells/execution/save-damage-resolution.js';
const url=new URL(process.env.DATABASE_URL!);assert.equal(url.port,'55439');assert.equal(url.searchParams.get('schema'),'smoke_cure_wounds');
const sentinel:any[]=await prisma.$queryRawUnsafe("SELECT current_setting('data_directory') AS directory,current_schema() AS schema");assert.equal(sentinel[0].directory,'/tmp/obsyrium-cura-pg');assert.equal(sentinel[0].schema,'smoke_cure_wounds');assert.equal(await prisma.user.count(),0);assert.equal(await prisma.combat.count(),0);
const regioes: string[] = [], localidades: string[] = [];
const users:string[]=[],chars:string[]=[],creatures:string[]=[],combats:string[]=[],scenes:string[]=[];let checks=0;const check=(label:string,b:unknown)=>{assert.ok(b,label);checks++;};
try{
 const make=async(role:'PLAYER'|'MASTER')=>{const u=await prisma.user.create({data:{username:'area_lote_'+randomUUID(),passwordHash:'fixture',displayName:'Área Fixture',role}});users.push(u.id);const c=await prisma.character.create({data:{userId:u.id,name:role==='MASTER'?'Mestre Fixture':'Conjurador Fixture',intelligence:16,hpCurrent:1000,hpMax:1000,classes:[{classKey:'wizard',level:17}]}});chars.push(c.id);return{u,c,token:signToken({sub:u.id,username:u.username,displayName:u.displayName,role})};};
 const owner=await make('PLAYER'),ally=await make('PLAYER'),master=await make('MASTER');
 await seedSpellRepertoire({characterId:owner.c.id,classKey:'wizard',spellIds:['burning-hands','lightning-bolt','cone-of-cold']});
 await grantCastingComponents({characters:[owner.c.id]});
 const gear=(await prisma.character.findUniqueOrThrow({where:{id:owner.c.id}})).inventory;
 const template=await prisma.creature.create({data:{name:'Criatura Área Fixture',hpCurrent:1000,hpMax:1000,speed:9}});creatures.push(template.id);
 const hiddenTemplate=await prisma.creature.create({data:{name:'SEGREDO_AREA_FIXTURE',hpCurrent:1000,hpMax:1000,speed:9}});creatures.push(hiddenTemplate.id);
 const regiao = await prisma.region.create({ data: { name: 'Região da fixture' } }); regioes.push(regiao.id);
 const localidade = await prisma.locality.create({ data: { name: 'Localidade da fixture', regionId: regiao.id } }); localidades.push(localidade.id);
 const scene=await prisma.scene.create({data:{localityId:localidade.id,name:'Cena Áreas Fixture',spatialConfig:{mode:'grid-2d',widthFeet:200,heightFeet:100,cellSizeFeet:5}}});scenes.push(scene.id);
 const combat=await prisma.combat.create({data:{status:'ACTIVE',sceneId:scene.id,round:1,currentIndex:0,turnSequence:1,combatants:{create:[
 {kind:'CHARACTER',characterId:owner.c.id,ownerUserId:owner.u.id,name:owner.c.name,initiative:30,dexterityMod:0,spatialPosition:{xFeet:20,yFeet:20},elevationFeet:0,turnEconomy:{actionsGranted:1,actionsUsed:0,movementBudget:9}},
 {kind:'CHARACTER',characterId:ally.c.id,ownerUserId:ally.u.id,name:'Aliado Fixture',initiative:20,dexterityMod:0,spatialPosition:{xFeet:35,yFeet:20},elevationFeet:0},
 {kind:'CREATURE',creatureId:template.id,name:'Referência A',initiative:10,dexterityMod:0,hpCurrent:1000,hpMax:1000,spatialPosition:{xFeet:30,yFeet:20},elevationFeet:0},
 {kind:'CREATURE',creatureId:template.id,name:'Referência B',initiative:9,dexterityMod:0,hpCurrent:1000,hpMax:1000,spatialPosition:{xFeet:60,yFeet:20},elevationFeet:0},
 {kind:'CREATURE',creatureId:hiddenTemplate.id,name:hiddenTemplate.name,initiative:8,dexterityMod:0,hpCurrent:1000,hpMax:1000,spatialPosition:{xFeet:30,yFeet:25},elevationFeet:0,spatialVisibility:'master-only'},
 {kind:'CREATURE',creatureId:template.id,name:'Fora da área',initiative:7,dexterityMod:0,hpCurrent:1000,hpMax:1000,spatialPosition:{xFeet:0,yFeet:20},elevationFeet:0},
 ]}},include:{combatants:true}});combats.push(combat.id);
 const source=combat.combatants.find(c=>c.characterId===owner.c.id)!,ref=combat.combatants.find(c=>c.name==='Referência A')!,ref2=combat.combatants.find(c=>c.name==='Referência B')!,hidden=combat.combatants.find(c=>c.creatureId===hiddenTemplate.id)!;
 const http=async(path:string,body?:unknown,token=owner.token)=>{const r=await fetch('http://127.0.0.1:3309/api'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json() as any};};
 const sourceRow=()=>prisma.character.findUniqueOrThrow({where:{id:owner.c.id}});
 const economy=async()=>(await prisma.combatant.findUniqueOrThrow({where:{id:source.id}})).turnEconomy as any;
 const reset=async()=>{
  assert.equal(await prisma.pendingEffectSave.count({where:{casterEntityId:{in:chars},status:'pending'}}),0);
  const c=await sourceRow();await prisma.character.update({where:{id:c.id},data:{intelligence:16,classes:[{classKey:'wizard',level:17}],spells:{...c.spells as any,slotsUsed:{}},inventory:gear as any,mechanicalState:{},version:{increment:1}}});
  for(const id of chars)await prisma.character.update({where:{id},data:{hpCurrent:1000,hpMax:1000,hpTemp:0,deathState:{},mechanicalState:{},raceResistances:[],version:{increment:1}}});
  await prisma.combatant.update({where:{id:source.id},data:{turnEconomy:{actionsGranted:1,actionsUsed:0,movementBudget:9}}});
  await prisma.combatant.updateMany({where:{combatId:combat.id,kind:'CREATURE'},data:{hpCurrent:1000,hpMax:1000,mechanicalState:{},deathState:{}}});
  for(const unit of combat.combatants)await prisma.combatant.update({where:{id:unit.id},data:{spatialPosition:unit.spatialPosition as any}});
 };
 const body=(spellId:string,level:number)=>({operationId:randomUUID(),spellId,caster:{kind:'character',id:owner.c.id},targets:[],castingResource:{kind:'spell-slot',level},areaPlacement:{requestedOrigin:{kind:'self'},direction:{kind:'toward-entity',entity:{kind:'combatant',id:ref.id}},includeOrigin:false}});
 const approve=async(id:string)=>{
  const all=await http('/spells/intents',undefined,master.token),intent=all.data.intents.find((i:any)=>i.id===id);assert.ok(intent,JSON.stringify(all));
  const decisions=intent.area?.requiredDecisions.map((key:string)=>({targetKey:key,affected:key!==`combatant:${combat.combatants.find(c=>c.name==='Fora da área')!.id}`&&key!==`character:${owner.c.id}`}))??[];
  return http(`/spells/intents/${id}/approve`,{spatialConfirmation:{withinRange:true,sight:true,clearPath:true,groupDistance:true,origin:true},unknownTargetDecisions:decisions},master.token);
 };
 const cast=async(request:any)=>{
  const first=await http('/spells/cast',request);assert.ok([201,202].includes(first.status),JSON.stringify(first));
  if(first.status===202){
   check('intenção não cobra espaço nem Ação',(await economy()).actionsUsed===0&&(((await sourceRow()).spells as any).slotsUsed?.[String(request.castingResource.level)]??0)===0);
   check('intenção do jogador oculta candidatos',first.data.intent.area.candidates===null&&first.data.intent.area.requiredDecisions.length===0&&!JSON.stringify(first.data).includes(hidden.id)&&!JSON.stringify(first.data).includes(hiddenTemplate.name));
   const approved=await approve(first.data.intent.id);assert.equal(approved.status,201,JSON.stringify(approved));return{first,committed:approved,id:approved.data.cast.id};
  }
  return{first,committed:first,id:first.data.cast.id};
 };
 const finish=async(id:string,allFail=false)=>{
  const pendings=await prisma.pendingEffectSave.findMany({where:{spellCastId:id},orderBy:{id:'asc'}});assert.ok(pendings.length>0);
  for(let i=0;i<pendings.length;i++){
   await resolveSaveDamagePending(pendings[i]!.id,allFail?-100:pendings[i]!.targetEntityId===ally.c.id?100:-100,'Fixture',{roll:()=>3});
   if(i<pendings.length-1)check('barreira não aplica dano parcial',(await prisma.combatant.findUniqueOrThrow({where:{id:ref.id}})).hpCurrent===1000);
  }
  return (await prisma.spellCast.findUniqueOrThrow({where:{id}})).resolutionSnapshot as any;
 };
 const definitions=[['burning-hands',1,3,6,'dexterity','Fogo'],['lightning-bolt',3,8,6,'dexterity','Elétrico'],['cone-of-cold',5,8,8,'constitution','Frio']] as const;
 for(const [spellId,level,dice,sides,ability,type] of definitions){
  await reset();const options=await http(`/spells/cast-options/${owner.c.id}/${spellId}`);assert.equal(options.status,200,JSON.stringify(options));
  check(spellId+' opções de área',options.data.spell.executable&&options.data.targeting.every((t:any)=>t.kind==='area'&&t.origin.kind==='self'));
  check(spellId+' mantém instâncias distintas',options.data.targets.some((t:any)=>t.id===ref.id&&t.kind==='combatant')&&options.data.targets.some((t:any)=>t.id===ref2.id));
  check(spellId+' não oferece token oculto',!JSON.stringify(options.data).includes(hidden.id)&&!JSON.stringify(options.data).includes(hiddenTemplate.name));
  if(spellId==='burning-hands'&&process.env.AREA_OPTIONS_OUTPUT)writeFileSync(process.env.AREA_OPTIONS_OUTPUT,JSON.stringify(options.data));
  const request=body(spellId,level),r=await cast(request);check(spellId+' custo único',(await economy()).actionsUsed===1&&((await sourceRow()).spells as any).slotsUsed[String(level)]===1);
  const ps=await prisma.pendingEffectSave.findMany({where:{spellCastId:r.id}});check(spellId+' salvaguarda correta',ps.every(p=>p.ability===ability));check(spellId+' pode atingir aliado',ps.some(p=>p.targetEntityId===ally.c.id));check(spellId+' exclui conjurador por escolha',!ps.some(p=>p.targetEntityId===owner.c.id));
  const snap=await finish(r.id);check(spellId+' dados base corretos',snap.damageRoll.components[0].count===dice&&snap.damageRoll.components[0].sides===sides&&snap.damageType===type);
  check(spellId+' metade arredondada para baixo',snap.targets.find((t:any)=>t.target.id===ally.c.id).finalDamage===Math.floor(dice*3/2));
  check(spellId+' eventos individuais',new Set(snap.targets.map((t:any)=>t.eventId)).size===snap.targets.length);
  const before=(await prisma.combatant.findUniqueOrThrow({where:{id:ref.id}})).hpCurrent;
  const replay=await http('/spells/cast',request);check(spellId+' replay não cobra nem causa dano',replay.status===200&&replay.data.replayed&&(await economy()).actionsUsed===1&&(await prisma.combatant.findUniqueOrThrow({where:{id:ref.id}})).hpCurrent===before);
  check(spellId+' replay público não expõe ocultos',!JSON.stringify(replay.data).includes(hidden.id)&&!JSON.stringify(replay.data).includes(hiddenTemplate.name));
  check(spellId+' sem outra Ação',(await http('/spells/cast',body(spellId,level))).status===409);
  await reset();const up=await cast(body(spellId,level+1));const upSnap=await finish(up.id);check(spellId+' cresce pelo espaço',upSnap.damageRoll.components[0].count===dice+1);
 }
 await reset();check('jogador não escolhe os atingidos',(await http('/spells/cast',{...body('burning-hands',1),targets:[{kind:'character',id:ally.c.id}]})).status===400);
 check('não aceita largura inventada',(await http('/spells/cast',{...body('lightning-bolt',3),areaPlacement:{...body('lightning-bolt',3).areaPlacement,widthFeet:999}})).status===400);
 check('jogador não confirma geometria',(await http('/spells/cast',{...body('burning-hands',1),spatialConfirmation:{clearPath:true}})).status===403);
 check('direção oculta recusada',(await http('/spells/cast',{...body('burning-hands',1),areaPlacement:{...body('burning-hands',1).areaPlacement,direction:{kind:'toward-entity',entity:{kind:'combatant',id:hidden.id}}}})).status===404);
 check('sem direção não cobra',(await http('/spells/cast',{...body('burning-hands',1),areaPlacement:{requestedOrigin:{kind:'self'}}})).status===400&&(await economy()).actionsUsed===0);
 check('espaço abaixo do mínimo recusado',(await http('/spells/cast',body('cone-of-cold',1))).status>=400&&(await economy()).actionsUsed===0);
 await prisma.character.update({where:{id:owner.c.id},data:{inventory:[],version:{increment:1}}});check('material ausente bloqueia Raio',(await http('/spells/cast',body('lightning-bolt',3))).status===409&&(await economy()).actionsUsed===0);
 await reset();const frozen=await cast(body('lightning-bolt',4));const originalDC=(await prisma.pendingEffectSave.findFirstOrThrow({where:{spellCastId:frozen.id}})).dc;
 await prisma.character.update({where:{id:owner.c.id},data:{intelligence:2,classes:[{classKey:'wizard',level:1}],version:{increment:1}}});const frozenSnap=await finish(frozen.id);check('espaço e CD preservados após editar atributos',frozenSnap.damageRoll.components[0].count===9&&frozenSnap.targets.every((t:any)=>!t.save||t.save.dc===originalDC));
 await reset();await prisma.character.update({where:{id:ally.c.id},data:{raceResistances:['Fogo']}});const resisted=await cast(body('burning-hands',1));const resistedSnap=await finish(resisted.id);check('metade e resistência na ordem canônica',resistedSnap.targets.find((t:any)=>t.target.id===ally.c.id).finalDamage===2);
 // A geometria desconhecida exige decisões explícitas do Mestre; nunca escolhe por ele.
 await reset();await prisma.combatant.update({where:{id:ref2.id},data:{spatialPosition:{}}});const uncertain=await http('/spells/cast',body('burning-hands',1));assert.equal(uncertain.status,202,JSON.stringify(uncertain));
 const list=await http('/spells/intents',undefined,master.token),pending=list.data.intents.find((i:any)=>i.id===uncertain.data.intent.id);check('Mestre recebe nomes de candidatos',pending.area.candidates.some((c:any)=>c.name==='Referência B')&&pending.area.requiredDecisions.length>0);
 if(process.env.AREA_INTENT_OUTPUT)writeFileSync(process.env.AREA_INTENT_OUTPUT,JSON.stringify(pending));
 const missing=await http(`/spells/intents/${pending.id}/approve`,{spatialConfirmation:{origin:true,clearPath:true,withinRange:true,sight:true}},master.token);check('sem decidir desconhecidos não cobra',missing.status>=400&&(await economy()).actionsUsed===0);
 const approved=await approve(pending.id);assert.equal(approved.status,201,JSON.stringify(approved));await finish(approved.data.cast.id);await prisma.combatant.update({where:{id:ref2.id},data:{spatialPosition:{xFeet:60,yFeet:20}}});
 await reset();
 const held={...(gear as any[])[0],id:'held-fixture',name:'Arma Fixture',category:'Arma',slot:'hand1',details:{}};
 await prisma.character.update({where:{id:owner.c.id},data:{inventory:[held]}});
 const hands=await http(`/spells/cast-options/${owner.c.id}/burning-hands`);check('decisão do responsável: uma mão livre atende S',hands.data.components.somatic.available===true);
 const oneHand=await cast(body('burning-hands',1));await finish(oneHand.id);
 await reset();const raceBody=body('burning-hands',1);const pair=await Promise.all([http('/spells/cast',raceBody),http('/spells/cast',raceBody)]);check('requisições concorrentes usam a mesma intenção',pair.every(r=>[201,200,202].includes(r.status))&&(pair[0].data.intent?.id??pair[0].data.cast?.id)===(pair[1].data.intent?.id??pair[1].data.cast?.id));
 let raceId=pair[0].data.cast?.id;
 if(pair[0].data.intent){const all=await http('/spells/intents',undefined,master.token),intent=all.data.intents.find((i:any)=>i.id===pair[0].data.intent.id);const input={spatialConfirmation:{withinRange:true,sight:true,clearPath:true,groupDistance:true,origin:true},unknownTargetDecisions:intent.area.requiredDecisions.map((targetKey:string)=>({targetKey,affected:true}))};const approvals=await Promise.all([http(`/spells/intents/${intent.id}/approve`,input,master.token),http(`/spells/intents/${intent.id}/approve`,input,master.token)]);assert.ok(approvals.every(r=>[200,201].includes(r.status)),JSON.stringify(approvals));raceId=approvals[0].data.cast.id;check('aprovação concorrente não duplica cast',raceId===approvals[1].data.cast.id);}
 check('concorrência cobra um espaço e uma Ação',((await sourceRow()).spells as any).slotsUsed['1']===1&&(await economy()).actionsUsed===1);await finish(raceId);
 await reset();const failing=await cast(body('burning-hands',1));const saves=await prisma.pendingEffectSave.findMany({where:{spellCastId:failing.id},orderBy:{id:'asc'}});
 for(const p of saves.slice(0,-1))await resolveSaveDamagePending(p.id,-100,'Fixture',{roll:()=>3});
 assert.match(ref.id,/^[a-zA-Z0-9-]+$/);await prisma.$executeRawUnsafe(`CREATE FUNCTION smoke_cure_wounds.fixture_area_lote_damage() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${ref.id}' AND NEW."hpCurrent" < OLD."hpCurrent" THEN RAISE EXCEPTION 'falha controlada do lote de áreas'; END IF; RETURN NEW; END $$`);
 try{await prisma.$executeRawUnsafe('CREATE TRIGGER fixture_area_lote_damage BEFORE UPDATE ON smoke_cure_wounds.combatants FOR EACH ROW EXECUTE FUNCTION smoke_cure_wounds.fixture_area_lote_damage()');await assert.rejects(resolveSaveDamagePending(saves.at(-1)!.id,-100,'Fixture',{roll:()=>3}),/falha controlada do lote de áreas/);check('falha da barreira reverte dano de todos',(await prisma.combatant.findUniqueOrThrow({where:{id:ref.id}})).hpCurrent===1000&&(await prisma.character.findUniqueOrThrow({where:{id:ally.c.id}})).hpCurrent===1000);check('falha mantém custo comprometido e save pendente',(await economy()).actionsUsed===1&&((await sourceRow()).spells as any).slotsUsed['1']===1&&(await prisma.pendingEffectSave.findUniqueOrThrow({where:{id:saves.at(-1)!.id}})).status==='pending');}
 finally{await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS fixture_area_lote_damage ON smoke_cure_wounds.combatants');await prisma.$executeRawUnsafe('DROP FUNCTION smoke_cure_wounds.fixture_area_lote_damage()');}
 await finish(failing.id);check('retry da barreira conclui cast',(await prisma.spellCast.findUniqueOrThrow({where:{id:failing.id}})).status==='resolved');
 await reset();for(const unit of combat.combatants.filter(u=>u.id!==source.id))await prisma.combatant.update({where:{id:unit.id},data:{spatialPosition:{xFeet:180,yFeet:80}}});
 const empty=await cast(body('burning-hands',1));const emptyRow=await prisma.spellCast.findUniqueOrThrow({where:{id:empty.id}});check('área vazia fecha sem pendências',emptyRow.status==='resolved'&&emptyRow.outcome==='no-effect'&&await prisma.pendingEffectSave.count({where:{spellCastId:empty.id}})===0);check('área vazia mantém custo',(await economy()).actionsUsed===1&&((await sourceRow()).spells as any).slotsUsed['1']===1);
 await reset();
 const npc=await prisma.creature.create({data:{name:'Conjurador NPC Fixture',kind:'NPC',hpCurrent:1000,hpMax:1000,spellcastingProfile:{ability:'charisma',saveDc:15,attackBonus:7},spellRepertoire:{spellIds:['burning-hands']},spellcastingResources:{spellSlots:[{level:1,max:1}],pactSlot:null}}});creatures.push(npc.id);
 const npcUnit=await prisma.combatant.create({data:{combatId:combat.id,kind:'NPC',creatureId:npc.id,name:npc.name,initiative:99,dexterityMod:0,hpCurrent:1000,hpMax:1000,spatialPosition:{xFeet:20,yFeet:20},elevationFeet:0,turnEconomy:{actionsGranted:1,actionsUsed:0,movementBudget:9}}});await prisma.combat.update({where:{id:combat.id},data:{currentIndex:0}});
 const npcCast=await http('/spells/cast',{...body('burning-hands',1),caster:{kind:'combatant',id:npcUnit.id}},master.token);assert.ok([201,202].includes(npcCast.status),JSON.stringify(npcCast));const npcDone=npcCast.status===202?await approve(npcCast.data.intent.id):npcCast;assert.equal(npcDone.status,201,JSON.stringify(npcDone));const npcSnap=await finish(npcDone.data.cast.id);check('magia de nível de NPC não exige cantripScalingLevel',npcSnap.damageRoll.components[0].count===3);
 console.log(`${checks} verificações do lote de áreas aprovadas.`);
}finally{
 const ownCasts=await prisma.spellCast.findMany({where:{combatId:{in:combats}},select:{id:true}});
 await prisma.pendingEffectSave.deleteMany({where:{spellCastId:{in:ownCasts.map(c=>c.id)}}});
 const units=await prisma.combatant.findMany({where:{combatId:{in:combats}},select:{id:true}});
 await prisma.spellCastIntent.deleteMany({where:{casterEntityId:{in:[...chars,...units.map(u=>u.id)]}}});
 await prisma.spellCast.deleteMany({where:{combatId:{in:combats}}});await prisma.combat.deleteMany({where:{id:{in:combats}}});await prisma.scene.deleteMany({where:{id:{in:scenes}}});
 await prisma.locality.deleteMany({where:{id:{in:localidades}}});
 await prisma.region.deleteMany({where:{id:{in:regioes}}});
 await prisma.character.deleteMany({where:{id:{in:chars}}});await prisma.creature.deleteMany({where:{id:{in:creatures}}});await prisma.user.deleteMany({where:{id:{in:users}}});assert.equal(await prisma.user.count(),0);assert.equal(await prisma.combat.count(),0);await prisma.$disconnect();
}
