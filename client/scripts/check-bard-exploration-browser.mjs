/** Chromium com API simulada; nenhuma conexão com a campanha. */
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bardo-exploracao-browser-"));
await build({
  stdin: {
    resolveDir: path.join(process.cwd(), "client"),
    loader: "tsx",
    contents: `import React from'react';import{createRoot}from'react-dom/client';import{BardExplorationWords}from'./src/dice/BardExplorationWords';import{CreatureInspirationPrompt}from'./src/dice/CreatureInspirationPrompt';import'./src/styles.css';function App(){const[mode,set]=React.useState('master');window.mode=set;return <><div id="dice-bard-exploration-slot"/><BardExplorationWords key={mode} master={mode==='master'} controlsVisible={mode==='master'}/><CreatureInspirationPrompt enabled={mode==='npc'}/></>}createRoot(document.getElementById('root')).render(<App/>);`,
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
  outfile: path.join(dir, "app.js"),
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
  let player = false,
    npc = false;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.pathname === "/app.js")
      return route.fulfill({
        contentType: "application/javascript",
        body: fs.readFileSync(path.join(dir, "app.js")),
      });
    if (url.pathname === "/app.css")
      return route.fulfill({
        contentType: "text/css",
        body: fs.readFileSync(path.join(dir, "app.css")),
      });
    if (url.pathname.startsWith("/api/")) {
      if (request.method() === "POST") {
        calls.push({ path: url.pathname, body: request.postDataJSON() });
        return route.fulfill({ json: { replayed: false } });
      }
      if (url.pathname.endsWith("/bard/pending"))
        return route.fulfill({
          json: {
            pending: npc
              ? [
                  {
                    id: "npc",
                    entity: { kind: "creature", id: "fixture" },
                    version: 7,
                    name: "NPC fixture",
                    label: "Força",
                    natural: 12,
                    total: 15,
                    sides: 8,
                  },
                ]
              : [],
          },
        });
      return route.fulfill({
        json: {
          pending: player
            ? [
                {
                  id: "private",
                  bardName: "Bardo fixture",
                  version: 5,
                  canUse: true,
                  canCancel: false,
                  privateRoll: true,
                  label: "Teste reservado autorizado pelo Mestre",
                  total: null,
                  natural: null,
                },
              ]
            : [],
          bards: [
            {
              id: "bard",
              name: "Bardo fixture",
              version: 5,
              reactionUsed: false,
            },
          ],
          rolls: [
            {
              reference: { storage: "mechanical", id: "receipt" },
              id: "roll",
              label: "Atletismo",
              name: "NPC fixture",
              total: 15,
              privateRoll: true,
            },
          ],
        },
      });
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<html><head><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>',
      });
    return route.fulfill({ status: 404, body: "" });
  });
  await page.goto("http://fixture.local");
  await page.getByRole("button", { name: "Palavras na exploração" }).click();
  await page.locator("select").nth(0).selectOption("bard");
  await page.locator("select").nth(1).selectOption("receipt");
  assert.equal(
    await page.getByRole("button", { name: "Abrir oportunidade" }).isEnabled(),
    false,
  );
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Abrir oportunidade" }).click();
  assert.equal(calls[0].body.confirmation.reactionAvailable, true);
  player = true;
  await page.evaluate(() => window.mode("player"));
  await page.getByRole("dialog").waitFor();
  assert.ok(
    (await page.getByRole("dialog").innerText()).includes("Teste reservado"),
  );
  assert.ok(
    !(await page.getByRole("dialog").innerText()).includes("NPC fixture"),
  );
  await page.getByRole("button", { name: /Usar/ }).click();
  assert.equal(calls.at(-1).body.action, "use");
  player = false;
  npc = true;
  await page.evaluate(() => window.mode("npc"));
  await page.getByRole("dialog").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
  );
  await page.getByRole("button", { name: /Usar/ }).click();
  assert.equal(calls.at(-1).body.expectedVersion, 7);
  assert.deepEqual(errors, []);
  console.log(
    "Chromium: abertura confirmada, privacidade, decisões e viewport móvel aprovados.",
  );
} finally {
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
