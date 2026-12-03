/** Chromium com componentes reais, API simulada e nenhuma conexão à campanha. */
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const root = process.cwd(),
  temp = fs.mkdtempSync(path.join(os.tmpdir(), "bardo-apresentacoes-browser-"));
await build({
  nodePaths: [path.join(root, "client/node_modules")],
  stdin: {
    resolveDir: path.join(root, "client"),
    loader: "tsx",
    contents: `
import React from'react';import{createRoot}from'react-dom/client';import{BardPerformancePanel}from'./src/components/BardPerformancePanel';import{SheetAccessProvider}from'./src/readonly';import'./src/styles.css';
function App(){const[c,set]=React.useState({id:'bardo-fixture',version:1}),[readOnly,ro]=React.useState(false);window.readOnly=()=>ro(true);return <SheetAccessProvider value={{readOnly,creationLocked:true,masterView:true}}><main style={{maxWidth:650,margin:'auto',padding:16}}><BardPerformancePanel character={c} master onUpdated={set}/></main></SheetAccessProvider>};createRoot(document.getElementById('root')).render(<App/>);`,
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
      viewport: { width: 1200, height: 1000 },
    }),
    errors = [],
    calls = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let version = 1,
    declared = false,
    active = false;
  await page.route("**/*", async (route) => {
    const req = route.request(),
      p = new URL(req.url()).pathname;
    if (p.endsWith("/features/bard/options"))
      return route.fulfill({
        json: {
          version,
          level: 9,
          canPresent: true,
          soundBlocked: false,
          countercharm: active ? { effectId: "fixture", combatId: null } : null,
          ownRest: { id: "rest-fixture", declared },
          songListeners: [
            {
              sessionId: "listener-rest",
              characterId: "ouvinte",
              version: 4,
              name: "Ouvinte Fixture",
              confirmed: false,
              decision: "pending",
            },
          ],
          targets: [
            { kind: "character", id: "ouvinte", name: "Ouvinte Fixture" },
          ],
        },
      });
    if (p.endsWith("/features/bard")) {
      const body = req.postDataJSON();
      calls.push(body);
      assert.equal(body.expectedVersion, version);
      assert.ok(body.operationId);
      if (body.action === "song-declare") declared = true;
      if (body.action === "counter-start") active = true;
      if (body.action === "counter-end") active = false;
      version++;
      await new Promise((r) => setTimeout(r, 180));
      return route.fulfill({
        json: { character: { id: "bardo-fixture", version }, replayed: false },
      });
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
    if (p.startsWith("/api/"))
      return route.fulfill({
        status: 404,
        json: { message: "Fixture sem endpoint auxiliar" },
      });
    const asset = path.join(root, "client/public", p);
    return fs.existsSync(asset) && fs.statSync(asset).isFile()
      ? route.fulfill({ path: asset })
      : route.fulfill({ status: 404, body: "" });
  });
  await page.goto("http://fixture.test/");
  await page
    .getByRole("button", {
      name: "Indicar apresentação nesta pausa",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", {
      name: "Retirar apresentação desta pausa",
      exact: true,
    })
    .waitFor();
  assert.equal(calls.filter((c) => c.action === "song-declare").length, 1);
  await page
    .getByRole("button", {
      name: "Confirmar que ouviu a apresentação",
      exact: true,
    })
    .click();
  await page.waitForTimeout(250);
  const hearing = calls.find((c) => c.action === "song-listener");
  assert.equal(hearing.listenerVersion, 4);
  assert.equal(hearing.applies, true);
  await page
    .getByRole("button", { name: "Iniciar Contra-encanto · Ação", exact: true })
    .dblclick();
  await page
    .getByRole("button", { name: "Encerrar Contra-encanto", exact: true })
    .waitFor();
  assert.equal(calls.filter((c) => c.action === "counter-start").length, 1);
  await page
    .getByLabel("Ouvinte de Contra-encanto")
    .selectOption("character:ouvinte");
  await page
    .getByRole("button", {
      name: "Confirmar aliado, alcance e audição",
      exact: true,
    })
    .click();
  await page.waitForTimeout(250);
  assert.deepEqual(calls.find((c) => c.action === "counter-listener").target, {
    kind: "character",
    id: "ouvinte",
  });
  await page.screenshot({
    path: path.join(temp, "bardo-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: path.join(temp, "bardo-celular.png"),
    fullPage: true,
  });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "Sem transbordamento horizontal",
  );
  await page.evaluate(() => window.readOnly());
  await page
    .getByRole("button", { name: "Encerrar Contra-encanto", exact: true })
    .waitFor({ state: "hidden" });
  assert.equal(await page.locator("button").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Chromium: apresentação, confirmação, versões, clique duplo, Contra-encanto, somente leitura e celular aprovados. " +
      temp,
  );
} finally {
  await browser.close();
}
