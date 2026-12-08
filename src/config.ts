import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { LibraryError, openLibrary, type Library } from "./library.ts";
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

/**
 * Reads the library afresh, so edits to a profile show up on the next request.
 * READING_CONFIG points at a profile, or at a config that says where the profile and catalogue are.
 */
export async function loadLibrary(configPath = process.env.READING_CONFIG): Promise<Library> {
  // Claude Desktop passes its "${user_config...}" placeholder untouched when the setting is left blank.
  if (!configPath || configPath.startsWith("${")) return openLibrary(starterProfile, starterReadings);
  if (!isAbsolute(configPath)) throw new LibraryError("READING_CONFIG must be an absolute path.");

  const input = parse("config", await read("config", configPath));
  if (typeof input === "object" && input !== null && "focuses" in input) {
    return openLibrary(input, starterReadings);
  }

  const config = Config.safeParse(input);
  if (!config.success) throw new LibraryError(`The config is not valid.\n${z.prettifyError(config.error)}`);
  const { catalogFile, context } = config.data;
  const folder = dirname(configPath);
  const profile = !context
    ? starterProfile
    : parse("profile", "file" in context ? await read("profile", resolve(folder, context.file)) : await output(context.command, folder));
  const readings = catalogFile ? parse("catalogue", await read("catalogue", resolve(folder, catalogFile))) : starterReadings;
  return openLibrary(profile, readings);
}

// These messages reach the chat, so they name the file's role and never quote its path or contents.

async function read(role: string, file: string) {
  try {
    return await readFile(file, "utf8");
  } catch (cause) {
    throw new LibraryError(`The ${role} file could not be read.`, { cause });
  }
}

/** A profile is JSON, on its own or inside a ```reading-profile block of a Markdown note. */
const fence = /^```reading-profile[^\S\r\n]*\r?\n([\s\S]*?)^```[^\S\r\n]*\r?$/m;

function parse(role: string, text: string): unknown {
  try {
    return JSON.parse(fence.exec(text)?.[1] ?? text);
  } catch {
    throw new LibraryError(`The ${role} is neither JSON nor a note with a reading-profile block.`);
  }
}

/** Runs a command the reader configured, such as `ssh notes-host cat profile.md`, and returns what it prints. */
async function output([program, ...args]: [string, ...string[]], cwd: string) {
  try {
    const { stdout } = await run(program, args, { cwd, timeout: 8000, maxBuffer: 256 * 1024, encoding: "utf8" });
    return stdout;
  } catch (cause) {
    throw new LibraryError("The profile command failed or took longer than eight seconds.", { cause });
  }
}
