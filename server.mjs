import { readFile } from "node:fs/promises";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createReadingServer } from "./mcp-app.mjs";
import { loadReader } from "./catalog.mjs";
import readings from "./readings.json" with { type: "json" };

const widgetHtml = await readFile(new URL("./dist/widget.html", import.meta.url), "utf8");
const server = createReadingServer({
  widgetHtml, readings,
  recommend: async args => (await loadReader()).recommend(args),
  shortlist: async args => (await loadReader()).shortlist(args),
});
await server.connect(new StdioServerTransport());
