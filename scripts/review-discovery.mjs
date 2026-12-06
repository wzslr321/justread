import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { readingSchema } from "../selection.mjs";
import { catalogUrls, defaultCatalog, defaultInbox, isCatalogUrl, withInbox, writeJson } from "./discover.mjs";

const draftSchema = readingSchema.omit({ id: true, url: true }).strict();

function candidateDraft(item) {
  return {
    title: item.title,
    source: item.sources[0].name,
    format: "Artykuł",
    topics: [...new Set(item.sources.flatMap(source => source.topics))],
    minutes: 0,
    description: ""
  };
}

export async function review({ action, id, inboxPath = defaultInbox, catalogPath = defaultCatalog, draftPath, outputPath }) {
  if (!["list", "draft", "approve", "skip", "export"].includes(action)) throw new Error("Choose list, draft, approve, skip, or export.");
  if (["draft", "approve", "skip"].includes(action) !== Boolean(id)) throw new Error("Specify a candidate ID for draft, approve or skip.");
  if (action === "approve" && !draftPath) throw new Error("Approval requires --draft FILE with a reading time and editorial description.");
  if (action === "export" && (!outputPath || [inboxPath, catalogPath].some(path => resolve(path) === resolve(outputPath)))) {
    throw new Error("Export requires --out FILE distinct from the inbox and base catalog.");
  }
  const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
  const known = catalogUrls(catalog);
  return withInbox(inboxPath, async (state, save) => {
    const pending = entry => entry.status === "pending" && !isCatalogUrl(known, entry.url);
    if (action === "list") return state.items.filter(pending).map(item => ({
      id: item.id, title: item.title, url: item.url, publishedAt: item.publishedAt, excerpt: item.excerpt,
      sources: item.sources
    }));
    if (action === "export") {
      const byId = new Set(catalog.map(entry => entry.id));
      const approved = [];
      const items = state.items.filter(item => item.status === "approved").sort((a,b) => b.reviewedAt.localeCompare(a.reviewedAt));
      for (const item of items) {
        if (isCatalogUrl(known, item.url)) continue;
        if (byId.has(item.id)) throw new Error(`The base catalog already uses ${item.id} for another URL.`);
        byId.add(item.id);
        approved.push(item.reading);
        for (const key of catalogUrls([item.reading])) known.add(key);
      }
      await writeJson(resolve(outputPath), [...approved, ...catalog]);
      return { approved: approved.length, total: approved.length + catalog.length, catalog: resolve(outputPath) };
    }
    const item = state.items.find(entry => entry.id === id);
    if (!item) throw new Error("Unknown candidate ID.");
    if (!pending(item)) throw new Error(`Candidate is already reviewed or catalogued: ${item.id}.`);
    if (action === "draft") return candidateDraft(item);
    if (action === "approve") {
      const draft = draftSchema.parse(JSON.parse(await readFile(draftPath, "utf8")));
      item.reading = { id: item.id, url: item.url, ...draft };
    }
    item.status = action === "skip" ? "skipped" : "approved";
    item.reviewedAt = new Date().toISOString();
    await save();
    return { id: item.id, status: item.status };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values, positionals } = parseArgs({
    options: { inbox: {type:"string"}, catalog: {type:"string"}, draft: {type:"string"}, out: {type:"string"} }, allowPositionals: true
  });
  try {
    if (positionals.length > 2) throw new Error("Too many arguments.");
    const result = await review({ action:positionals[0], id:positionals[1], inboxPath:values.inbox, catalogPath:values.catalog,
      draftPath:values.draft, outputPath:values.out });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
