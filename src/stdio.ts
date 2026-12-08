/** The server Claude Desktop runs. */
import { readFile } from "node:fs/promises";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { loadLibrary } from "./config.ts";
import { createServer } from "./server.ts";

const card = await readFile(new URL("../dist/card.html", import.meta.url), "utf8");
serveStdio(() => createServer(card, loadLibrary));
