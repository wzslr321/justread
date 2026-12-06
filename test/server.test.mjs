import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { unstable_startWorker as startWorker } from "wrangler";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";

const serverPath = fileURLToPath(new URL("../server.mjs", import.meta.url));

async function checkReadingApp(transport) {
  const client = new Client({ name: "justread-test", version: "1" });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    const tool = tools.find(item => item.name === "recommend_reading");
    assert.ok(tool);
    const uri = tool._meta.ui.resourceUri;
    const { resources } = await client.listResources();
    assert.ok(resources.some(item => item.uri === uri && item.mimeType === RESOURCE_MIME_TYPE));
    const { contents } = await client.readResource({ uri });
    assert.equal(contents[0].mimeType, RESOURCE_MIME_TYPE);
    assert.ok(contents[0].text.includes("<script>"));
    assert.ok(!contents[0].text.includes("<!-- WIDGET_BUNDLE -->"));
    const first = await client.callTool({ name: tool.name, arguments: {} });
    assert.ok(!first.isError, JSON.stringify(first.content));
    const { activeFocus, article, focuses } = first.structuredContent;
    assert.ok(focuses.some(item => item.id === activeFocus));
    assert.ok(article?.url.startsWith("https://"));
    assert.ok(first.content[0].text.includes(article.url));
    const next = await client.callTool({
      name: tool.name, arguments: { focus: activeFocus, exclude: [article.id] }
    });
    assert.ok(!next.isError);
    assert.notEqual(next.structuredContent.article?.id, article.id);
    const unknown = await client.callTool({ name: tool.name, arguments: { focus: "missing-focus" } });
    assert.ok(!unknown.isError);
    assert.equal(unknown.structuredContent.activeFocus, "");
    for (const focus of focuses) assert.ok(unknown.content[0].text.includes(focus.label));
    const request = { focus: "agent-evals", intent: "CPU and memory limits", maxMinutes: 2 };
    const pool = await client.callTool({ name: "list_reading_candidates", arguments: request });
    assert.ok(!pool.isError);
    const candidates = pool.structuredContent.candidates;
    assert.ok(candidates.length && candidates.every(item => item.minutes <= 2 && item.angle));
    const exact = await client.callTool({ name: tool.name, arguments: { ...request, readingId: candidates[0].id } });
    assert.equal(exact.structuredContent.article.id, candidates[0].id);
    const stale = await client.callTool({ name: tool.name, arguments: { focus: activeFocus, readingId: "removed-editorial-card" } });
    assert.equal(stale.structuredContent.article, null);
    const invalid = await client.callTool({ name: tool.name, arguments: { length: "invalid" } });
    assert.ok(invalid.isError);
  } finally {
    await client.close();
  }
}

test("stdio serves an MCP Apps card, structured suggestions and text fallback", async () => {
  await checkReadingApp(new StdioClientTransport({
    command: process.execPath, args: [serverPath, "--stdio"], stderr: "pipe"
  }));
});

test("the hosted Claude connector serves the starter collection over MCP", { timeout: 30000 }, async t => {
  const worker = await startWorker({
    config: "wrangler.jsonc",
    bindings: { READING_CONFIG: { type: "plain_text", value: "/missing/private-profile.json" } },
    build: { custom: { command: "" } }, // npm pretest already built the widget.
    dev: { persist: false, watch: false, inspector: false, logLevel: "error", server: { port: 0 } }
  });
  t.after(() => worker.dispose());
  const origin = await worker.url;
  const endpoint = new URL("/mcp", origin);
  for (const path of ["/", "/try", "/try/card"]) {
    assert.equal((await fetch(new URL(path, origin))).status, 404);
  }
  assert.equal((await fetch(endpoint)).status, 405);
  const denied = await fetch(endpoint, { method: "POST", headers: { Origin: "https://example.org" } });
  assert.equal(denied.status, 403);
  await checkReadingApp(new StreamableHTTPClientTransport(endpoint, {
    requestInit: { headers: { Origin: "https://claude.ai" } }
  }));
});
