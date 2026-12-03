/** Seletor real de Segredos Mágicos em Chromium; catálogo e estado simulados. */
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const root = process.cwd(),
  fixture = JSON.parse(
    fs.readFileSync(process.env.BARD_SECRETS_FIXTURE_OUTPUT, "utf8"),
  ),
  temp = fs.mkdtempSync(path.join(os.tmpdir(), "bardo-segredos-browser-"));
await build({
  nodePaths: [path.join(root, "client/node_modules")],
  stdin: {
    resolveDir: path.join(root, "client"),
    loader: "tsx",
    contents: `import React from'react';import{createRoot}from'react-dom/client';import{FeatureChoiceField}from'./src/components/FeatureChoiceField';import'./src/styles.css';const info=${JSON.stringify(fixture.info)};function App(){const[v,set]=React.useState([]),[disabled,lock]=React.useState(false);window.values=()=>v;window.lock=()=>lock(true);return <main style={{maxWidth:600,margin:'auto',padding:20}}><h2>Segredos Mágicos</h2><FeatureChoiceField info={info} values={v} disabled={disabled} onChange={set}/></main>};createRoot(document.getElementById('root')).render(<App/>);`,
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
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/compendium")
      return route.fulfill({ json: { compendium: fixture.compendium } });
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
  const first = page.getByLabel("Segredos Mágicos 1", { exact: true }),
    second = page.getByLabel("Segredos Mágicos 2", { exact: true });
  await first.selectOption("burning-hands");
  await page.getByText(/Execução disponível no motor/).waitFor();
  assert.equal(
    await second.locator('option[value="burning-hands"]').isDisabled(),
    true,
  );
  await second.selectOption("plane-shift");
  await page.getByText(/Resolução assistida pelo Mestre/).waitFor();
  assert.deepEqual(await page.evaluate(() => window.values()), [
    "burning-hands",
    "plane-shift",
  ]);
  await page.getByRole("searchbox").fill("contr");
  assert.equal(await first.inputValue(), "burning-hands");
  assert.equal(await second.inputValue(), "plane-shift");
  assert.ok((await first.locator("option").count()) < 15);
  await page.getByRole("searchbox").fill("");
  await page.screenshot({
    path: path.join(temp, "segredos-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: path.join(temp, "segredos-celular.png"),
    fullPage: true,
  });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.evaluate(() => window.lock());
  assert.ok(await first.isDisabled());
  assert.ok(await second.isDisabled());
  assert.deepEqual(errors, []);
  console.log(
    "Chromium: duas escolhas, duplicatas, busca sem perda, suporte automático/assistido, bloqueio e celular aprovados. " +
      temp,
  );
} finally {
  await browser.close();
}
