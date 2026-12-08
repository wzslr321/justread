/**
 * Drives the built card in a real browser, inside the playground host.
 * Set PLAYWRIGHT_CHANNEL=chrome to use an installed Chrome instead of Playwright's Chromium.
 * Set CARD_SCREENSHOTS=<folder> to keep pictures of the states the tests pass through.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { chromium, devices, type Browser, type Page } from "playwright";
import { createServer, type ViteDevServer } from "vite";

let playground: ViteDevServer;
let browser: Browser;

before(async () => {
  playground = await createServer({ configFile: "dev/vite.config.ts", logLevel: "error" });
  await playground.listen();
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
});
after(() => Promise.all([browser?.close(), playground?.close()]));

/** A short screen keeps the end of the list out of view, so more readings load only when a test scrolls. */
const phone = { ...devices["iPhone 13"], viewport: { width: 390, height: 480 } };

async function open(query = "", device = phone) {
  const page = await browser.newPage(device);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(`${playground.resolvedUrls!.local[0]}${query}`);
  const card = page.frameLocator("iframe");
  await card.getByRole("main").waitFor();
  // Late fonts move the layout; wait for them so a click lands where it was aimed.
  await page.evaluate(() => document.fonts.ready);
  await card.locator("html").evaluate(() => document.fonts.ready);

  /** What the card has asked the host to do. The request crosses frames, so wait for it to arrive. */
  async function asked(event: string) {
    type Log = { hostLog: { event: string; detail: any }[] };
    const entries = (wanted: string) => (window as unknown as Log).hostLog.filter((entry) => entry.event === wanted);
    await page.waitForFunction((wanted) => (window as unknown as Log).hostLog.some((entry) => entry.event === wanted), event);
    return page.evaluate(entries, event);
  }
  return { page, card, problems, asked };
}

async function snapshot(page: Page, name: string) {
  const folder = process.env.CARD_SCREENSHOTS;
  if (folder) await page.screenshot({ path: join(folder, `${name}.png`) });
}

test("opens with three readings and loads the rest as the reader scrolls", async () => {
  const { page, card, problems } = await open();
  await card.getByRole("heading", { name: "Testy przeszły. Czy maintainer przyjąłby ten PR?" }).waitFor();
  assert.equal(await card.getByRole("heading").count(), 3, "nothing loads while the end of the list is off screen");

  const end = card.getByText("That is everything in this focus.");
  while (!(await end.isVisible())) await page.mouse.wheel(0, 500);
  const titles = await card.getByRole("heading").allTextContents();
  assert.equal(titles.length, 15);
  assert.equal(new Set(titles).size, 15);
  assert.deepEqual(problems, []);
  assert.equal(await page.evaluate(() => "hostLog" in window && JSON.stringify(window.hostLog).includes("seen")), false, "nobody keeps track");
});

test("tells a server that keeps track which shorts went by and which articles were opened", async () => {
  const { page, card, asked } = await open("?tracks");
  const article = card.locator("ol > li").first();
  await article.getByRole("heading").waitFor();

  // Reaching the end of the page means the shorts on it are done. The unopened article stays for later.
  await card.getByRole("button", { name: "Show more" }).scrollIntoViewIfNeeded();
  assert.deepEqual((await asked("seen"))[0]?.detail, { ids: ["what-counts-as-done", "infra-noise"] });

  await article.click({ position: { x: 20, y: 20 } });
  await page.waitForFunction(() => "hostLog" in window && JSON.stringify(window.hostLog).includes('"ids":["metr-mergeable-patches"]'));
  const reported = (await asked("seen")).flatMap((report) => report.detail.ids);
  assert.equal(new Set(reported).size, reported.length, "each reading is reported once");
});

test("switches focus and time limit, and tells the model what is on screen", async () => {
  const { card, asked } = await open("?slow");
  const factories = card.getByRole("radio", { name: "Software factories" });
  await factories.click();
  assert.equal(await factories.getAttribute("aria-checked"), "true", "the pill answers before the server does");
  await card.getByRole("heading", { name: "Po co Stripe drugi agent, skoro pierwszy dowiózł integrację?" }).waitFor();

  await card.getByRole("radio", { name: "up to 1 min" }).click();
  await card.getByText("That is everything up to 1 min in this focus.").waitFor();
  assert.equal(await card.getByRole("heading").count(), 1);
  await card.getByRole("heading", { name: "Kto pilnuje wymagań, gdy agent może zmienić również test?" }).waitFor();

  const [latest] = (await asked("context")).slice(-1);
  assert.match(latest!.detail.content[0].text, /software-factories.*up to 1 min[\s\S]*strongdm-held-out-stories/);
});

test("the newest tap wins when replies arrive late", async () => {
  const { card } = await open("?slow");
  const evals = card.getByRole("radio", { name: "Agent evals" });
  await card.getByRole("radio", { name: "Software factories" }).click();
  await evals.click();
  assert.equal(await evals.getAttribute("aria-checked"), "true");
  await card.getByRole("list").and(card.locator("[aria-busy=false]")).waitFor();
  await card.getByRole("heading").first().and(card.getByRole("heading", { name: /^Testy przeszły/ })).waitFor();
});

test("an article opens its note on a tap; the original and the chat are one more tap away", async () => {
  const { card, asked } = await open();
  const reading = card.locator("ol > li").first();
  const note = reading.getByText("Czworo maintainerów z trzech repozytoriów");
  assert.equal(await note.isVisible(), false);

  await reading.click({ position: { x: 20, y: 20 } }); // on the reading time, well away from the title
  await note.waitFor();
  assert.equal(await reading.getByRole("button", { expanded: true }).count(), 1);

  await reading.getByRole("link", { name: "Open original" }).click();
  const opened = (await asked("open")).map((entry) => entry.detail.url);
  assert.deepEqual(opened, ["https://metr.org/notes/2026-03-10-many-swe-bench-passing-prs-would-not-be-merged-into-main/"]);

  await reading.getByRole("button", { name: "Discuss in chat" }).click();
  const [message] = await asked("message");
  assert.match(message!.detail.content[0].text, /Testy przeszły/);
  assert.equal(await note.isVisible(), true, "the note stays open after both");
});

test("a short is there to read at once, with its sources or its original", async () => {
  const { card, asked } = await open();
  const [synthesis, post] = [card.locator("ol > li").nth(1), card.locator("ol > li").nth(2)];
  assert.equal(await synthesis.getByText("W τ-bench klient może usłyszeć").isVisible(), true);
  assert.equal(await synthesis.getByRole("button", { expanded: false }).count(), 0, "nothing to open");
  assert.equal(await synthesis.getByText("35 sec").count() + (await synthesis.getByText("35", { exact: true }).count()), 1);
  assert.equal(await post.getByRole("link", { name: "Open original" }).count(), 1);

  const sources = synthesis.getByRole("list", { name: "Sources" }).getByRole("link");
  assert.equal(await sources.count(), 3);
  assert.equal(await synthesis.getByRole("link", { name: "Open original" }).count(), 0);

  await sources.nth(1).click();
  assert.deepEqual((await asked("open")).map((entry) => entry.detail.url), ["https://arxiv.org/abs/2310.06770"]);
});

test("starts from the model's arguments", async () => {
  const { card } = await open(`?query=${encodeURIComponent(JSON.stringify({ maxMinutes: 2, ids: ["infra-noise"] }))}`);
  await card.getByRole("heading").first().and(card.getByRole("heading", { name: /^Sześć punktów procentowych/ })).waitFor();
  assert.equal(await card.getByRole("radio", { name: "up to 2 min" }).getAttribute("aria-checked"), "true");
});

test("says what went wrong and recovers", async () => {
  const { card } = await open("?fail=1");
  await card.getByRole("radio", { name: "Software factories" }).click();
  await card.getByRole("alert").getByText("Could not load the readings.").waitFor();
  await card.getByRole("button", { name: "Try again" }).click();
  await card.getByRole("heading", { name: /^Po co Stripe drugi agent/ }).waitFor();

  const cancelled = await open("?cancelled");
  await cancelled.card.getByRole("button", { name: "Try again" }).click();
  await cancelled.card.getByRole("heading", { name: /^Testy przeszły/ }).waitFor();
});

test("stands on its own in dark mode and without a host palette", async () => {
  const light = await open("?theme=light", devices["iPhone 13"]);
  await snapshot(light.page, "light");
  const dark = await open("?theme=dark", devices["iPhone 13"]);
  await dark.card.locator("ol > li").first().click({ position: { x: 20, y: 20 } });
  await snapshot(dark.page, "dark");

  const bare = await open("?bare&theme=dark", devices["Desktop Chrome"]);
  const heading = bare.card.getByRole("heading").first();
  await heading.waitFor();
  assert.equal(await heading.evaluate((element) => getComputedStyle(element).color), "rgb(243, 241, 234)");
  await snapshot(bare.page, "bare");
});

test("speaks Polish to a reader whose Claude is in Polish", async () => {
  const { card } = await open("?lang=pl");
  await card.getByRole("radio", { name: "do 1 min" }).waitFor();
  assert.equal(await card.getByRole("link", { name: "Otwórz oryginał" }).count() > 0, true);
});
