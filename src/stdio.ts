/** The server Claude Desktop runs: a window onto the reader's own feed when they have one, a local library otherwise. */
import { readFile } from "node:fs/promises";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { loadLibrary } from "./config.ts";
import { relay } from "./relay.ts";
import { createServer } from "./server.ts";

// A blank setting arrives empty or as Claude Desktop's own "${user_config...}" placeholder.
const feed = process.env.JUSTREAD_FEED;
if (feed && URL.canParse(feed)) {
  serveStdio(() => relay(feed));
} else {
  const card = await readFile(new URL("../dist/card.html", import.meta.url), "utf8");
  serveStdio(() => createServer(card, loadLibrary));
}
