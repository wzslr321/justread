import { readFile } from "node:fs/promises";
import { BlockList, isIP } from "node:net";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { canonicalUrl, candidateId, catalogUrls, defaultCatalog, defaultInbox, isCatalogUrl, withInbox } from "./discover.mjs";

const privateAddresses = new BlockList();
for (const [prefix, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 3],
  ["::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]
]) privateAddresses.addSubnet(prefix, bits, prefix.includes(":") ? "ipv6" : "ipv4");

function isLocalHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  const family = isIP(host);
  if (family) return privateAddresses.check(host, family === 6 ? "ipv6" : "ipv4");
  return !host.includes(".") || /(^|\.)(localhost|local|internal|home\.arpa)$/.test(host);
}

function sourceName(hostname) {
  const host = hostname.replace(/^www\./, "");
  if (host === "x.com" || host === "twitter.com") return "X";
  if (host === "reddit.com" || host === "old.reddit.com" || host === "redd.it") return "Reddit";
  return host;
}

export async function clip({ url: input, title, topic, inboxPath = defaultInbox, catalogPath = defaultCatalog }) {
  const url = canonicalUrl(input);
  if (!url || isLocalHost(new URL(url).hostname)) throw new Error("Provide a public HTTPS permalink without credentials.");
  title = title?.trim();
  if (!title || title.length > 500) throw new Error("Provide --title with 1 to 500 characters.");
  if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(topic ?? "")) throw new Error("Provide a topic ID, for example agent-evals.");
  const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
  const id = candidateId(url);
  if (isCatalogUrl(catalogUrls(catalog), url)) return { id, added: false, status: "catalogued" };

  return withInbox(inboxPath, async (state, save) => {
    let item = state.items.find(entry => entry.id === id);
    const added = !item;
    if (!item) {
      item = { id, url, title, excerpt: "", publishedAt: null, status: "pending", discoveredAt: new Date().toISOString(), sources: [] };
      state.items.push(item);
    }
    if (item.status === "pending") {
      let manual = item.sources.find(origin => origin.kind === "manual");
      if (!manual) {
        manual = { kind: "manual", name: sourceName(new URL(url).hostname), url, topics: [] };
        item.sources.push(manual);
      }
      if (!manual.topics.includes(topic)) {
        manual.topics.push(topic);
        await save();
      }
    }
    return { id: item.id, added, status: item.status };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { values, positionals } = parseArgs({
      options: { title: { type: "string" }, topic: { type: "string" }, inbox: { type: "string" }, catalog: { type: "string" } },
      allowPositionals: true
    });
    if (positionals.length !== 1) throw new Error("Use clip.mjs PUBLIC_HTTPS_URL --title TITLE --topic TOPIC.");
    const result = await clip({ url: positionals[0], title: values.title, topic: values.topic, inboxPath: values.inbox, catalogPath: values.catalog });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
