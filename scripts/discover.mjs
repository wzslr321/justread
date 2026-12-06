import { existsSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import lockfile from "proper-lockfile";
import { z } from "zod";

const dataDir = process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
const inbox = join(dataDir, "justread", "discovery.json");
const previousInbox = join(dataDir, "reading-pilot", "discovery.json");
export const defaultInbox = !existsSync(inbox) && existsSync(previousInbox) ? previousInbox : inbox;
export const defaultCatalog = fileURLToPath(new URL("../readings.json", import.meta.url));
const defaultSources = fileURLToPath(new URL("../sources.example.json", import.meta.url));
const maxFeedBytes = 8 * 1024 * 1024;
const parser = new XMLParser({ ignoreAttributes: false, trimValues: true, parseTagValue: false, maxNestedTags: 100 });

function httpsUrl(value, base) {
  try {
    const url = new URL(value, base);
    if (url.protocol === "https:" && !url.username && !url.password) return url;
  } catch { /* Invalid feed links are omitted. */ }
}

export function canonicalUrl(value, base) {
  const url = httpsUrl(value, base);
  if (!url) return undefined;
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.+|fbclid|gclid|msclkid|mc_cid|mc_eid|igshid|ref_src)$/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url.href;
}

function identity(url) {
  const parsed = new URL(url);
  return parsed.origin + parsed.pathname.replace(/\/$/, "") + parsed.search;
}

export function candidateId(url) {
  return "feed-" + createHash("sha256").update(identity(url)).digest("hex").slice(0, 24);
}

const sourceSchema = z.object({
  name: z.string().trim().min(1), url: z.string().refine(value => Boolean(httpsUrl(value)), "Use an HTTPS feed URL."),
  topics: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]*$/)).min(1),
  folders: z.array(z.string()).optional(),
  titleIncludes: z.array(z.string().trim().min(1)).default([]),
  limit: z.number().int().min(1).max(100).default(20)
});
const configuration = z.object({ feeds: z.array(sourceSchema).min(1) });
const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const getText = value => typeof value === "string" ? value : String(value?.["#text"] ?? "");
function plain(value, maxLength) {
  return getText(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

export function parseSafeXml(xml) {
  if (Buffer.byteLength(xml) > maxFeedBytes || /<!\s*(DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error("Unsupported or oversized XML feed.");
  if (XMLValidator.validate(xml) !== true) throw new Error("Malformed XML feed.");
  return parser.parse(xml);
}

export function parseFeed(xml, feedUrl) {
  const root = parseSafeXml(xml);
  const channel = root.rss?.channel ?? root["rdf:RDF"];
  const atom = root.feed;
  if (!channel && !atom) throw new Error("Expected an RSS or Atom feed.");
  const entries = list(atom ? atom.entry : channel.item);
  const parsed = [];
  for (const item of entries.slice(0, 2000)) {
    if (!item || typeof item !== "object") continue;
    const link = atom
      ? list(item.link).find(link => link?.["@_href"] && (!link["@_rel"] || link["@_rel"] === "alternate") && (!link["@_type"] || /html/i.test(link["@_type"])))?.["@_href"]
      : getText(item.link) || (item.guid?.["@_isPermaLink"] !== "false" ? getText(item.guid) : "");
    const base = httpsUrl(item["@_xml:base"] || "", httpsUrl(atom?.["@_xml:base"] || "", feedUrl));
    const url = link && canonicalUrl(link, base);
    const title = plain(item.title, 500);
    if (!url || !title) continue;
    const date = getText(item.published ?? item.updated ?? item.pubDate ?? item["dc:date"]);
    parsed.push({ id: candidateId(url), url, title,
      excerpt: plain(item.summary ?? item.description ?? item.content ?? item["content:encoded"], 350),
      publishedAt: Number.isFinite(Date.parse(date)) ? new Date(date).toISOString() : null });
  }
  return parsed;
}

export async function fetchFeed(url, fetchImpl = fetch) {
  const signal = AbortSignal.timeout(15000);
  const headers = { Accept: "application/atom+xml, application/rss+xml, application/xml, text/xml;q=0.9", "User-Agent": "JustRead (RSS and Atom reader)" };
  let target = url;
  for (let hop = 0; hop <= 4; hop++) {
    const res = await fetchImpl(target, { headers, signal, redirect: "manual" });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get("location");
      await res.body?.cancel();
      const next = location && httpsUrl(location, target);
      if (!next || hop === 4) throw new Error("Invalid feed redirect.");
      target = next.href;
      continue;
    }
    if (!res.ok || !res.body || Number(res.headers.get("content-length")) > maxFeedBytes) {
      await res.body?.cancel();
      throw new Error(`Unavailable or oversized feed (HTTP ${res.status}).`);
    }
    const reader = res.body.getReader();
    const chunks = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxFeedBytes) { await reader.cancel(); throw new Error("Feed exceeds 8 MiB."); }
      chunks.push(value);
    }
    return parseFeed(Buffer.concat(chunks).toString("utf8"), target);
  }
}

export async function writeJson(path, data, { overwrite = true } = {}) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    if (overwrite) await rename(temp, path);
    else await link(temp, path);
  } finally { await rm(temp, { force: true }); }
}

export async function readInbox(path) {
  try {
    const data = JSON.parse(await readFile(path, "utf8"));
    if (data.version !== 1 || !Array.isArray(data.items)) throw new Error("Unsupported discovery inbox.");
    return data;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { version: 1, items: [] };
  }
}

export async function withInbox(path, operation) {
  path = resolve(path);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const release = await lockfile.lock(path, { realpath: false, retries: { retries: 12, factor: 1.4, minTimeout: 75, maxTimeout: 500 } });
  try {
    const state = await readInbox(path);
    return await operation(state, () => writeJson(path, state));
  } finally { await release(); }
}

export function catalogUrls(catalog) {
  return new Set(catalog.flatMap(item => [item.url, ...(item.links ?? []).map(link => link.url)])
    .map(url => canonicalUrl(url)).filter(Boolean).map(identity));
}

export function isCatalogUrl(catalogSet, url) { return catalogSet.has(identity(url)); }

export async function discover({ sourcesPath = defaultSources, inboxPath = defaultInbox, catalogPath = defaultCatalog, fetchImpl = fetch } = {}) {
  const [settings, catalog] = await Promise.all([sourcesPath, catalogPath].map(async path => JSON.parse(await readFile(path, "utf8"))));
  const sources = configuration.parse(settings).feeds;
  const known = catalogUrls(catalog);
  const responses = new Map();
  const errors = [];
  for (const url of new Set(sources.map(source => source.url))) {
    try { responses.set(url, await fetchFeed(url, fetchImpl)); }
    catch (error) { errors.push({ url, error: error.message }); }
  }
  const now = new Date().toISOString();
  return withInbox(inboxPath, async (state, save) => {
    const existing = new Map(state.items.map(item => [item.id, item]));
    let added = 0;
    // Keep review order and past decisions even when a feed drops old items.
    for (const source of sources) {
      const selected = new Set();
      const prefixes = source.titleIncludes.map(term => term.toLowerCase());
      for (const entry of responses.get(source.url) ?? []) {
        if (selected.size >= source.limit) break;
        const words = entry.title.toLowerCase().split(/[^\p{L}\p{N}-]+/u).filter(Boolean);
        if (prefixes.length && !words.some((_, index) => prefixes.some(term => words.slice(index).join(" ").startsWith(term)))) continue;
        if (isCatalogUrl(known, entry.url) || selected.has(entry.id)) continue;
        selected.add(entry.id);
        let item = existing.get(entry.id);
        if (!item) {
          item = { ...entry, status: "pending", discoveredAt: now, sources: [] };
          existing.set(item.id, item);
          state.items.push(item);
          added++;
        }
        let provenance = item.sources.find(origin => origin.url === source.url);
        if (!provenance) {
          provenance = { name: source.name, url: source.url, topics: [] };
          item.sources.push(provenance);
        }
        provenance.topics = [...new Set([...provenance.topics, ...source.topics])];
        if (source.folders?.length) provenance.folders = [...new Set([...(provenance.folders ?? []), ...source.folders])];
      }
    }
    const pending = state.items.filter(item => item.status === "pending" && !isCatalogUrl(known, item.url));
    await save();
    return { sources: responses.size, errors, added, pending: pending.length, inbox: resolve(inboxPath) };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({ options: { sources: { type: "string" }, inbox: { type: "string" }, catalog: { type: "string" } } });
  try {
    const report = await discover({ sourcesPath: values.sources, inboxPath: values.inbox, catalogPath: values.catalog });
    console.log(JSON.stringify(report, null, 2));
    if (report.errors.length) process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
