/**
 * The server phones reach, as a Cloudflare Worker. It holds one reader's feed on top of the starter collection.
 * /new starts that feed, once. /mcp asks a client to connect and takes the feed's key.
 * /mcp/<key> opens the feed directly, for clients that cannot show a page.
 */
import { OAuthProvider, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { connect, feedId, startFeed, type Feeds } from "./connect.ts";
import { createServer } from "./server.ts";
import { openShelf } from "./shelf.ts";
import card from "../dist/card.html";
import profile from "../profile.example.json" with { type: "json" };
import readings from "../readings.json" with { type: "json" };

type Env = {
  /** Optional: a key the owner chose for the feed, in place of the one /new generates. */
  ACCESS_KEY?: string;
  OAUTH_PROVIDER: OAuthHelpers;
  SHELF: {
    get(key: string, type: "json"): Promise<unknown>;
    put(key: string, value: string): Promise<void>;
    list(options: { prefix: string; limit: number }): Promise<{ keys: unknown[]; list_complete: boolean }>;
  };
};

const allowedOrigins = new Set(["https://claude.ai", "https://chatgpt.com"]);

const feedsIn = ({ SHELF, ACCESS_KEY }: Env): Feeds => ({
  exists: async (feed) => (ACCESS_KEY && feed === (await feedId(ACCESS_KEY))) || (await SHELF.get(`feed:${feed}`, "json")) !== null,
  async any() {
    if (ACCESS_KEY) return true;
    // An empty page that is not the last hides keys the store is still settling, so it counts as a feed.
    const { keys, list_complete } = await SHELF.list({ prefix: "feed:", limit: 1 });
    return keys.length > 0 || !list_complete;
  },
  create: (feed) => SHELF.put(`feed:${feed}`, JSON.stringify({ created: new Date().toISOString() })),
});

/** Answers an MCP request from one reader's shelf. */
function serve(request: Request, { SHELF }: Env, feed: string): Response | Promise<Response> {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin && !allowedOrigins.has(origin)) {
    return new Response("Unexpected origin", { status: 403 });
  }
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });

  const storage = {
    get: (key: string) => SHELF.get(`feed:${feed}:${key}`, "json"),
    put: (key: string, value: unknown) => SHELF.put(`feed:${feed}:${key}`, JSON.stringify(value)),
  };
  const shelf = openShelf(storage, { profile, readings });
  return createMcpHandler(() => createServer(card, shelf.library, shelf), { maxRequestBodySize: 128 * 1024 }).fetch(request);
}

/** The sign-in side of the Worker. It has to name its own address, which it learns from the request. */
const connected = (origin: string) =>
  new OAuthProvider<Env>({
    resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin] },
    apiRoute: "/mcp",
    apiHandler: {
      fetch: (request: Request, env: Env, ctx: { props: unknown }) => serve(request, env, (ctx.props as { feed: string }).feed),
    },
    defaultHandler: {
      fetch(request: Request, env: Env) {
        const { pathname } = new URL(request.url);
        if (pathname === "/authorize") return connect(request, env.OAUTH_PROVIDER, feedsIn(env));
        if (pathname === "/new") return startFeed(request, feedsIn(env));
        return new Response("Not found", { status: 404 });
      },
    },
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/token",
    clientRegistrationEndpoint: "/register",
    clientIdMetadataDocumentEnabled: true,
    scopesSupported: ["feed"],
    requiredScopes: ["feed"],
  });

type Context = Parameters<OAuthProvider<Env>["fetch"]>[2];

export default {
  async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
    const url = new URL(request.url);
    const key = /^\/mcp\/([^/]+)$/.exec(url.pathname)?.[1];
    if (!key) return connected(url.origin).fetch(request, env, ctx);
    const feed = await feedId(key);
    return (await feedsIn(env).exists(feed)) ? serve(request, env, feed) : new Response("Not found", { status: 404 });
  },
};
