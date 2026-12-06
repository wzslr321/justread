import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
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

test("public demo HTTP ignores private configuration and refuses foreign origins", { timeout: 15000 }, async t => {
  // Reserve a free ephemeral port, then start the server there.
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const { port } = reservation.address();
  await new Promise(resolve => reservation.close(resolve));
  const child = spawn(process.execPath, [serverPath, "--public-demo"], {
    env: { PORT: String(port), PATH: process.env.PATH, READING_CONFIG: "/missing/private-test-config.json" },
    stdio: ["ignore", "ignore", "pipe"]
  });
  const closed = once(child, "close");
  t.after(async () => { child.kill(); await closed; });
  const chunks = [];
  for await (const chunk of child.stderr.iterator({ destroyOnReturn: false })) {
    chunks.push(chunk);
    if (Buffer.concat(chunks).toString().includes("MCP listening")) break;
  }
  const url = new URL(`http://127.0.0.1:${port}/mcp`);
  await checkReadingApp(new StreamableHTTPClientTransport(url));
  const invalidOrigin = await fetch(url, { method: "POST", headers: { Origin: "https://example.org" } });
  assert.equal(invalidOrigin.status, 403);
});
