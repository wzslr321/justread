/** The server phones reach: a Cloudflare Worker that serves the starter library at /mcp. */
import { createMcpHandler } from "@modelcontextprotocol/server";
import { openLibrary } from "./library.ts";
import { createServer } from "./server.ts";
import card from "../dist/card.html";
import profile from "../profile.example.json" with { type: "json" };
import readings from "../readings.json" with { type: "json" };

const library = openLibrary(profile, readings);
const mcp = createMcpHandler(() => createServer(card, () => library), { maxRequestBodySize: 128 * 1024 });
const allowedOrigins = new Set(["https://claude.ai", "https://chatgpt.com"]);

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin && !allowedOrigins.has(origin)) {
      return new Response("Unexpected origin", { status: 403 });
    }
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
    return mcp.fetch(request);
  },
};
