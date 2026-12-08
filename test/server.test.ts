import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Client, InMemoryTransport, StreamableHTTPClientTransport, type Transport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { getToolUiResourceUri } from "@modelcontextprotocol/ext-apps/app-bridge";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { unstable_startWorker as startWorker } from "wrangler";
import { Feed } from "../src/contract.ts";
import { openLibrary } from "../src/library.ts";
import { createServer } from "../src/server.ts";

/** What any host should be able to do with the server, whichever way it connects. */
async function readThrough(transport: Transport) {
  const client = new Client({ name: "justread-test", version: "0.0.0" });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((tool) => tool.name).sort(), ["browse_readings", "show_readings"]);

    const show = tools.find((tool) => tool.name === "show_readings");
    const cardUri = show && getToolUiResourceUri(show);
    assert.ok(cardUri);
    const [card] = (await client.readResource({ uri: cardUri })).contents;
    assert.ok(card && "text" in card);
    assert.equal(card.mimeType, RESOURCE_MIME_TYPE);
    assert.match(card.text, /<script\b/);

    const call = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args });
    const text = (result: Awaited<ReturnType<typeof call>>) =>
      (result.content as { type: string; text?: string }[]).map((part) => part.text).join("\n");

    const opened = await call("show_readings", {});
    const feed = Feed.parse(opened.structuredContent);
    assert.equal(feed.readings.length, 3);
    for (const reading of feed.readings) assert.ok(text(opened).includes(reading.id) && text(opened).includes(reading.url));

    // The model's way to answer a specific question: browse, choose, show.
    const browsed = text(await call("browse_readings", { focus: "Agent evals", maxMinutes: 2 }));
    assert.match(browsed, /infra-noise: .*\(Anthropic Engineering, Krótka lektura, short, 25 s\)/);
    assert.doesNotMatch(browsed, /metr-mergeable-patches/);
    const chosen = Feed.parse((await call("show_readings", { maxMinutes: 2, ids: ["infra-noise"] })).structuredContent);
    assert.equal(chosen.readings[0]?.id, "infra-noise");

    // The card's way to load more.
    const exclude = feed.readings.map((reading) => reading.id);
    const next = Feed.parse((await call("show_readings", { exclude })).structuredContent);
    assert.ok(next.readings.length > 0 && next.readings.every((reading) => !exclude.includes(reading.id)));

    assert.equal((await call("show_readings", { maxMinutes: 0 })).isError, true);
  } finally {
    await client.close();
  }
}

test("a short needs neither a title nor a format: the model sees how its note starts", async () => {
  const short = { id: "post", topics: ["notes"], source: "Ada", description: "Pierwsza myśl.\n\nDruga myśl.", url: "https://example.com/post" };
  const library = openLibrary({ focuses: [{ id: "notes", label: "Notes" }] }, [short]);
  const [near, far] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "justread-test", version: "0.0.0" });
  await Promise.all([createServer("", () => library).connect(far), client.connect(near)]);

  const shown = await client.callTool({ name: "show_readings", arguments: { maxMinutes: 1 } });
  assert.match(JSON.stringify(shown.content), /post: Pierwsza myśl\. Druga myśl\. \(Ada, short, 5 s\)/);
  assert.deepEqual(Feed.parse(shown.structuredContent).readings, [short]);
  await client.close();
});

// Set JUSTREAD_EXTENSION_DIR to an unpacked .mcpb to test the server Claude Desktop will actually run.
const extension = process.env.JUSTREAD_EXTENSION_DIR;
const args = extension
  ? [join(extension, "server/stdio.mjs")]
  : ["--import", "tsx", fileURLToPath(new URL("../src/stdio.ts", import.meta.url))];

test("the desktop server serves the feed over stdio", async () => {
  await readThrough(new StdioClientTransport({ command: process.execPath, args, stderr: "pipe" }));
});

test("the desktop server reports an unreadable profile without leaking it", async () => {
  const client = new Client({ name: "justread-test", version: "0.0.0" });
  const env = { ...process.env, READING_CONFIG: "/missing/private-profile.json" } as Record<string, string>;
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args, env, stderr: "pipe" }));
    const result = await client.callTool({ name: "show_readings", arguments: {} });
    assert.equal(result.isError, true);
    assert.match(JSON.stringify(result), /The config file could not be read\./);
    assert.doesNotMatch(JSON.stringify(result), /private-profile/);
  } finally {
    await client.close();
  }
});

const localWorker = (bindings = {}) =>
  startWorker({
    config: "wrangler.jsonc",
    bindings,
    build: { custom: { command: "" } },
    dev: { persist: false, watch: false, inspector: false, logLevel: "error", server: { port: 0 } },
  });

test("the Worker serves the starter library over HTTP", { timeout: 30_000 }, async (t) => {
  const worker = await localWorker();
  t.after(() => worker.dispose());
  const endpoint = new URL("/mcp", await worker.url);

  assert.equal((await fetch(new URL("/", endpoint))).status, 404);
  assert.equal((await fetch(endpoint)).status, 405);
  const stranger = await fetch(endpoint, { method: "POST", headers: { Origin: "https://example.org" } });
  assert.equal(stranger.status, 403);

  const fromClaude = { requestInit: { headers: { Origin: "https://claude.ai" } } };
  await readThrough(new StreamableHTTPClientTransport(endpoint, fromClaude));
});

test("with a key, the Worker is one reader's own: agents add readings and seen ones stay away", { timeout: 30_000 }, async (t) => {
  const worker = await localWorker({ ACCESS_KEY: { type: "plain_text", value: "open-sesame" } });
  t.after(() => worker.dispose());
  const at = async (path: string) => new URL(path, await worker.url);
  for (const path of ["/mcp", "/mcp/", "/mcp/open-sesam", "/mcp/open-sesame/more"]) {
    assert.equal((await fetch(await at(path), { method: "POST" })).status, 404, path);
  }

  const client = new Client({ name: "justread-test", version: "0.0.0" });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(await at("/mcp/open-sesame")));
  const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
  const shown = async () => Feed.parse((await call("show_readings")).structuredContent);

  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((tool) => tool.name).sort(), ["add_readings", "browse_readings", "curation_brief", "mark_seen", "show_readings"]);
  assert.deepEqual(tools.find((tool) => tool.name === "mark_seen")?._meta, { ui: { visibility: ["app"] } });
  assert.match(JSON.stringify((await call("curation_brief")).content), /Focuses.*agent-evals.*How to write an entry/);

  const post = { id: "fresh-post", topics: ["agent-evals"], source: "Ada", description: "Świeża myśl.", url: "https://example.com/post" };
  assert.match(JSON.stringify((await call("add_readings", { readings: [post] })).content), /Added 1: fresh-post\./);
  assert.match(JSON.stringify((await call("add_readings", { readings: [post] })).content), /Added 0\..*Skipped fresh-post: already in the catalogue\./);
  assert.equal((await call("add_readings", { readings: [{ ...post, url: "http://example.com/plain" }] })).isError, true);

  const feed = await shown();
  assert.equal(feed.tracksSeen, true);
  assert.equal(feed.readings[0]?.id, "fresh-post");

  await call("mark_seen", { ids: ["fresh-post"] });
  assert.equal((await shown()).readings[0]?.id, "metr-mergeable-patches");
});

test("the desktop server opens a reader's own feed and keeps its address to itself", { timeout: 30_000 }, async (t) => {
  const worker = await localWorker({ ACCESS_KEY: { type: "plain_text", value: "open-sesame" } });
  t.after(() => worker.dispose());
  const desktop = async (feed: string) => {
    const client = new Client({ name: "justread-test", version: "0.0.0" });
    t.after(() => client.close());
    const env = { ...process.env, JUSTREAD_FEED: feed } as Record<string, string>;
    await client.connect(new StdioClientTransport({ command: process.execPath, args, env, stderr: "pipe" }));
    return client;
  };

  const own = await desktop(new URL("/mcp/open-sesame", await worker.url).href);
  assert.equal((await own.listTools()).tools.length, 5);
  const [{ uri } = { uri: "" }] = (await own.listResources()).resources;
  assert.match(JSON.stringify(await own.readResource({ uri })), /<!doctype html>/i);
  const post = { id: "fresh-post", topics: ["agent-evals"], source: "Ada", description: "Świeża myśl.", url: "https://example.com/post" };
  await own.callTool({ name: "add_readings", arguments: { readings: [post] } });
  const feed = Feed.parse((await own.callTool({ name: "show_readings", arguments: {} })).structuredContent);
  assert.equal(feed.readings[0]?.id, "fresh-post");

  const lost = await desktop("https://127.0.0.1:9/mcp/secret-key");
  await assert.rejects(lost.listTools(), (error: Error) => /could not reach your feed/.test(error.message) && !/secret-key/.test(error.message));
});
