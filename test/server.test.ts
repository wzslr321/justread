import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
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

/** Connects the way Claude does: registers itself, opens the connect page, answers it and trades the code for a token. */
async function connectReader(base: URL, answer: Record<string, string>) {
  const redirect = "https://client.example/callback";
  const post = (path: string, body: URLSearchParams | string, headers: Record<string, string> = {}) =>
    fetch(new URL(path, base), { method: "POST", redirect: "manual", headers, body });
  const registration = { client_name: "Test <client>", redirect_uris: [redirect], token_endpoint_auth_method: "none" };
  const registered = await post("/register", JSON.stringify(registration), { "Content-Type": "application/json" });
  const { client_id } = (await registered.json()) as { client_id: string };

  const verifier = randomBytes(32).toString("base64url");
  const asked = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: redirect,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "kept",
    scope: "feed",
    resource: new URL("/mcp", base).href,
  });
  const shown = await fetch(new URL(`/authorize?${asked}`, base));
  const page = await shown.text();
  const handle = /name="handle" value="([^"]+)"/.exec(page)?.[1] ?? "";
  const Cookie = shown.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
  const answered = await post(`/authorize?${asked}`, new URLSearchParams({ handle, ...answer }), { Cookie });
  const result = await answered.text();
  const back = answered.headers.get("Location") ?? /href="([^"]+)"/.exec(result)?.[1]?.replaceAll("&#38;", "&");
  if (!back) return { page, result };

  const code = new URL(back).searchParams.get("code") ?? "";
  const grant = { grant_type: "authorization_code", code, redirect_uri: redirect, client_id, code_verifier: verifier };
  const { access_token } = (await (await post("/token", new URLSearchParams(grant))).json()) as { access_token: string };
  const client = new Client({ name: "justread-test", version: "0.0.0" });
  const requestInit = { headers: { Authorization: `Bearer ${access_token}` } };
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", base), { requestInit }));
  return { page, result, client, key: /<code>([^<]+)<\/code>/.exec(result)?.[1] };
}

const post = { id: "fresh-post", topics: ["agent-evals"], source: "Ada", description: "Świeża myśl.", url: "https://example.com/post" };
const firstShown = async (client: Client) =>
  Feed.parse((await client.callTool({ name: "show_readings", arguments: {} })).structuredContent).readings[0]?.id;

test("a Worker holds one feed: /new starts it once and its key opens it from anywhere", { timeout: 60_000 }, async (t) => {
  const worker = await localWorker();
  t.after(() => worker.dispose());
  const base = await worker.url;
  assert.equal((await fetch(new URL("/", base))).status, 404);
  const unconnected = await fetch(new URL("/mcp", base), { method: "POST" });
  assert.equal(unconnected.status, 401);
  assert.match(unconnected.headers.get("WWW-Authenticate") ?? "", /resource_metadata/);

  // The reader starts the feed on a page and gets its address, for clients that cannot show a page.
  const start = (method: string) => fetch(new URL("/new", base), { method });
  assert.match(await (await start("GET")).text(), /Start a new feed/);
  const address = /<code>([^<]+)<\/code>/.exec(await (await start("POST")).text())?.[1] ?? "";
  assert.match(address, /\/mcp\/[0-9a-f]{64}$/);
  const direct = new Client({ name: "justread-test", version: "0.0.0" });
  t.after(() => direct.close());
  await direct.connect(new StreamableHTTPClientTransport(new URL(address)));
  assert.equal(await firstShown(direct), "metr-mergeable-patches");
  await direct.callTool({ name: "add_readings", arguments: { readings: [post] } });

  // From then on nobody starts another: not on the page, not while connecting.
  for (const method of ["GET", "POST"]) {
    const closed = await start(method);
    assert.equal(closed.status, 403);
    assert.doesNotMatch(await closed.text(), /<code>|<button/);
  }
  const second = await connectReader(base, { feed: "new" });
  assert.equal(second.client, undefined);
  assert.doesNotMatch(second.page, /value="new"/, "the connect page stops offering a new feed");
  assert.match(second.result, /This Worker already has a feed\./);

  // The key opens the same feed for a client that connects.
  const connected = await connectReader(base, { key: address.split("/").at(-1)! });
  t.after(() => connected.client?.close());
  assert.match(connected.page, /Connect Test &#60;client&#62; to JustRead/, "the page names the app, escaped");
  assert.match(connected.page, /client\.example/, "and says where access goes");
  assert.equal(await firstShown(connected.client!), "fresh-post");

  const stranger = await connectReader(base, { key: "not-a-key" });
  assert.equal(stranger.client, undefined);
  assert.match(stranger.result, /No feed has this key\./);
  assert.equal((await fetch(new URL("/mcp/not-a-key", base), { method: "POST" })).status, 404);
});

test("a reader who connects before the feed exists starts it there and sees its key once", { timeout: 60_000 }, async (t) => {
  const worker = await localWorker();
  t.after(() => worker.dispose());
  const base = await worker.url;

  const ada = await connectReader(base, { feed: "new" });
  t.after(() => ada.client?.close());
  assert.match(ada.page, /value="new"/, "a Worker without a feed offers to start one");
  assert.match(ada.key ?? "", /^[0-9a-f]{64}$/);
  await ada.client!.callTool({ name: "add_readings", arguments: { readings: [post] } });
  await ada.client!.callTool({ name: "set_focuses", arguments: { focuses: [{ id: "evals", label: "Moje evale", topics: ["agent-evals"] }] } });
  const adas = Feed.parse((await ada.client!.callTool({ name: "show_readings", arguments: {} })).structuredContent);
  assert.deepEqual([adas.readings[0]?.id, adas.focuses.map((focus) => focus.label)], ["fresh-post", ["Moje evale"]]);

  const bob = await connectReader(base, { feed: "new" });
  assert.match(bob.result, /This Worker already has a feed\./, "the Worker is Ada's now");
  assert.equal((await fetch(new URL("/new", base))).status, 403);
  const again = await connectReader(base, { key: ada.key! });
  t.after(() => again.client?.close());
  assert.equal(await firstShown(again.client!), "fresh-post");
});

test("a key the owner chose opens a feed without connecting: agents add readings and seen ones stay away", { timeout: 30_000 }, async (t) => {
  const worker = await localWorker({ ACCESS_KEY: { type: "plain_text", value: "open-sesame" } });
  t.after(() => worker.dispose());
  const at = async (path: string) => new URL(path, await worker.url);
  assert.equal((await fetch(await at("/mcp/open-sesam"), { method: "POST" })).status, 404);
  assert.equal((await fetch(await at("/mcp"), { method: "POST" })).status, 401);
  for (const method of ["GET", "POST"]) {
    assert.equal((await fetch(await at("/new"), { method })).status, 403, "the owner's key is the feed, so there is none to start");
  }
  const connected = await connectReader(await at("/"), { key: "open-sesame" });
  t.after(() => connected.client?.close());
  assert.equal(await firstShown(connected.client!), "metr-mergeable-patches", "and it opens the feed for a client that connects");

  const client = new Client({ name: "justread-test", version: "0.0.0" });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(await at("/mcp/open-sesame")));
  const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
  const shown = async () => Feed.parse((await call("show_readings")).structuredContent);

  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((tool) => tool.name).sort(), ["add_readings", "browse_readings", "curation_brief", "mark_seen", "set_focuses", "show_readings"]);
  assert.deepEqual(tools.find((tool) => tool.name === "mark_seen")?._meta, { ui: { visibility: ["app"] } });
  assert.match(JSON.stringify((await call("curation_brief")).content), /Focuses.*agent-evals.*How to write an entry/);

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
  assert.match(own.getInstructions() ?? "", /keep it fed as you work/, "the model is told to feed it here too");
  assert.equal((await own.listTools()).tools.length, 6);
  const [{ uri } = { uri: "" }] = (await own.listResources()).resources;
  assert.match(JSON.stringify(await own.readResource({ uri })), /<!doctype html>/i);
  await own.callTool({ name: "add_readings", arguments: { readings: [post] } });
  const feed = Feed.parse((await own.callTool({ name: "show_readings", arguments: {} })).structuredContent);
  assert.equal(feed.readings[0]?.id, "fresh-post");

  const lost = await desktop("https://127.0.0.1:9/mcp/secret-key");
  await assert.rejects(lost.listTools(), (error: Error) => /could not reach your feed/.test(error.message) && !/secret-key/.test(error.message));
});
