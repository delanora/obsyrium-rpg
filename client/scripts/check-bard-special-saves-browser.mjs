/** Decisões de salvaguardas: Chromium e API simulada, sem campanha. */
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bard-special-browser-"));
await build({
  stdin: {
    resolveDir: path.join(process.cwd(), "client"),
    loader: "tsx",
    contents: `import React from'react';import{createRoot}from'react-dom/client';import{BardRollPrompt}from'./src/components/BardRollPrompt';import{CreatureInspirationPrompt}from'./src/dice/CreatureInspirationPrompt';import'./src/styles.css';function App(){const[mode,setMode]=React.useState('concentration');window.mode=setMode;return mode==='npc'?<CreatureInspirationPrompt enabled/>:<BardRollPrompt key={mode} masterView={mode==='adjudication'} character={{id:'fixture',version:5,classes:[{classKey:'fighter',level:9}]}}/>}createRoot(document.getElementById('root')).render(<App/>);`,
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
      viewport: { width: 1100, height: 900 },
    }),
    errors = [],
    calls = [];
  let label = "Concentração (Constituição) — CD 10",
    pending = true,
    npc = false,
    phase = "inspiration";
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const r = route.request(),
      p = new URL(r.url()).pathname;
    if (p === "/app.js" || p === "/app.css")
      return route.fulfill({
        contentType: p.endsWith(".js") ? "application/javascript" : "text/css",
        body: fs.readFileSync(path.join(temp, p.slice(1))),
      });
    if (p.startsWith("/api/")) {
      if (r.method() === "POST") {
        calls.push({ path: p, ...r.postDataJSON() });
        pending = false;
        return route.fulfill({ json: { replayed: false } });
      }
      if (p.endsWith("/bard/pending"))
        return route.fulfill({
          json: {
            pending:
              npc && pending
                ? [
                    {
                      id: "npc",
                      entity: { kind: "combatant", id: "npc-fixture" },
                      version: 5,
                      name: "NPC fixture",
                      label,
                      natural: 9,
                      total: 9,
                      sides: 8,
                    },
                  ]
                : [],
          },
        });
      return route.fulfill({
        json: {
          version: 5,
          pendingRoll: pending
            ? {
                id: "pending",
                context: "save",
                phase,
                label,
                total: 9,
                natural: 9,
                sides: 8,
              }
            : null,
        },
      });
    }
    return route.fulfill({
      contentType: "text/html",
      body: '<html><head><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>',
    });
  });
  await page.goto("http://fixture.local");
  await page
    .getByRole("dialog", { name: "Inspiração de Bardo", exact: true })
    .waitFor();
  assert.ok((await page.getByRole("dialog").innerText()).includes(label));
  await page
    .getByRole("button", { name: "Usar d8", exact: true })
    .evaluate((e) => {
      e.click();
      e.click();
    });
  await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].expectedVersion, 5);
  assert.equal(calls[0].use, true);
  assert.equal(calls[0].total, undefined);
  label = "Teste contra a Morte";
  pending = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.mode("death"));
  await page.getByRole("dialog").waitFor();
  assert.ok((await page.getByRole("dialog").innerText()).includes(label));
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await page
    .getByRole("button", { name: "Continuar sem usar", exact: true })
    .click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.equal(calls.at(-1).use, false);
  phase = "indomitable";
  pending = true;
  await page.evaluate(() => window.mode("indomitable"));
  const indomavel = page.getByRole("dialog", { name: "Indomável", exact: true });
  await indomavel.waitFor();
  assert.ok((await indomavel.innerText()).includes("novo resultado será obrigatório"));
  await indomavel.getByRole("button", { name: "Rerrolar salvaguarda" }).click();
  await indomavel.waitFor({ state: "detached" });
  assert.equal(calls.at(-1).use, true);
  assert.equal(calls.at(-1).total, undefined);
  npc = true;
  pending = true;
  await page.evaluate(() => window.mode("npc"));
  await page
    .getByRole("dialog", { name: "Inspiração da criatura", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Usar d8", exact: true }).click();
  assert.equal(calls.at(-1).entity.id, "npc-fixture");
  assert.equal(calls.at(-1).expectedVersion, 5);
  phase = "save-adjudication";
  pending = true;
  await page.evaluate(() => window.mode("adjudication"));
  await page.getByRole("button", { name: "Confirmar falha", exact: true }).click();
  await page.getByRole("region", { name: "Adjudicar salvaguarda" }).waitFor({ state: "detached" });
  assert.equal(calls.at(-1).path, "/api/characters/fixture/features/bard/roll");
  assert.equal(calls.at(-1).adjudication, "failure");
  assert.equal(calls.at(-1).pendingId, "pending");
  assert.equal(calls.at(-1).use, false);
  assert.deepEqual(errors, []);
  console.log(
    "Chromium: Concentração, morte, decisão de NPC, Indomável, clique duplo e celular aprovados.",
  );
} finally {
  await browser.close();
  fs.rmSync(temp, { recursive: true, force: true });
}
