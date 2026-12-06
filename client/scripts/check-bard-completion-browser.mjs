/** Componentes reais, API simulada, sem acesso à campanha. */
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const root = process.cwd(),
  temp = fs.mkdtempSync(path.join(os.tmpdir(), "bardo-completo-browser-"));
await build({
  nodePaths: [path.join(root, "client/node_modules")],
  stdin: {
    resolveDir: path.join(root, "client"),
    loader: "tsx",
    contents: `
import React from'react';import{createRoot}from'react-dom/client';import{CuttingWordsCard}from'./src/combat/components/CuttingWordsCard';import{RequestCombatTestPanel}from'./src/combat/components/RequestCombatTestPanel';import{BardRollPrompt}from'./src/components/BardRollPrompt';import{BardPerformancePanel}from'./src/components/BardPerformancePanel';import{ValorInspirationCard}from'./src/combat/components/ValorInspirationCard';import{SheetAccessProvider}from'./src/readonly';import'./src/styles.css';
function App(){const[mode,setMode]=React.useState('peerless');window.mode=setMode;const value={combatId:'combat-fixture',operationId:'attack-fixture',combatVersion:8,characterVersion:4,beneficiaryId:'hero-fixture',ownerUserId:mode==='npc'?null:'owner-fixture',critical:mode==='damage',canDecide:mode!=='master',canCancel:mode==='master',kind:mode==='damage'?'damage':'armor',sides:10,total:18,natural:12,label:'Espada Fixture',components:[{index:0,type:'Cortante',total:12},{index:1,type:'Fogo',total:6}]};return <SheetAccessProvider value={{readOnly:false,creationLocked:true,masterView:false}}><main style={{maxWidth:550,margin:'auto',padding:16}}>{mode==='private-request'?<RequestCombatTestPanel combat={{id:'combat-fixture',version:8}} combatant={{id:'npc-fixture',name:'NPC público'}} busy={false} onRun={fn=>void fn()}/>:mode==='private-words'?<CuttingWordsCard value={{id:'private-fixture',operationId:'test-fixture',combatId:'combat-fixture',combatVersion:8,characterId:'hero-fixture',characterVersion:4,name:'Bardo',ownerUserId:'owner-fixture',rollerName:'NPC público',attackName:'Rolagem reservada autorizada pelo Mestre',privateRoll:true,total:null,natural:null,sides:8,canUse:true,canDecline:true,canConfirm:false,canCancel:false,needsConfirmation:false,context:'check'}} disabled={false}/>:mode==='peerless'?<BardRollPrompt character={{id:'hero-fixture',version:4}}/>:(['battle','ritual','war'].includes(mode))?<BardPerformancePanel character={{id:'hero-fixture',version:4}} master={mode==='ritual'} onlyAttackAfterCast={mode==='war'}/>:<ValorInspirationCard key={mode} value={value} disabled={false}/>}</main></SheetAccessProvider>};createRoot(document.getElementById('root')).render(<App/>);`,
  },
  bundle: true,
  jsx: "automatic",
  external: [
    "/archive/*",
    "/creation/*",
    "/brand/*",
    "/fonts/*",
    "/dice-tray/*",
  ],
  outfile: path.join(temp, "app.js"),
});
const { chromium } = await import(
    process.env.PLAYWRIGHT_MODULE ?? "playwright"
  ),
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({
      viewport: { width: 1200, height: 1000 },
    }),
    errors = [],
    calls = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let pending = true,
    battle = true,
    recursoDeAtaque,
    ritual = null,
    ritualVersion = 4;
  await page.route("**/*", async (route) => {
    const req = route.request(),
      p = new URL(req.url()).pathname;
    if (p.endsWith("/features/bard/options"))
      return route.fulfill({
        json: {
          version: ritualVersion,
          combatVersion: p.includes("/hero-fixture/") ? null : 8,
          ritual: {
            known: [
              {
                id: "speak-with-animals",
                name: "Falar com Animais",
                castingTime: "1 ação",
                description: "Conversar com animais sob resolução do Mestre.",
              },
            ],
            current: ritual,
          },
          level: 14,
          canPresent: true,
          soundBlocked: false,
          countercharm: null,
          ownRest: null,
          songListeners: [],
          targets: [],
          pendingRoll: pending
            ? {
                id: "pending-fixture",
                phase: "peerless",
                label: "Atletismo",
                total: 14,
                natural: 11,
                sides: 10,
              }
            : null,
          battleMagic: {
            feature: recursoDeAtaque,
            combatId: "combat-fixture",
            version: 8,
            attackerId: "bard-fixture",
            available: battle,
            attacks: [{ id: "bow", name: "Arco Fixture" }],
            targets: [{ id: "target-fixture", name: "Alvo Fixture" }],
          },
        },
      });
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      calls.push({ path: p, ...body });
      if (p.endsWith("/features/bard/ritual")) {
        ritualVersion++;
        ritual =
          body.action === "end"
            ? null
            : {
                id: "ritual-fixture",
                spellId: "speak-with-animals",
                name: "Falar com Animais",
                status: body.action === "complete" ? "active" : "casting",
                interrupted: false,
                steps: 0,
                requiredTurns: 101,
                combatId: null,
                lastSequence: -1,
              };
      }
      await new Promise((r) => setTimeout(r, 180));
      if (p.endsWith("/features/bard/roll")) pending = false;
      if (p === "/api/combat/attack") battle = false;
      return route.fulfill({ json: { replayed: false, finished: true } });
    }
    if (p === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<html data-theme="dark"><link rel="stylesheet" href="/app.css"><div id="root"></div><script src="/app.js"></script></html>',
      });
    if (p === "/app.js" || p === "/app.css")
      return route.fulfill({
        path: path.join(temp, p.slice(1)),
        contentType: p.endsWith(".js") ? "text/javascript" : "text/css",
      });
    return route.fulfill({ status: 404, body: "" });
  });
  await page.goto("http://fixture.invalid/");
  const use = page.getByRole("button", { name: "Usar d10", exact: true });
  await use.waitFor();
  assert.equal(await use.evaluate((e) => document.activeElement === e), true);
  await page.keyboard.press("Shift+Tab");
  assert.equal(
    await page
      .getByRole("button", { name: "Continuar sem usar" })
      .evaluate((e) => document.activeElement === e),
    true,
  );
  await use.evaluate((e) => {
    e.click();
    e.click();
  });
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].expectedVersion, 4);
  assert.equal(calls[0].use, true);
  assert.match(calls[0].operationId, /^[a-f0-9-]{36}$/);
  await page.evaluate(() => window.mode("armor"));
  await page.getByText("Inspiração de Combate · Defesa").waitFor();
  await page
    .getByRole("button", { name: "Usar Inspiração de Combate" })
    .evaluate((e) => {
      e.click();
      e.click();
    });
  await page.waitForTimeout(220);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].expectedCombatVersion, 8);
  assert.equal(calls[1].action, "use");
  assert.equal(calls[1].damageComponentIndex, undefined);
  await page.evaluate(() => window.mode("damage"));
  await page.getByText("Inspiração de Combate · Dano").waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Usar Inspiração de Combate" })
      .isEnabled(),
    false,
  );
  await page.getByLabel("Fogo · 6").check();
  await page
    .getByRole("button", { name: "Usar Inspiração de Combate" })
    .click();
  await page.waitForTimeout(220);
  assert.equal(calls[2].damageComponentIndex, 1);
  assert.ok(await page.getByText(/2d10/).count());
  await page.screenshot({ path: path.join(temp, "valor-desktop.png") });
  await page.evaluate(() => window.mode("master"));
  await page.getByRole("button", { name: "Cancelar ataque" }).waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Usar Inspiração de Combate" })
      .count(),
    0,
  );
  await page.evaluate(() => window.mode("battle"));
  await page
    .getByRole("combobox", { name: "Arma de Magia de Batalha" })
    .selectOption("bow");
  await page
    .getByRole("combobox", { name: "Alvo de Magia de Batalha" })
    .selectOption("target-fixture");
  await page
    .getByRole("button", { name: "Atacar com Ação Bônus" })
    .evaluate((e) => {
      e.click();
      e.click();
    });
  await page.waitForTimeout(250);
  assert.equal(calls.filter((c) => c.path === "/api/combat/attack").length, 1);
  assert.equal(calls.at(-1).bardBattleMagic, true);
  assert.equal(calls.at(-1).attackId, "bow");
  assert.equal(
    await page
      .getByRole("button", { name: "Atacar com Ação Bônus" })
      .isEnabled(),
    false,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.mode("damage"));
  await page.getByText("Inspiração de Combate · Dano").waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await page.screenshot({ path: path.join(temp, "valor-celular.png") });
  recursoDeAtaque = "war-magic";
  battle = true;
  await page.evaluate(() => window.mode("war"));
  await page.getByRole("heading", { name: "Magia de Guerra", exact: true }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Arte do Bardo" }).count(), 0);
  await page.getByRole("combobox", { name: "Arma de Magia de Guerra" }).selectOption("bow");
  await page.getByRole("combobox", { name: "Alvo de Magia de Guerra" }).selectOption("target-fixture");
  await page.getByRole("button", { name: "Atacar com Ação Bônus" }).click();
  await page.waitForFunction(() => document.querySelector('button:disabled')?.textContent === 'Atacar com Ação Bônus');
  assert.equal(calls.filter((c) => c.path === "/api/combat/attack").length, 2);
  await page.evaluate(() => window.mode("ritual"));
  await page
    .getByRole("combobox", { name: "Ritual conhecido" })
    .selectOption("speak-with-animals");
  await page.getByRole("button", { name: "Anunciar ritual" }).evaluate((e) => {
    e.click();
    e.click();
  });
  await page.getByText("Falar com Animais · Em conjuração").waitFor();
  assert.equal(
    calls.filter((c) => c.path.endsWith("/features/bard/ritual")).length,
    1,
  );
  assert.equal(
    await page.getByRole("button", { name: "Concluir ritual" }).isEnabled(),
    false,
  );
  await page
    .getByLabel("Confirmo que o tempo de conjuração foi cumprido")
    .check();
  await page.getByRole("button", { name: "Concluir ritual" }).click();
  await page
    .getByText("Falar com Animais · Concluído · resolução assistida")
    .waitFor();
  const ritualCalls = calls.filter((c) =>
    c.path.endsWith("/features/bard/ritual"),
  );
  assert.equal(ritualCalls[1].expectedVersion, 5);
  assert.equal(ritualCalls[1].elapsedConfirmed, true);
  assert.equal(ritualCalls[1].expectedCombatVersion, null);
  await page.screenshot({ path: path.join(temp, "ritual-celular.png") });
  await page.evaluate(() => window.mode("private-request"));
  await page
    .getByLabel(
      "Se eu rolar em privado, abrir uma oportunidade de Palavras sem revelar números",
    )
    .check();
  await page
    .getByRole("button", { name: "Solicitar Atletismo", exact: true })
    .click();
  await page.waitForTimeout(220);
  const invite = calls.findLast((c) =>
    c.path.endsWith("/participants/npc-fixture/tests"),
  );
  assert.equal(invite.privateWordsAllowed, true);
  assert.equal(invite.expectedVersion, 8);
  await page.evaluate(() => window.mode("private-words"));
  await page
    .getByRole("article", { name: "Palavras de Interrupção" })
    .waitFor();
  assert.equal(await page.getByText(/total provisório|d20/).count(), 0);
  await page
    .getByRole("button", { name: "Usar Palavras de Interrupção", exact: true })
    .click();
  await page.waitForTimeout(220);
  assert.equal(calls.at(-1).action, "use");
  assert.equal(calls.at(-1).expectedVersion, 4);
  assert.equal(calls.at(-1).total, undefined);
  await page.screenshot({
    path: path.join(temp, "palavras-privadas-celular.png"),
  });
  await page.evaluate(() => window.mode("npc"));
  await page.getByText("Inspiração de Combate · Defesa").waitFor();
  await page.getByRole("button", {name:/Usar/}).click();
  await page.waitForTimeout(220);
  assert.equal(calls.at(-1).action,"use");
  assert.equal(calls.at(-1).expectedCombatVersion,8);
  await page.screenshot({path:path.join(temp,"npc-defesa-celular.png")});
  assert.deepEqual(errors, []);
  console.log(
    "Chromium: decisões, parcela, crítico, consentimento, versões, clique duplo, Magia de Batalha, foco e celular aprovados. " +
      temp,
  );
} finally {
  await browser.close();
}
