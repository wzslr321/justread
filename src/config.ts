import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { openLibrary, type Library } from "./library.ts";
import starterProfile from "../profile.example.json" with { type: "json" };
import starterReadings from "../readings.json" with { type: "json" };

const run = promisify(execFile);
const path = z.string().min(1);

/** Where the profile and the catalogue live, for readers who keep them outside this repository. */
const Config = z.strictObject({
  catalogFile: path.optional(),
  context: z
    .union([z.strictObject({ file: path }), z.strictObject({ command: z.tuple([path], path) })])
    .optional(),
});

/** A profile is JSON, on its own or inside a ```reading-profile block of a Markdown note. */
const fence = /^```reading-profile[^\S\r\n]*\r?\n([\s\S]*?)^```[^\S\r\n]*\r?$/m;
const parse = (text: string): unknown => JSON.parse(fence.exec(text)?.[1] ?? text);

/**
 * Reads the library afresh, so edits to a profile show up on the next request.
 * READING_CONFIG points at a profile, or at a config that says where the profile and catalogue are.
 */
export async function loadLibrary(configPath = process.env.READING_CONFIG): Promise<Library> {
  if (!configPath) return openLibrary(starterProfile, starterReadings);
  if (!isAbsolute(configPath)) throw new Error("READING_CONFIG must be an absolute path.");

  const input = parse(await readFile(configPath, "utf8"));
  if (typeof input === "object" && input !== null && "focuses" in input) {
    return openLibrary(input, starterReadings);
  }

  const { catalogFile, context } = Config.parse(input);
  const folder = dirname(configPath);
  const profile = !context
    ? starterProfile
    : "file" in context
      ? parse(await readFile(resolve(folder, context.file), "utf8"))
      : parse(await output(context.command, folder));
  const readings = catalogFile ? parse(await readFile(resolve(folder, catalogFile), "utf8")) : starterReadings;
  return openLibrary(profile, readings);
}

/** Runs a command the reader configured, such as `ssh notes-host cat profile.md`, and returns what it prints. */
async function output([program, ...args]: [string, ...string[]], cwd: string) {
  const { stdout } = await run(program, args, { cwd, timeout: 8000, maxBuffer: 256 * 1024, encoding: "utf8" });
  return stdout;
}
