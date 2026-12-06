import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import { createReadingServer } from "../mcp-app.mjs";
import { createReader } from "../selection.mjs";
import catalog from "../readings.json";
import profile from "../profile.example.json";
import widgetHtml from "../dist/widget.html";

const reader = createReader(profile, catalog);
const validator = new CfWorkerJsonSchemaValidator();
const origins = new Set(["https://claude.ai", "https://chatgpt.com"]);

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin && !origins.has(origin)) return new Response("Unexpected origin", { status: 403 });
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
    const server = createReadingServer({
      ...reader,
      widgetHtml, readings: catalog, serverOptions: { jsonSchemaValidator: validator }
    });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: 128 * 1024
    });
    try {
      await server.connect(transport);
      return await transport.handleRequest(request);
    } finally {
      await server.close();
    }
  }
};
