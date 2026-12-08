/**
 * The server phones reach, as a Cloudflare Worker.
 * Without an ACCESS_KEY it serves the starter library to anyone, read-only, at /mcp.
 * With one it is a single reader's own: /mcp/<key> opens their shelf, which agents can add to.
 */
import { createMcpHandler } from "@modelcontextprotocol/server";
import { openLibrary } from "./library.ts";
import { createServer } from "./server.ts";
import { openShelf } from "./shelf.ts";
import card from "../dist/card.html";
import profile from "../profile.example.json" with { type: "json" };
import readings from "../readings.json" with { type: "json" };

type Env = {
  ACCESS_KEY?: string;
  SHELF: { get(key: string, type: "json"): Promise<unknown>; put(key: string, value: string): Promise<void> };
};

const library = openLibrary(profile, readings);
const allowedOrigins = new Set(["https://claude.ai", "https://chatgpt.com"]);

function serverFor({ ACCESS_KEY, SHELF }: Env) {
  if (!ACCESS_KEY) return createServer(card, () => library);
  const storage = {
    get: (key: string) => SHELF.get(key, "json"),
    put: (key: string, value: unknown) => SHELF.put(key, JSON.stringify(value)),
  };
  const shelf = openShelf(storage, { profile, readings });
  return createServer(card, shelf.library, shelf);
}

/** Compares through digests, so the time it takes says nothing about how close a guess was. */
async function same(a: string, b: string) {
  const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  const [left, right] = await Promise.all([digest(a), digest(b)]);
  return left.reduce((difference, byte, index) => difference | (byte ^ right[index]!), 0) === 0;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = env.ACCESS_KEY ? `/mcp/${env.ACCESS_KEY}` : "/mcp";
    if (!(await same(url.pathname, path))) return new Response("Not found", { status: 404 });
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin && !allowedOrigins.has(origin)) {
      return new Response("Unexpected origin", { status: 403 });
    }
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
    return createMcpHandler(() => serverFor(env), { maxRequestBodySize: 128 * 1024 }).fetch(request);
  },
};
