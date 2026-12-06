import { mkdir, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

await mkdir("dist", { recursive: true });
const { outputFiles, metafile } = await build({
  entryPoints: ["view/mcp.jsx"],
  bundle: true,
  write: false,
  metafile: true,
  jsx: "automatic",
  jsxImportSource: "preact",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "inline",
});
const basecoat = "node_modules/basecoat-css/dist/basecoat.cdn.min.css";
const [template, components, layout] = await Promise.all(
  ["widget.html", basecoat, "view/reader.css"].map((path) => readFile(path, "utf8")),
);
const script = outputFiles[0].text.replaceAll(/<\/script/gi, "<\\/script");
const html = template
  .replace("<!-- STYLES -->", () => `<style>${components}\n${layout}</style>`)
  .replace("<!-- WIDGET_BUNDLE -->", () => `<script>${script}</script>`);
await writeFile("dist/widget.html", html);
await writeFile("dist/widget-inputs.json", JSON.stringify([...Object.keys(metafile.inputs), basecoat]));
