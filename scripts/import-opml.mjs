import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { canonicalUrl, parseSafeXml, writeJson } from "./discover.mjs";

export function parseSubscriptions(xml, topic) {
  if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(topic ?? "")) throw new Error("Specify a topic ID, for example agent-evals.");
  const root = parseSafeXml(xml);
  const body = root.opml?.body;
  if (!body || typeof body !== "object") throw new Error("Expected OPML with subscription outlines.");
  const feeds = new Map();
  function visit(outlines, folders) {
    for (const outline of [outlines ?? []].flat()) {
      if (!outline || typeof outline !== "object") continue;
      const title = String(outline["@_title"] || outline["@_text"] || "").trim();
      const rawUrl = outline["@_xmlUrl"] ?? outline["@_xmlurl"];
      if (typeof rawUrl === "string") {
        const url = canonicalUrl(rawUrl);
        if (!url) continue;
        const key = url.replace(/\/$/, "");
        const entry = feeds.get(key) ?? { name: title || new URL(url).hostname, url, topics: [topic], folders: [] };
        if (folders.length) {
          const label = folders.join(" / ");
          if (!entry.folders.includes(label)) entry.folders.push(label);
        }
        feeds.set(key, entry);
      } else if (outline.outline) {
        visit(outline.outline, title ? [...folders, title] : folders);
      }
    }
  }
  visit(body.outline, []);
  if (!feeds.size) throw new Error("No HTTPS subscriptions found in the OPML file.");
  return { feeds: [...feeds.values()] };
}

export async function importSubscriptions({ input, out, topic }) {
  if (!input || !out) throw new Error("Use --input FILE --out NEW_FILE --topic TOPIC.");
  if ((await stat(input)).size > 8 * 1024 * 1024) throw new Error("OPML exceeds 8 MiB.");
  const config = parseSubscriptions(await readFile(input, "utf8"), topic);
  await writeJson(resolve(out), config, { overwrite:false });
  return { feeds: config.feeds.length, sources: resolve(out) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { values } = parseArgs({ options: { input: {type:"string"}, out: {type:"string"}, topic: {type:"string"} } });
    console.log(JSON.stringify(await importSubscriptions(values), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
