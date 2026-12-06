import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { createReader } from "./selection.ts";
import starterCatalog from "./readings.json" with { type: "json" };
import starterProfile from "./profile.example.json" with { type: "json" };

const run = promisify(execFile);
const pathOrArg = z.string().min(1);
const provider = z.union([
  z.strictObject({ file: pathOrArg }),
  z.strictObject({ command: z.tuple([pathOrArg], pathOrArg) }),
]);
const config = z.strictObject({ catalogFile: pathOrArg.optional(), context: provider.optional() });
const profileFence = /^```reading-profile[^\S\r\n]*\r?\n([\s\S]*?)^```[^\S\r\n]*\r?$/m;

async function providerProfile(
  context: z.infer<typeof provider> | undefined,
  directory: string,
): Promise<unknown> {
  if (!context) return starterProfile;
  let content: string;
  if ("file" in context) {
    content = await readFile(resolve(directory, context.file), "utf8");
  } else {
    const [program, ...args] = context.command;
    const result = await run(program, args, {
      cwd: directory,
      timeout: 8000,
      maxBuffer: 256 * 1024,
      encoding: "utf8",
    });
    content = result.stdout;
  }
  return JSON.parse(profileFence.exec(content)?.[1] ?? content);
}

export async function loadReader(path = process.env.READING_CONFIG) {
  if (!path) return createReader(starterProfile, starterCatalog);
  if (!isAbsolute(path)) throw new Error("READING_CONFIG must be an absolute path.");
  const content = await readFile(path, "utf8");
  const block = profileFence.exec(content)?.[1];
  const input: unknown = JSON.parse(block ?? content);
  const object = typeof input === "object" && input !== null;
  if (block !== undefined || (object && "focuses" in input)) {
    if (object && ("context" in input || "catalogFile" in input)) {
      throw new Error("Provide either a reading profile or an adapter configuration.");
    }
    return createReader(input, starterCatalog);
  }
  const { catalogFile, context } = config.parse(input);
  const directory = dirname(path);
  const [profile, catalog] = await Promise.all([
    providerProfile(context, directory),
    catalogFile
      ? readFile(resolve(directory, catalogFile), "utf8").then((json): unknown => JSON.parse(json))
      : starterCatalog,
  ]);
  return createReader(profile, catalog);
}
