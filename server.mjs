import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createReadingServer } from "./mcp-app.mjs";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { selectReading, listReadingCandidates } from "./catalog.mjs";
import { publicPage } from "./hosting/public-pages.mjs";

const publicDemo = process.argv.includes("--public-demo");
const bundledReadings = JSON.parse(await readFile(new URL("./readings.json", import.meta.url), "utf8"));
const widgetHtml = await readFile(new URL("./dist/widget.html", import.meta.url), "utf8");

function newServer() {
  const options = { publicDemo };
  return createReadingServer({
    recommend: args => selectReading(args, options),
    shortlist: args => listReadingCandidates(args, options),
    widgetHtml,
    readings: bundledReadings
  });
}

function readHttpConfig() {
  const port = Number(process.env.PORT ?? 8787);
  const host = publicDemo ? "127.0.0.1" : (process.env.READING_BIND ?? "127.0.0.1");
  const token = publicDemo ? undefined : process.env.READING_BEARER_TOKEN;
  const externalUrl = !publicDemo && process.env.READING_PUBLIC_ORIGIN && new URL(process.env.READING_PUBLIC_ORIGIN);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT.");
  if (externalUrl && (externalUrl.protocol !== "https:" || externalUrl.href !== externalUrl.origin + "/")) {
    throw new Error("READING_PUBLIC_ORIGIN must be an HTTPS origin.");
  }
  if (token && token.length < 32) throw new Error("READING_BEARER_TOKEN must be at least 32 characters.");
  const loopback = ["127.0.0.1", "localhost", "::1"].includes(host);
  if ((!loopback || externalUrl) && !token) {
    throw new Error("External HTTP requires READING_BEARER_TOKEN and a TLS-terminating gateway.");
  }
  const allowedHosts = ["127.0.0.1", "localhost", "[::1]"].map(name => `${name}:${port}`);
  const allowedOrigins = allowedHosts.map(name => `http://${name}`);
  if (publicDemo) allowedOrigins.push("https://claude.ai", "https://chatgpt.com");
  if (externalUrl) {
    allowedHosts.push(externalUrl.host);
    allowedOrigins.push(externalUrl.origin);
  }
  return { port, host, token, allowedHosts, allowedOrigins };
}

function matchesToken(authorization, token) {
  if (!token) return true;
  const expected = Buffer.from(`Bearer ${token}`);
  const supplied = Buffer.from(authorization ?? "");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

async function startHttpServer() {
  const config = readHttpConfig();
  const [landing, reader] = publicDemo
    ? await Promise.all(["./hosting/connect.html", "./dist/try.html"].map(path => readFile(new URL(path, import.meta.url), "utf8")))
    : [];
  const templates = { landing, reader, card: widgetHtml };
  const http = createServer(async (req, res) => {
    if (publicDemo && (req.method === "GET" || req.method === "HEAD")) {
      const page = publicPage(req.url.split("?", 1)[0], templates);
      if (page) { res.writeHead(200, page.headers).end(req.method === "HEAD" ? undefined : page.body); return; }
    }
    if (req.url !== "/mcp") { res.writeHead(404).end(); return; }
    if (!matchesToken(req.headers.authorization, config.token)) {
      res.writeHead(401, { "WWW-Authenticate": "Bearer" }).end(); return;
    }
    const server = newServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      enableDnsRebindingProtection: true,
      allowedHosts: config.allowedHosts,
      allowedOrigins: config.allowedOrigins,
      maxRequestBodySize: 128 * 1024
    });
    res.on("close", () => { server.close().catch(error => console.error("MCP close error:", error.message)); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch (error) {
      console.error("MCP request error:", error.message);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  http.listen(config.port, config.host, () => {
    console.error(`JustRead MCP listening on ${config.host}:${config.port}/mcp`);
  });
}

if (process.argv.includes("--stdio")) {
  await newServer().connect(new StdioServerTransport());
} else {
  await startHttpServer();
}
