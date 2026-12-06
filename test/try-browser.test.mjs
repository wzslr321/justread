import test from "node:test";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

async function localServer(t, publicDemo) {
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const server = fileURLToPath(new URL("../server.mjs", import.meta.url));
  const proc = spawn(process.execPath, [server, ...(publicDemo ? ["--public-demo"] : [])], {
    env: { PORT: String(port), READING_CONFIG: "/missing/private-test.json", PATH: process.env.PATH },
    stdio: ["ignore", "ignore", "pipe"]
  });
  const closed = once(proc, "close");
  t.after(async () => { proc.kill(); await closed; });
  let log = "";
  for await (const chunk of proc.stderr.iterator({ destroyOnReturn: false })) {
    log += chunk;
    if (log.includes("MCP listening")) return `http://127.0.0.1:${port}`;
  }
  throw new Error(`Reader startup failed: ${log}`);
}

test("the public try routes are served only by the public Node demo", async t => {
  for (const publicDemo of [false, true]) {
    const base = await localServer(t, publicDemo);
    for (const path of ["/", "/try", "/try/card"]) {
      const response = await fetch(base + path);
      assert.equal(response.status, publicDemo ? 200 : 404);
      if (publicDemo) {
        assert.match(response.headers.get("content-type"), /text\/html/);
        assert.match(response.headers.get("content-security-policy"), /frame-ancestors/);
      }
    }
  }
});

test("a mobile visitor can open, filter, save and read a source through the public widget", {
  timeout: 30000
}, async t => {
  const base = process.env.READING_TRY_BASE_URL || await localServer(t, true);
  const browser = await chromium.launch({ executablePath: process.env.READING_CHROMIUM_BINARY || undefined });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(base);
  assert.equal(await page.locator("#endpoint").inputValue(), new URL("/mcp", base).href);
  await page.getByRole("link", { name: "Try a reading" }).click();
  const frame = page.frameLocator("#reader");
  await frame.locator("#headline").filter({ hasText: "maintainer" }).waitFor();
  await page.goto(base + "/try?focus=agent-evals&minutes=2&reading=infra-noise");
  await frame.locator("#headline").filter({ hasText: "konfiguracji maszyny" }).waitFor();
  assert.equal(await frame.locator("#quick-time").textContent(), "Do 2 min");
  await page.goto(base + "/try?focus=unknown&minutes=-8&reading=missing");
  await frame.locator("#headline").filter({ hasText: "maintainer" }).waitFor();
  await page.goto(base + "/try?focus=software-factories&reading=hal-cost&minutes=2");
  await frame.locator("#metadata").filter({ hasText: "StrongDM" }).waitFor();
  await page.goto(base + "/try");
  await frame.locator("#headline").filter({ hasText: "maintainer" }).waitFor();
  await frame.getByRole("button", { name: "Software factories", exact: true }).click();
  await frame.locator("#headline").filter({ hasText: "Stripe" }).waitFor();
  await frame.locator("#quick-time").click();
  await frame.locator("#metadata").filter({ hasText: "1 min" }).waitFor();
  await frame.locator("#bookmark").click();
  await frame.locator('#bookmark[aria-pressed="true"]').waitFor();
  const expected = await frame.locator("#open").getAttribute("href");
  assert.equal(new URL(expected).hostname, "factory.strongdm.ai");
  await context.route(expected, route => route.fulfill({ contentType: "text/plain", body: "Offline source fixture" }));
  const popupPromise = context.waitForEvent("page");
  await frame.locator("#open").click();
  const popup = await popupPromise;
  await popup.waitForURL(expected);
  await popup.close();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.reload();
  await frame.locator("#shelf-toggle").click();
  assert.ok(await frame.locator("#saved-list").innerText());
  await page.getByRole("link", { name: "Connect JustRead" }).click();
  await page.locator("#endpoint").waitFor();
});
