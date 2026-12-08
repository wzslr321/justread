import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const widget = fileURLToPath(new URL("./widget", import.meta.url));

/** Builds the card into dist/card.html: one self-contained file, the form MCP Apps hosts expect. */
export default defineConfig({
  root: widget,
  plugins: [tailwindcss(), viteSingleFile()],
  resolve: { alias: { "@": widget } },
  build: {
    outDir: "../dist",
    emptyOutDir: false,
    license: { fileName: "card-licenses.md" },
    rolldownOptions: {
      input: `${widget}/card.html`,
      // Radix marks its modules "use client"; that only matters to server-rendering frameworks.
      checks: { moduleLevelDirective: false },
    },
  },
});
