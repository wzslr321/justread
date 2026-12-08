/** Packs the server and the card into dist/justread.mcpb, the file Claude Desktop installs. */
import { readFile, writeFile } from "node:fs/promises";
import { strToU8, zipSync } from "fflate";
import { build } from "vite";
import pkg from "../package.json" with { type: "json" };

// Claude Desktop brings its own Node but no node_modules, so the server ships as one file.
await build({
  configFile: false,
  ssr: { noExternal: true },
  build: {
    ssr: "src/stdio.ts",
    target: "node22",
    outDir: "dist/desktop",
    license: { fileName: "server-licenses.md" },
    rolldownOptions: { output: { entryFileNames: "stdio.mjs", codeSplitting: false } },
  },
});

const manifest = {
  manifest_version: "0.3",
  name: pkg.name,
  display_name: "JustRead",
  version: pkg.version,
  description: pkg.description,
  author: { name: "JustRead contributors" },
  compatibility: { runtimes: { node: pkg.engines.node } },
  server: {
    type: "node",
    entry_point: "server/stdio.mjs",
    mcp_config: {
      command: "node",
      args: ["${__dirname}/server/stdio.mjs"],
      env: { JUSTREAD_FEED: "${user_config.feed}", READING_CONFIG: "${user_config.reading_config}" },
    },
  },
  user_config: {
    feed: {
      type: "string",
      title: "Your feed address",
      sensitive: true,
      required: false,
      description: "Optional. The address of your own JustRead feed, ending in /mcp/ and its key. Leave blank for the starter collection.",
    },
    reading_config: {
      type: "file",
      title: "Configuration file",
      required: false,
      description: "Optional personal reading profile. Leave blank for the starter collection.",
    },
  },
  tools: [
    { name: "show_readings", description: "Open the reading feed." },
    { name: "browse_readings", description: "List the readings in a focus for the model to choose from." },
    { name: "set_focuses", description: "With your own feed: save what you want to read about." },
    { name: "curation_brief", description: "With your own feed: what an agent reads before it adds readings." },
    { name: "add_readings", description: "With your own feed: add readings to it." },
  ],
};

const notices = await Promise.all(
  ["dist/desktop/server-licenses.md", "dist/card-licenses.md"].map((path) => readFile(path, "utf8")),
);
// The server looks for the card one folder up, in dist/, exactly as it does in a checkout.
const archive = zipSync(
  {
    "manifest.json": strToU8(JSON.stringify(manifest, null, 2)),
    "server/stdio.mjs": await readFile("dist/desktop/stdio.mjs"),
    "dist/card.html": await readFile("dist/card.html"),
    "THIRD-PARTY-NOTICES.txt": strToU8(notices.join("\n\n")),
  },
  { level: 9 },
);
await writeFile(`dist/${pkg.name}.mcpb`, archive);
console.log(`Built dist/${pkg.name}.mcpb`);
