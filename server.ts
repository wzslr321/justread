import { readFile } from "node:fs/promises";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { loadReader } from "./catalog.ts";
import { createReadingServer } from "./mcp-app.ts";

const widget = await readFile(new URL("./dist/widget.html", import.meta.url), "utf8");
serveStdio(() => createReadingServer(widget, loadReader));
