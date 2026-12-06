import { resolve } from "node:path";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  root: "view",
  plugins: [viteSingleFile()],
  build: {
    outDir: "../dist",
    emptyOutDir: false,
    license: { fileName: "widget-licenses.md" },
    rolldownOptions: {
      input: resolve("view/widget.html"),
      // This entry runs entirely inside the host’s browser frame.
      checks: { moduleLevelDirective: false },
    },
  },
});
