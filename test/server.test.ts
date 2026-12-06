import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport, type Transport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { getToolUiResourceUri } from "@modelcontextprotocol/ext-apps/app-bridge";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { unstable_startWorker as startWorker } from "wrangler";
import { selectionSchema, shortlistSchema } from "../contract.ts";

async function checkReadingApp(transport: Transport) {
  const client = new Client({ name: "justread-test", version: "1" });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    const tool = tools.find((item) => item.name === "recommend_reading");
    assert.ok(tool);
    const uri = getToolUiResourceUri(tool);
    assert.ok(uri);
    const { resources } = await client.listResources();
    assert.ok(resources.some((item) => item.uri === uri && item.mimeType === RESOURCE_MIME_TYPE));
    const [card] = (await client.readResource({ uri })).contents;
    assert.ok(card && "text" in card);
    assert.equal(card.mimeType, RESOURCE_MIME_TYPE);
    assert.match(card.text, /<script\b/);
    assert.match(card.text, /<style\b/);
    for (const oldUri of ["ui://justread/card-v3.html", "ui://reading/pilot-v2.html"]) {
      const [legacy] = (await client.readResource({ uri: oldUri })).contents;
      assert.ok(legacy && "text" in legacy);
      assert.equal(legacy.text, card.text);
    }

    const recommend = (args: Record<string, unknown>) =>
      client.callTool({ name: tool.name, arguments: args });
    const first = await recommend({});
    const { article, alternatives, nextCursor, focuses, activeFocus } = selectionSchema.parse(
      first.structuredContent,
    );
    assert.ok(article && focuses.some((focus) => focus.id === activeFocus));
    assert.equal(alternatives.length, 2);
    assert.equal(nextCursor, alternatives.at(-1)?.id);
    const page = [article, ...alternatives];
    for (const item of page) {
      assert.ok(
        first.content.some(
          (part) => part.type === "text" && part.text.includes(item.url) && part.text.includes(item.title),
        ),
      );
    }
    const continued = selectionSchema.parse((await recommend({ after: nextCursor })).structuredContent);
    assert.ok(continued.article);
    const seen = new Set(page.map((item) => item.id));
    assert.ok([continued.article, ...continued.alternatives].every((item) => !seen.has(item.id)));
    const legacy = selectionSchema.parse({ focuses, activeFocus, article, exhausted: false });
    assert.deepEqual(legacy.alternatives, []);
    assert.equal(legacy.nextCursor, null);
    const next = await recommend({ focus: activeFocus, exclude: [article.id] });
    assert.notEqual(selectionSchema.parse(next.structuredContent).article?.id, article.id);

    const unknown = await recommend({ focus: "missing-focus" });
    assert.equal(selectionSchema.parse(unknown.structuredContent).activeFocus, "");
    for (const focus of focuses)
      assert.ok(unknown.content.some((part) => part.type === "text" && part.text.includes(focus.label)));
    const args = { focus: "agent-evals", intent: "CPU and memory limits", maxMinutes: 2 };
    const pool = await client.callTool({ name: "list_reading_candidates", arguments: args });
    const { candidates } = shortlistSchema.parse(pool.structuredContent);
    const [best] = candidates;
    assert.ok(best && candidates.every((item) => item.minutes <= 2 && item.angle));
    const exact = await recommend({ ...args, readingId: best.id });
    assert.equal(selectionSchema.parse(exact.structuredContent).article?.id, best.id);
    const stale = await recommend({ focus: activeFocus, readingId: "removed-card" });
    assert.equal(selectionSchema.parse(stale.structuredContent).article, null);
    assert.ok((await recommend({ length: "invalid" })).isError);
  } finally {
    await client.close();
  }
}

test("the desktop server serves a card over stdio", async () => {
  const source = fileURLToPath(new URL("../server.ts", import.meta.url));
  const extension = process.env.JUSTREAD_EXTENSION_DIR;
  const args = extension ? [join(extension, "server/server.mjs"), "--stdio"] : ["--import", "tsx", source];
  await checkReadingApp(new StdioClientTransport({ command: process.execPath, args, stderr: "pipe" }));
});

test("the Worker serves the bundled collection over HTTP", { timeout: 30_000 }, async (t) => {
  const worker = await startWorker({
    config: "wrangler.jsonc",
    bindings: { READING_CONFIG: { type: "plain_text", value: "/missing/private-profile.json" } },
    build: { custom: { command: "" } },
    dev: { persist: false, watch: false, inspector: false, logLevel: "error", server: { port: 0 } },
  });
  t.after(() => worker.dispose());
  const origin = await worker.url;
  const endpoint = new URL("/mcp", origin);
  for (const path of ["/", "/try", "/try/card"])
    assert.equal((await fetch(new URL(path, origin))).status, 404);
  assert.equal((await fetch(endpoint)).status, 405);
  const denied = await fetch(endpoint, { method: "POST", headers: { Origin: "https://example.org" } });
  assert.equal(denied.status, 403);
  await checkReadingApp(
    new StreamableHTTPClientTransport(endpoint, {
      requestInit: { headers: { Origin: "https://claude.ai" } },
    }),
  );
});
