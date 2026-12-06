import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const project = new URL("./", import.meta.url);
await mkdir(new URL("dist/", project), { recursive: true });
async function buildPage(source, entry, marker, destination) {
  const template = await readFile(new URL(source, project), "utf8");
  if (template.split(marker).length !== 2) throw new Error(`${source} must contain one ${marker} marker.`);
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL(entry, project))],
    bundle: true, write: false, format: "iife", platform: "browser",
    target: "es2022", minify: true, legalComments: "inline"
  });
  const script = outputFiles[0].text.replaceAll(/<\/script/gi, "<\\/script");
  await writeFile(new URL(destination, project), template.replace(marker, () => `<script>${script}</script>`));
}
await Promise.all([
  buildPage("widget.html", "widget.js", "<!-- WIDGET_BUNDLE -->", "dist/widget.html"),
  buildPage("hosting/try.html", "hosting/try-host.mjs", "<!-- READER_HOST -->", "dist/try.html")
]);
