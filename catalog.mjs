import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { createReader } from "./selection.mjs";
import starterCatalog from "./readings.json" with { type: "json" };
import starterProfile from "./profile.example.json" with { type: "json" };

const run = promisify(execFile);
const pathOrArg = z.string().min(1);
const configSchema = z.strictObject({
  catalogFile: pathOrArg.optional(),
  context: z.union([
    z.strictObject({ file: pathOrArg }),
    z.strictObject({ command: z.array(pathOrArg).min(1) })
  ]).optional()
});
const profileFence = /^```reading-profile[^\S\r\n]*\r?\n([\s\S]*?)^```[^\S\r\n]*\r?$/m;

async function providerProfile(context, directory) {
  if (!context) return starterProfile;
  let content;
  if (context.file) {
    content = await readFile(resolve(directory, context.file), "utf8");
  } else {
    const [program, ...args] = context.command;
    const { stdout } = await run(program, args, { cwd: directory, timeout: 8000, maxBuffer: 256 * 1024 });
    content = stdout;
  }
  return JSON.parse(profileFence.exec(content)?.[1] ?? content);
}

export async function loadReader(path = process.env.READING_CONFIG) {
  if (!path) return createReader(starterProfile, starterCatalog);
  if (!isAbsolute(path)) throw new Error("READING_CONFIG must be an absolute path.");
  const content = await readFile(path, "utf8");
  const block = profileFence.exec(content)?.[1];
  const input = JSON.parse(block ?? content);
  if (block !== undefined || input?.focuses !== undefined) {
    if (input?.context !== undefined || input?.catalogFile !== undefined) {
      throw new Error("Provide either a reading profile or an adapter configuration.");
    }
    return createReader(input, starterCatalog);
  }
  const { catalogFile, context } = configSchema.parse(input);
  const directory = dirname(path);
  const [profile, catalog] = await Promise.all([
    providerProfile(context, directory),
    catalogFile ? readFile(resolve(directory, catalogFile), "utf8").then(JSON.parse) : starterCatalog
  ]);
  return createReader(profile, catalog);
}
