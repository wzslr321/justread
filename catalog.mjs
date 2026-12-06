import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { createReader } from "./selection.mjs";

const execute = promisify(execFile);
const bundledProfile = new URL("./profile.example.json", import.meta.url);
const bundledCatalog = new URL("./readings.json", import.meta.url);
const configSchema = z.object({
  catalogFile: z.string().min(1).optional(),
  context: z.union([
    z.object({ file: z.string().min(1) }).strict(),
    z.object({ command: z.array(z.string().min(1)).min(1) }).strict()
  ]).optional()
}).strict();

async function loadJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

function profileBlock(text) {
  // Markdown providers expose only their explicitly selected machine-readable block.
  return /^\x60{3}reading-profile[^\S\r\n]*\r?\n([\s\S]*?)^\x60{3}[^\S\r\n]*\r?$/m.exec(text)?.[1];
}

function parseProfile(text) {
  return JSON.parse(profileBlock(text) ?? text);
}

async function readProfile(context, base) {
  if (!context) return loadJson(bundledProfile);
  if (context.file) return parseProfile(await readFile(resolve(base, context.file), "utf8"));
  const [program, ...args] = context.command;
  const { stdout } = await execute(program, args, {
    cwd: base, timeout: 8000, maxBuffer: 256 * 1024, encoding: "utf8", shell: false
  });
  return parseProfile(stdout);
}

async function loadInputs(publicDemo) {
  const path = publicDemo ? undefined : process.env.READING_CONFIG;
  if (path && !isAbsolute(path)) throw new Error("READING_CONFIG must be an absolute path.");
  const contents = path ? await readFile(path, "utf8") : "{}";
  const block = profileBlock(contents);
  const input = JSON.parse(block ?? contents);
  const direct = block !== undefined || (input !== null && typeof input === "object" && "focuses" in input);
  if (direct && input !== null && typeof input === "object" && ("context" in input || "catalogFile" in input)) {
    throw new Error("Provide either a reading profile or an adapter configuration.");
  }
  const config = direct ? {} : configSchema.parse(input);
  const base = path ? dirname(path) : process.cwd();
  const [profile, catalog] = await Promise.all([
    direct ? input : readProfile(config.context, base),
    loadJson(config.catalogFile ? resolve(base, config.catalogFile) : bundledCatalog)
  ]);
  return createReader(profile, catalog);
}

export async function listReadingCandidates(request = {}, { publicDemo = false } = {}) {
  const reader = await loadInputs(publicDemo);
  return reader.shortlist(request);
}

export async function selectReading(request = {}, { publicDemo = false } = {}) {
  const reader = await loadInputs(publicDemo);
  return reader.recommend(request);
}
