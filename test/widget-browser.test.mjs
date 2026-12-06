import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright";
import { createReader } from "../selection.mjs";
import profile from "../profile.example.json" with { type: "json" };
import catalog from "../readings.json" with { type: "json" };

const pick = createReader(profile, catalog).recommend;

// Run the actual host SDK in the parent and serve the packaged view in an opaque iframe.
async function mount(page, call) {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
    import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';
    const frame = document.querySelector('iframe');
    const host = new AppBridge(null, {name:'Test host',version:'1'}, {serverTools:{},openLinks:{}});
    host.oncalltool = ({arguments: args}) => window.call(args);
    host.onopenlink = async ({url}) => { window.openedSource = url; return {}; };
    host.oninitialized = () => window.deliver({});
    window.deliver = async args => {
      await host.sendToolInput({arguments:args});
      await host.sendToolResult(await window.result(args));
    };
    window.cancel = () => host.sendToolCancelled({reason:'User cancelled'});
    window.theme = theme => host.setHostContext({theme});
    host.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow)).then(() => { frame.src='/widget'; });
  `,
    },
    bundle: true,
    write: false,
    minify: true,
  });
  await page.exposeFunction("call", call);
  await page.exposeFunction("result", async (args) => ({ content: [], structuredContent: pick(args) }));
  const html = await readFile(new URL("../dist/widget.html", import.meta.url), "utf8");
  await page.route("https://host.test/widget", (route) =>
    route.fulfill({ contentType: "text/html", body: html }),
  );
  await page.route("https://host.test/host.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: outputFiles[0].text }),
  );
  await page.route("https://host.test/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html>
    <meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}body{margin:0}iframe{display:block;width:100%;height:100vh;border:0}</style>
    <iframe title="Reader" sandbox="allow-scripts"></iframe><script src="/host.js"></script>`,
    }),
  );
  await page.goto("https://host.test/");
  return page.frameLocator("iframe");
}

test(
  "Claude-style MCP card handles focus, reading time, next, host links and interrupted requests",
  { timeout: 20000 },
  async (t) => {
    const browser = await chromium.launch({
      executablePath: process.env.READING_CHROMIUM_BINARY || undefined,
    });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    page.setDefaultTimeout(5000);
    const errors = [],
      calls = [];
    page.on("pageerror", (err) => errors.push(err.message));
    let override;
    const frame = await mount(page, async (args) => {
      calls.push(args);
      return override ? override(args) : { content: [], structuredContent: pick(args) };
    });
    const title = (args) => frame.getByRole("heading", { name: pick(args).article.title }).waitFor();
    const initial = pick({});
    await title({});
    if (process.env.READING_WIDGET_SCREENSHOT) {
      await frame.locator("main").screenshot({ path: process.env.READING_WIDGET_SCREENSHOT });
    }
    await page.setViewportSize({ width: 320, height: 844 });
    assert.ok(
      await frame.locator("main").evaluate((el) => el.scrollWidth <= document.documentElement.clientWidth),
    );
    await page.evaluate(() => theme("dark"));
    await frame.locator("html.dark").waitFor({ state: "attached" });
    await frame.locator("#open").click();
    await page.waitForFunction((url) => window.openedSource === url, initial.article.url);

    const focus = initial.focuses.find((item) => item.id !== initial.activeFocus);
    await frame.getByRole("button", { name: focus.label, exact: true }).click();
    await title({ focus: focus.id });
    const short = { focus: focus.id, maxMinutes: 5 };
    await frame.locator("#quick-time").click();
    await title(short);
    assert.equal(calls.at(-1).maxMinutes, 5);
    const request = { focus: initial.activeFocus, intent: "CPU and memory limits", maxMinutes: 2 };
    await page.evaluate((args) => deliver(args), request);
    await title(request);
    const shown = pick(request).article.id;
    const next = { ...request, exclude: [shown] };
    override = () => ({ content: [], isError: true });
    await frame.locator("#next").click();
    await frame.getByRole("alert").waitFor();
    override = undefined;
    await frame.getByRole("button", { name: "Spróbuj ponownie" }).click();
    await title(next);
    assert.deepEqual(calls.at(-1), calls.at(-2));
    assert.deepEqual(calls.at(-1).exclude, [shown]);
    assert.equal(calls.at(-1).intent, request.intent);
    assert.equal(calls.at(-1).maxMinutes, 2);

    const started = Promise.withResolvers(),
      delayed = Promise.withResolvers();
    override = () => {
      started.resolve();
      return delayed.promise;
    };
    await frame.locator("#next").click();
    await started.promise;
    await page.evaluate(() => deliver({}));
    await title({});
    delayed.resolve({ content: [], structuredContent: pick(short) });
    override = undefined;
    await frame.locator("#next").click();
    await title({ exclude: [initial.article.id] });
    assert.equal(calls.at(-1).focus, initial.activeFocus);

    const ids = catalog.map((item) => item.id);
    await page.evaluate((exclude) => deliver({ exclude }), ids);
    await frame.getByRole("button", { name: "Wróć do pierwszej" }).click();
    await title({});
    await page.evaluate(() => cancel());
    await frame.getByRole("alert").filter({ hasText: "Anulowano" }).waitFor();
    assert.deepEqual(errors, []);
  },
);
