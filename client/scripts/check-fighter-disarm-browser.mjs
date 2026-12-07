/** Chromium com API simulada, sem acesso à campanha. */
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import path from 'node:path';

const frontend = await build({
  stdin: {
    resolveDir: path.join(process.cwd(), 'client'),
    loader: 'tsx',
    contents: `
import {createRoot} from 'react-dom/client';
import {ResolutionCard} from './src/combat/components/ResolutionCard';
import {WeaponBondPanel} from './src/components/WeaponBondPanel';
const mestre = location.pathname === '/mestre';
const base = {target:{name:'Cavaleiro'},presentation:{tone:'arcane',icon:'sparkle'},actions:[],reference:{pendingId:null,entity:null}};
const escolha = {...base,id:'desarme',kind:'attack-inspiration',title:'Ataque',inspirationDecision:{
  manobras:[{id:'disarming-attack',nome:'Ataque Desarmante',salvaguarda:true,alvos:[{id:'espada',nome:'Espada'}]}],
  sides:8,combatId:'combate',combatVersion:5,weaponOperationId:'ataque',canDecide:true,natural:12,total:17,version:1,characterVersion:2,
}};
const objeto = {...base,id:'objeto',kind:'ground-equipment',title:'Espada no chão',shortDescription:'A espada caiu aos pés do Cavaleiro.',
  groundItem:{id:'efeito',combatId:'combate',combatVersion:5,canRecover:mestre}};
const callbacks = {busy:false,onRollSpell:()=>{},onDecline:()=>{},onRollDeath:()=>{}};
createRoot(document.getElementById('root')).render(<>
  {!mestre && <ResolutionCard card={escolha} {...callbacks}/>}
  <ResolutionCard card={objeto} {...callbacks}/>
  {mestre && <WeaponBondPanel id='cavaleiro' version={2} master={mestre}/>}
</>);`,
  },
  bundle: true,
  jsx: 'automatic',
  write: false,
});
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const browser = await chromium.launch({ args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 840 } });
  const pedidos = [];
  const erros = [];
  let planoConfirmado = false;
  page.on('pageerror', erro => erros.push(erro.message));
  await page.route('**/*', rota => {
    const request = rota.request();
    const url = new URL(request.url());
    if (url.hostname !== 'fixture.test') return rota.abort();
    if (request.method() === 'POST') {
      const body = request.postDataJSON();
      pedidos.push({ caminho: url.pathname, body });
      if (body.action === 'confirm-location') planoConfirmado = true;
      return rota.fulfill({ json: { version: 3 } });
    }
    if (url.pathname.endsWith('/options')) return rota.fulfill({ json: {
      version: planoConfirmado ? 3 : 2, combatVersion: 5, pendente: null, armas: [],
      vinculos: [{ id: 'espada', name: 'Espada', slot: null, noChao: true, planoConfirmado }],
    } });
    return rota.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' });
  });
  await page.goto('http://fixture.test/jogador');
  await page.addScriptTag({ content: frontend.outputFiles[0].text });
  const desarmar = page.getByRole('button', { name: 'Ataque Desarmante · d8' });
  await desarmar.waitFor();
  assert.equal(await desarmar.isDisabled(), true);
  await page.getByRole('combobox', { name: 'Objeto empunhado' }).selectOption('espada');
  await Promise.all([
    page.waitForResponse(resposta => resposta.url().endsWith('/decide')),
    desarmar.evaluate(botao => { botao.click(); botao.click(); }),
  ]);
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].body.itemDesarmeId, 'espada');
  assert.equal(await page.getByRole('button', { name: 'Confirmar que recolheu' }).count(), 0);
  await page.goto('http://fixture.test/mestre');
  await page.addScriptTag({ content: frontend.outputFiles[0].text });
  await page.getByRole('button', { name: 'Confirmar que está no mesmo plano' }).click();
  await page.getByRole('button', { name: 'Confirmar que está no mesmo plano' }).waitFor({ state: 'detached' });
  assert.equal(pedidos[1].body.action, 'confirm-location');
  assert.equal(pedidos[1].body.mesmoPlano, true);
  await Promise.all([
    page.waitForResponse(resposta => resposta.url().endsWith('/recover')),
    page.getByRole('button', { name: 'Confirmar que recolheu' }).click(),
  ]);
  assert.equal(pedidos[2].caminho, '/api/combat/combate/dropped-equipment/efeito/recover');
  assert.equal(pedidos[2].body.expectedVersion, 5);
  assert.deepEqual(erros, []);
  console.log('Chromium: desarme, sigilo, confirmação de plano e recuperação aprovados.');
} finally {
  await browser.close();
}
