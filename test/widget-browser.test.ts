import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { build } from "esbuild";
import { chromium, type Locator, type Page } from "playwright";
import { createReader } from "../selection.ts";
import type { ReadingRequest } from "../contract.ts";
import type { CallToolResult } from "@modelcontextprotocol/client";
import profile from "../profile.example.json" with { type: "json" };
import catalog from "../readings.json" with { type: "json" };

const pick = createReader(profile, catalog).recommend;
const result = (args: ReadingRequest): CallToolResult => ({ content: [], structuredContent: pick(args) });
async function mount(page: Page, call: Window["callReading"], nativeLinks = false) {
  const host = await build({
    entryPoints: ["test/widget-host.ts"],
    format: "esm",
    bundle: true,
    write: false,
  });
  const [script] = host.outputFiles;
  assert.ok(script);
  await page.exposeFunction("callReading", call);
  await page.exposeFunction("firstResult", result);
  const extension = process.env.JUSTREAD_EXTENSION_DIR;
  const widget = await readFile(
    extension ? join(extension, "server/dist/widget.html") : new URL("../dist/widget.html", import.meta.url),
    "utf8",
  );
  await page.route("https://host.test/widget", (route) =>
    route.fulfill({ contentType: "text/html", body: widget }),
  );
  await page.route("https://host.test/host.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: script.text }),
  );
  await page.route("https://host.test/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html>
    <meta name="viewport" content="width=device-width"><iframe title="Reader" width="100%" height="844" frameborder="0" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" ${nativeLinks ? "data-native-links" : ""}></iframe>
    <script type="module" src="/host.js"></script>`,
    }),
  );
  await page.goto("https://host.test/");
  return page.frameLocator("iframe");
}

function pageOfReadings(args: ReadingRequest = {}) {
  const selection = pick(args);
  return { ...selection, articles: selection.article ? [selection.article, ...selection.alternatives] : [] };
}

async function expectTitles(feed: Locator, articles: { title: string }[]) {
  const headings = feed.getByRole("heading");
  await Promise.all(
    articles.map(({ title }, index) =>
      headings
        .nth(index)
        .and(feed.getByRole("heading", { name: title, exact: true }))
        .waitFor({ state: "attached" }),
    ),
  );
  assert.equal(await headings.count(), articles.length);
}

// Wait for native scroll events and React updates before checking that no request was sent.
function afterPaint(page: Page) {
  return page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
}

test(
  "scrolling a stack in an MCP host loads the next unique page and opens its sources",
  { timeout: 30_000 },
  async (t) => {
    const browser = await chromium.launch({ executablePath: process.env.READING_CHROMIUM_BINARY });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    page.setDefaultTimeout(5000);
    const calls: ReadingRequest[] = [];
    const view = await mount(page, async (args) => {
      calls.push(args);
      return result(args);
    });
    const feed = view.getByRole("region", { name: "Propozycje do czytania" });
    const first = pageOfReadings();
    await expectTitles(feed, first.articles);
    assert.equal(first.articles.length, 3);
    await afterPaint(page);
    assert.equal(calls.length, 0);
    if (process.env.READING_WIDGET_SCREENSHOT) {
      await view.getByRole("main").screenshot({ path: process.env.READING_WIDGET_SCREENSHOT });
    }
    const firstArticle = first.articles[0];
    assert.ok(firstArticle);
    const firstCard = feed.getByRole("article").first();
    await firstCard.locator("summary").click();
    await firstCard.getByText(firstArticle.description, { exact: true }).waitFor();
    await firstCard.locator("summary").click();
    await page.setViewportSize({ width: 320, height: 844 });
    assert.ok(
      await feed.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          el.scrollHeight > el.clientHeight &&
          document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    );
    await page.evaluate(() => window.changeTheme("dark"));
    await view.locator(".radix-themes.dark").waitFor();

    assert.ok(first.nextCursor);
    const next = pageOfReadings({ focus: first.activeFocus, after: first.nextCursor });
    await feed.hover();
    await page.mouse.wheel(0, 2000);
    await expectTitles(feed, [...first.articles, ...next.articles]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.after, first.nextCursor);
    assert.ok(await feed.evaluate((el) => el.scrollTop > 0));
    const addedCard = next.articles[0];
    assert.ok(addedCard);
    const added = feed.getByRole("article").filter({ hasText: addedCard.title });
    await added.getByRole("link").first().click();
    await page.waitForFunction((url) => window.openedSource === url, addedCard.url);

    let cursor = next.nextCursor;
    const articles = [...first.articles, ...next.articles];
    while (cursor) {
      const following = pageOfReadings({ focus: first.activeFocus, after: cursor });
      articles.push(...following.articles);
      assert.equal(new Set(articles.map((article) => article.id)).size, articles.length);
      await feed.hover();
      await page.mouse.wheel(0, 100000);
      await expectTitles(feed, articles);
      cursor = following.nextCursor;
    }
    assert.equal(await view.getByRole("button", { name: "Pokaż więcej" }).count(), 0);
    const completedCalls = calls.length;
    await page.mouse.wheel(0, 100000);
    await afterPaint(page);
    assert.equal(calls.length, completedCalls);
  },
);

test(
  "the embedded list preserves its filters on retry and discards a late page after a focus change",
  { timeout: 30_000 },
  async (t) => {
    const browser = await chromium.launch({ executablePath: process.env.READING_CHROMIUM_BINARY });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(5000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const calls: ReadingRequest[] = [];
    let intercept: Window["callReading"] | undefined;
    const view = await mount(page, async (args) => {
      calls.push(args);
      return intercept ? intercept(args) : result(args);
    });
    const feed = view.getByRole("region", { name: "Propozycje do czytania" });
    await expectTitles(feed, pageOfReadings().articles);

    const query = {
      focus: profile.defaultFocus,
      readingId: "metr-time-horizon",
      intent: "CPU and memory limits",
      maxMinutes: 2,
      exclude: ["simon-sql-schema"],
    };
    await page.evaluate((args) => window.deliver(args), query);
    const first = pageOfReadings(query);
    await expectTitles(feed, first.articles);
    assert.ok(first.nextCursor);
    const more = view.getByRole("button", { name: "Pokaż więcej" });
    intercept = async () => ({ content: [], isError: true });
    // Keyboard activation exercises the explicit fallback without scrolling the button into view first.
    await more.evaluate((button) => {
      if (button instanceof HTMLButtonElement) button.focus({ preventScroll: true });
    });
    await page.keyboard.press("Enter");
    await view.getByRole("alert").waitFor();
    await expectTitles(feed, first.articles);
    const failed = calls.at(-1);
    assert.ok(failed);
    assert.equal(failed.after, first.nextCursor);
    assert.equal(failed.readingId, query.readingId);
    assert.equal(failed.intent, query.intent);
    assert.equal(failed.maxMinutes, query.maxMinutes);
    assert.deepEqual(failed.exclude, query.exclude);

    const started = Promise.withResolvers<void>();
    const late = Promise.withResolvers<CallToolResult>();
    intercept = async (args) => {
      if (!args.after) return result(args);
      started.resolve();
      return late.promise;
    };
    await view.getByRole("button", { name: "Spróbuj ponownie" }).click();
    await started.promise;
    assert.deepEqual(calls.at(-1), failed);

    const focus = profile.focuses.find((item) => item.id !== first.activeFocus);
    assert.ok(focus);
    await view.getByRole("button", { name: focus.label, exact: true }).click();
    const switched = pageOfReadings({ ...query, readingId: undefined, focus: focus.id });
    await expectTitles(feed, switched.articles);
    assert.equal(switched.nextCursor, null);
    late.resolve(result(failed));
    await afterPaint(page);
    await expectTitles(feed, switched.articles);
    assert.equal(await more.count(), 0);
    const count = calls.length;
    await feed.hover();
    await page.mouse.wheel(0, 2000);
    await afterPaint(page);
    assert.equal(calls.length, count);

    intercept = undefined;
    const time = view.getByRole("button", { name: "Do 2 min" });
    await time.click();
    await expectTitles(
      feed,
      pageOfReadings({ focus: focus.id, intent: query.intent, exclude: query.exclude }).articles,
    );
    assert.equal(calls.at(-1)?.maxMinutes, undefined);
    await page.evaluate(
      (exclude) => window.deliver({ exclude }),
      catalog.map((item) => item.id),
    );
    await view.getByRole("button", { name: "Wróć do pierwszej" }).click();
    await expectTitles(feed, pageOfReadings().articles);
    await page.evaluate(() => window.cancelReading());
    await view.getByRole("alert").filter({ hasText: "Anulowano" }).waitFor();
    assert.deepEqual(errors, []);
  },
);

test(
  "a host without openLinks can open each synthesis source directly from the correct card",
  { timeout: 30_000 },
  async (t) => {
    const browser = await chromium.launch({ executablePath: process.env.READING_CHROMIUM_BINARY });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 320, height: 844 } });
    const view = await mount(page, async (args) => result(args), true);
    const feed = view.getByRole("region", { name: "Propozycje do czytania" });
    await expectTitles(feed, pageOfReadings().articles);
    const reading = catalog.find((entry) => entry.links && entry.links.length > 1);
    assert.ok(reading?.links);
    await page.evaluate((id) => window.deliver({ readingId: id }), reading.id);
    await expectTitles(feed, pageOfReadings({ readingId: reading.id }).articles);
    const card = feed.getByRole("article").filter({ hasText: reading.title });
    for (const { label, url } of reading.links) {
      const link = card.getByRole("link", { name: label, exact: false });
      assert.equal(await link.getAttribute("href"), url);
      await page
        .context()
        .route(url, (route) => route.fulfill({ contentType: "text/plain", body: "Original" }));
      const opened = page.waitForEvent("popup");
      await link.click();
      const tab = await opened;
      await tab.waitForURL(url);
      await tab.close();
    }
    assert.ok(await card.evaluate((el) => el.scrollWidth <= document.documentElement.clientWidth));
  },
);
