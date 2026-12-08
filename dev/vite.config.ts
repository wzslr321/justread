import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

/**
 * The playground: a small MCP Apps host for working on the card without Claude.
 * It loads dist/card.html, the same file a real host gets, so build the card first.
 */
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  publicDir: "../dist",
  server: { port: 5199, strictPort: true },
});
