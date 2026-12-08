import { Client, ProtocolError, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Server, type CallToolResult } from "@modelcontextprotocol/server";
import { STANDING } from "./server.ts";
import metadata from "../package.json" with { type: "json" };

/**
 * Passes every request on to a JustRead server elsewhere, so Claude Desktop opens the reader's own feed.
 * The address holds the reader's key: nothing here logs it or repeats it in an error.
 */
export function relay(address: string) {
  const info = { name: metadata.name, title: "JustRead", version: metadata.version };
  // A feed elsewhere is the reader's own, so the model gets the same standing instructions as from the feed itself.
  const server = new Server(info, { capabilities: { tools: {}, resources: {} }, instructions: STANDING });
  let feed: Promise<Client> | undefined;

  /** Connects on the first request, and again after a failure. */
  async function connect() {
    const client = new Client(info);
    await client.connect(new StreamableHTTPClientTransport(new URL(address)));
    return client;
  }

  async function reach<Result>(ask: (feed: Client) => Promise<Result>) {
    try {
      return await ask(await (feed ??= connect()));
    } catch (error) {
      if (error instanceof ProtocolError) throw error; // the feed answered, and its answer names no address
      feed = undefined;
      throw new Error("JustRead could not reach your feed. Check the feed address in the extension's settings.");
    }
  }

  server.setRequestHandler("tools/list", ({ params }) => reach((feed) => feed.listTools(params)));
  server.setRequestHandler("resources/list", ({ params }) => reach((feed) => feed.listResources(params)));
  server.setRequestHandler("resources/read", ({ params }) => reach((feed) => feed.readResource(params)));
  server.setRequestHandler("tools/call", ({ params }) => reach((feed) => feed.callTool(params) as Promise<CallToolResult>));
  return server;
}
