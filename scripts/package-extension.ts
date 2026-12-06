import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { zipSync, strToU8 } from "fflate";
import { build } from "vite";
import pkg from "../package.json" with { type: "json" };

// Claude Desktop runs the bundled Node server. Compile for Node with its dependencies included.
await build({
  configFile: false,
  ssr: { noExternal: true },
  build: {
    ssr: "server.ts",
    target: "node22",
    outDir: "dist/desktop",
    license: { fileName: "server-licenses.md" },
    rolldownOptions: { output: { entryFileNames: "server.mjs", codeSplitting: false } },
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
    entry_point: "server/server.mjs",
    mcp_config: {
      command: "node",
      args: ["${__dirname}/server/server.mjs"],
      env: { READING_CONFIG: "${user_config.reading_config}" },
    },
  },
  user_config: {
    reading_config: {
      type: "file",
      title: "Configuration file",
      required: false,
      description: "Optional personal reading profile. Leave blank for the starter collection.",
    },
  },
  tools: [
    { name: "recommend_reading", description: "Browse a list of recommended readings." },
    { name: "list_reading_candidates", description: "Compare readings for a specific question." },
  ],
};

const notices = await Promise.all(
  ["dist/desktop/server-licenses.md", "dist/widget-licenses.md"].map((path) => readFile(path, "utf8")),
);
const archive = zipSync(
  {
    "manifest.json": strToU8(JSON.stringify(manifest, null, 2)),
    "server/server.mjs": await readFile("dist/desktop/server.mjs"),
    "server/dist/widget.html": await readFile("dist/widget.html"),
    "THIRD-PARTY-NOTICES.txt": strToU8(notices.join("\n\n")),
  },
  { level: 9 },
);
const destination = `dist/${pkg.name}.mcpb`;
const temporary = `${destination}.${randomUUID()}.tmp`;
try {
  await writeFile(temporary, archive);
  await rename(temporary, destination);
} finally {
  await rm(temporary, { force: true });
}
console.log(`Built ${destination}`);
