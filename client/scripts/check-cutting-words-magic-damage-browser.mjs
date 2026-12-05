/** Card real de resolução, sem API/banco da campanha. */
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const root = process.cwd(),
  fixture = JSON.parse(
    fs.readFileSync(process.env.MAGIC_DAMAGE_CARD_OUTPUT, "utf8"),
  ),
  temp = fs.mkdtempSync(path.join(os.tmpdir(), "palavras-browser-"));
assert.equal(fixture.player.context, "damage");
fixture.master = {
  ...fixture.master,
  canConfirm: true,
  needsConfirmation: true,
};
await build({
  nodePaths: [path.join(root, "client/node_modules")],
  stdin: {
    resolveDir: path.join(root, "client"),
    loader: "tsx",
    contents: `import React from'react';import{createRoot}from'react-dom/client';import{ResolutionCard}from'./src/combat/components/ResolutionCard';import'./src/styles.css';const fixture=${JSON.stringify(fixture)};function App(){const[v,set]=React.useState(fixture.master);window.player=()=>set({...fixture.player,needsConfirmation:false,canUse:true,combatVersion:fixture.player.combatVersion+1});const card={id:'words-fixture',kind:'cutting-words',title:'Palavras de Interrupção',actions:[],reference:{entity:null},cuttingWords:v};return <main style={{maxWidth:450,margin:'auto',padding:15}}><ResolutionCard card={card} busy={false} onRollSpell={()=>{}} onDecline={()=>{}} onRollDeath={()=>{}}/></main>};createRoot(document.getElementById('root')).render(<App/>);`,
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
);
const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
      viewport: { width: 1200, height: 900 },
    }),
    errors = [],
    calls = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const req = route.request(),
      p = new URL(req.url()).pathname;
    if (p.startsWith("/api/combat/cutting-words/")) {
      const body = req.postDataJSON();
      calls.push(body);
      assert.ok(body.operationId);
      assert.ok(!("value" in body) && !("total" in body));
      await new Promise((r) => setTimeout(r, 200));
      return route.fulfill({ json: { combat: {}, result: null } });
    }
    if (p === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<html data-theme="dark"><link rel="stylesheet" href="/app.css"><div id="root"></div><script src="/app.js"></script></html>',
      });
    if (p === "/app.js" || p === "/app.css")
      return route.fulfill({
        path: path.join(temp, p.slice(1)),
        contentType: p.endsWith("js") ? "text/javascript" : "text/css",
      });
    const asset = path.join(root, "client/public", p);
    return fs.existsSync(asset) && fs.statSync(asset).isFile()
      ? route.fulfill({ path: asset })
      : route.fulfill({ status: 404, body: "" });
  });
  await page.goto("http://fixture.test/");
  assert.ok((await page.getByText(/Raio de Fogo/).count()) > 0);
  await page
    .getByRole("button", { name: "Confirmar elegibilidade", exact: true })
    .click();
  await page.waitForTimeout(300);
  assert.equal(calls[0].action, "confirm");
  assert.equal(calls[0].applies, true);
  assert.equal(
    await page
      .getByRole("button", {
        name: "Usar Palavras de Interrupção",
        exact: true,
      })
      .count(),
    0,
  );
  await page.screenshot({
    path: path.join(temp, "palavras-mestre.png"),
    fullPage: true,
  });
  await page.evaluate(() => window.player());
  const use = page.getByRole("button", {
    name: "Usar Palavras de Interrupção",
    exact: true,
  });
  assert.equal(await page.getByRole("radio").count(), 1);
  assert.ok(await page.getByText(/Dano rolado:/).count());
  await use.dblclick();
  await page.waitForTimeout(350);
  assert.equal(calls.filter((c) => c.action === "use").length, 1);
  assert.equal(calls.find((c) => c.action === "use").damageComponentIndex, 0);
  assert.equal(
    await page
      .getByRole("button", { name: "Confirmar elegibilidade", exact: true })
      .count(),
    0,
  );
  assert.equal(
    await page
      .getByRole("button", { name: "Cancelar ataque", exact: true })
      .count(),
    0,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: path.join(temp, "palavras-jogador-celular.png"),
    fullPage: true,
  });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.equal(await page.getByText(/ACERTO|ERRO|CA do alvo/).count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Chromium: card canônico, confirmação do Mestre, decisão do dono, payload sem dados do cliente, clique duplo e celular aprovados. " +
      temp,
  );
} finally {
  await browser.close();
}
