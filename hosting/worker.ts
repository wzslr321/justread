import { createMcpHandler } from "@modelcontextprotocol/server";
import { createReadingServer } from "../mcp-app.ts";
import { createReader } from "../selection.ts";
import catalog from "../readings.json" with { type: "json" };
import profile from "../profile.example.json" with { type: "json" };
import widget from "../dist/widget.html";

const reader = createReader(profile, catalog);
const mcp = createMcpHandler(() => createReadingServer(widget, () => reader), {
  maxRequestBodySize: 128 * 1024,
});
const allowedOrigins = new Set(["https://claude.ai", "https://chatgpt.com"]);

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin && !allowedOrigins.has(origin))
      return new Response("Unexpected origin", { status: 403 });
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
    return mcp.fetch(request);
  },
};
