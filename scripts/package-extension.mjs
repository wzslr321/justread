import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const project = fileURLToPath(new URL("../", import.meta.url));
const readJson = async path => JSON.parse(await readFile(path, "utf8"));
const metadata = await readJson(join(project, "package.json"));
const distribution = join(project, "dist");
await mkdir(distribution, { recursive: true });
const staging = await mkdtemp(join(distribution, ".mcpb-build-"));
const content = join(staging, "extension");
const archive = join(staging, "extension.zip");
const destination = join(distribution, `${metadata.name}.mcpb`);

async function writeDependencyNotices(inputs) {
  const dependencies = new Set();
  for (const input of inputs) {
    const parts = input.split("/");
    const index = parts.lastIndexOf("node_modules");
    if (index < 0) continue;
    const count = parts[index + 1].startsWith("@") ? 3 : 2;
    dependencies.add(parts.slice(0, index + count).join("/"));
  }
  const notices = [];
  for (const directory of [...dependencies].sort()) {
    const folder = resolve(project, directory);
    const pkg = await readJson(join(folder, "package.json"));
    notices.push(`${pkg.name}@${pkg.version} (${pkg.license || "see package notices"})`);
    const files = (await readdir(folder)).filter(name => /^(licen[cs]e|copying|notice)([.-]|$)/i.test(name));
    for (const name of files.sort()) {
      notices.push(await readFile(join(folder, name), "utf8"));
    }
  }
  await writeFile(join(content, "THIRD-PARTY-NOTICES.txt"), notices.join("\n\n"));
}

try {
  const serverDirectory = join(content, "server");
  await mkdir(join(serverDirectory, "dist"), { recursive: true });
  await mkdir(join(serverDirectory, "hosting"), { recursive: true });
  const bundled = await build({
    absWorkingDir: project,
    entryPoints: ["server.mjs"],
    outfile: join(serverDirectory, "server.mjs"),
    platform: "node",
    format: "esm",
    target: "node22",
    bundle: true,
    metafile: true,
    legalComments: "inline",
    banner: { js: 'import { createRequire as createBundledRequire } from "node:module"; const require = createBundledRequire(import.meta.url);' }
  });
  // Only release assets explicitly named here can enter the extension.
  for (const asset of ["readings.json", "profile.example.json", "dist/widget.html", "dist/try.html", "hosting/connect.html"]) {
    await copyFile(join(project, asset), join(serverDirectory, asset));
  }
  const widgetDependencies = await build({
    absWorkingDir: project, entryPoints: ["widget.js"], platform: "browser",
    bundle: true, write: false, metafile: true
  });
  await writeDependencyNotices([
    ...Object.keys(bundled.metafile.inputs), ...Object.keys(widgetDependencies.metafile.inputs)
  ]);
  const manifest = {
    manifest_version: "0.3",
    name: metadata.name,
    display_name: "JustRead",
    version: metadata.version,
    description: metadata.description,
    author: { name: "JustRead contributors" },
    compatibility: { runtimes: { node: metadata.engines.node } },
    server: {
      type: "node",
      entry_point: "server/server.mjs",
      mcp_config: {
        command: "node",
        args: ["${__dirname}/server/server.mjs", "--stdio"],
        env: { READING_CONFIG: "${user_config.reading_config}" }
      }
    },
    user_config: {
      reading_config: {
        type: "file", required: false, title: "Configuration file",
        description: "Optional reading profile or provider configuration. Leave blank to use the included reading collection."
      }
    },
    tools: [
      { name: "recommend_reading", description: "Select a reading and open its interactive card." },
      { name: "list_reading_candidates", description: "Compare possible readings before selecting a card." }
    ]
  };
  if ((await readdir(project)).includes("LICENSE")) {
    await copyFile(join(project, "LICENSE"), join(content, "LICENSE"));
    if (metadata.license) manifest.license = metadata.license;
  }
  await writeFile(join(content, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  // bsdtar on Windows selects ZIP from the temporary filename.
  if (process.platform === "win32") {
    execFileSync("tar.exe", ["-a", "-cf", archive, ...await readdir(content)], { cwd: content });
  } else {
    execFileSync("zip", ["-q", "-X", "-9", "-r", archive, "."], { cwd: content });
  }
  await rename(archive, destination);
  console.log(`Built ${relative(project, destination)}`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
