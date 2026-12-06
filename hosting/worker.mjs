import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import { createReadingServer } from "../mcp-app.mjs";
import { createReader } from "../selection.mjs";
import catalog from "../readings.json";
import profile from "../profile.example.json";
import widgetHtml from "../dist/widget.html";
import connectPage from "./connect.html";
import tryPage from "../dist/try.html";
import { publicPage } from "./public-pages.mjs";

const reader = createReader(profile, catalog);
const validator = new CfWorkerJsonSchemaValidator();
const origins = new Set(["https://claude.ai", "https://chatgpt.com"]);

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "GET" || request.method === "HEAD") {
      const page = publicPage(url.pathname, { landing: connectPage, reader: tryPage, card: widgetHtml });
      if (page) return new Response(request.method === "HEAD" ? null : page.body, { headers: page.headers });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin && !origins.has(origin)) return new Response("Unexpected origin", { status: 403 });
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
    const server = createReadingServer({
      recommend: args => reader.recommend(args), shortlist: args => reader.shortlist(args),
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
