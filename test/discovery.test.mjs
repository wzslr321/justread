import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { canonicalUrl, candidateId, discover, fetchFeed, parseFeed, readInbox } from "../scripts/discover.mjs";
import { review } from "../scripts/review-discovery.mjs";

const feedA = "https://first.example/feed";
const feedB = "https://second.example/atom";
const firstUrl = "https://papers.example/research?edition=2";
const otherUrl = "https://papers.example/reading";
const firstId = candidateId(firstUrl);
const otherId = candidateId(otherUrl);
const rss = `<rss version="2.0"><channel>
 <item><title>A new eval</title><link>${firstUrl}&amp;utm_source=rss#discussion</link><description><![CDATA[<em>Interesting result.</em>]]></description><pubDate>Sat, 5 Dec 2026 10:00:00 GMT</pubDate></item>
 <item><title>Catalog link</title><link>https://papers.example/known/?fbclid=abc</link></item>
 <item><title>Another reading</title><link>${otherUrl}</link></item></channel></rss>`;
const atom = `<feed xmlns="http://www.w3.org/2005/Atom" xml:base="https://papers.example/"><entry><title>Same result</title><link rel="self" href="id"/><link rel="alternate" href="research?utm_medium=test&amp;edition=2"/></entry></feed>`;
const sources = { feeds: [
  { name: "First", url: feedA, topics: ["agent-evals"] },
  { name: "Second", url: feedB, topics: ["research"] }
]};
const base = [{ id: "original", url: "https://papers.example/base", links:[{url:"https://papers.example/known"}] }];
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "reading-discovery-test-"));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const sourcesPath = join(dir, "feeds.json"), inboxPath = join(dir, "inbox.json"), catalogPath = join(dir, "base.json");
  await Promise.all([[sourcesPath,sources],[catalogPath,base]].map(([path,data]) => writeFile(path, JSON.stringify(data))));
  return { dir, sourcesPath, inboxPath, catalogPath, fetchImpl: async url => new Response(url === feedA ? rss : atom) };
}

test("canonical tracking and fragments collapse, editions and query values remain distinct", () => {
  assert.equal(canonicalUrl(firstUrl + "&utm_campaign=x#part"), firstUrl);
  assert.notEqual(candidateId(firstUrl), candidateId("https://papers.example/research?edition=3"));
  assert.equal(candidateId("https://papers.example/story/"), candidateId("https://papers.example/story"));
  assert.equal(canonicalUrl("javascript:alert(1)"), undefined);
  assert.equal(canonicalUrl("https://user:pw@example.com/x"), undefined);
});

test("parses RSS and Atom entry links and rejects malformed or unsafe XML", () => {
  assert.deepEqual(parseFeed(rss,feedA)[0], { id:firstId, url:firstUrl, title:"A new eval", excerpt:"Interesting result.", publishedAt:"2026-12-05T10:00:00.000Z" });
  assert.equal(parseFeed(atom,feedB)[0].url, firstUrl);
  for (const xml of ["<html></html>", "<rss>", "<!DOCTYPE rss><rss/>"]) assert.throws(() => parseFeed(xml, feedA));
});

test("bounds declared and actual bytes, rejects insecure redirects", async () => {
  await assert.rejects(() => fetchFeed(feedA, async () => new Response("<rss/>", { headers: { "content-length": 20000000 } })), /oversized/);
  await assert.rejects(() => fetchFeed(feedA, async () => new Response(new Uint8Array(8 * 1024 * 1024 + 1))), /8 MiB/);
  await assert.rejects(() => fetchFeed(feedA, async () => new Response(null, {status:302, headers:{location:"http://insecure.example/feed"}})), /redirect/);
});

test("multiple feeds and parallel runs merge once, preserve provenance and base linked URLs", async t => {
  const options = await fixture(t);
  const runs = await Promise.all([discover(options), discover(options)]);
  assert.equal(runs.reduce((n,r) => n+r.added, 0), 2);
  const inbox = await readInbox(options.inboxPath);
  const item = inbox.items.find(item => item.id === firstId);
  assert.equal(inbox.items.length,2);
  assert.deepEqual(item.sources.map(x=>x.url), [feedA,feedB]);
  assert.equal((await discover(options)).added, 0);
});

test("a broken feed preserves good candidates and reports the failure", async t => {
  const options = await fixture(t);
  options.fetchImpl = async url => url === feedB ? new Response("Unreachable",{status:503}) : new Response(rss);
  const result = await discover(options);
  assert.equal(result.errors[0].url, feedB);
  assert.equal(result.sources,1);
  assert.equal(result.pending,2);
});

test("review requires editorial details, skipped items stay skipped, only approved readings export", async t => {
  const options = await fixture(t);
  await discover(options);
  const operate = (action, extras={}) => review({...options, action, ...extras});
  const outputPath = join(options.dir,"combined.json"), draftPath = join(options.dir,"draft.json");
  const draft = await operate("draft", {id:firstId});
  assert.deepEqual(draft.topics, ["agent-evals", "research"]);
  await writeFile(draftPath, JSON.stringify(draft));
  await assert.rejects(() => operate("approve",{id:firstId,draftPath}));
  const edited = { ...draft, minutes: 4, description: "A measured result with a useful limitation." };
  await writeFile(draftPath, JSON.stringify({ ...edited, angle: { pl: "a".repeat(501) } }));
  await assert.rejects(() => operate("approve", { id: firstId, draftPath }));
  await writeFile(draftPath, JSON.stringify(edited));
  await Promise.all([operate("skip",{id:otherId}), operate("approve",{id:firstId,draftPath})]);
  assert.equal((await discover(options)).pending,0);
  assert.deepEqual(await operate("list"),[]);
  await assert.rejects(() => operate("skip",{id:firstId}),/already reviewed/);
  const exported = await operate("export",{outputPath});
  assert.equal(exported.approved,1);
  const combined = JSON.parse(await readFile(outputPath));
  assert.deepEqual(combined.map(x=>x.id), [firstId,"original"]);
  assert.equal(combined[0].url,firstUrl);
  assert.deepEqual(JSON.parse(await readFile(options.catalogPath)), base);
  await assert.rejects(() => operate("export",{outputPath:options.catalogPath}),/distinct/);
});

test("imports a categorized Feedly-style OPML export locally and preserves an existing destination", async t => {
  const { importSubscriptions } = await import("../scripts/import-opml.mjs");
  const { dir } = await fixture(t);
  const input = join(dir,"feedly.opml"), out = join(dir,"sources.json");
  const xml = `<?xml version="1.0"?><opml version="1.0"><head><title>Feedly subscriptions</title></head><body>
    <outline text="Research"><outline type="rss" title="Research Blog" text="Short" xmlUrl="https://a.example/feed"/></outline>
    <outline text="Engineering"><outline type="rss" text="Another" xmlUrl="https://a.example/feed?utm_source=opml"/></outline>
    </body></opml>`;
  await writeFile(input,xml);
  assert.equal((await importSubscriptions({input,out,topic:"agent-evals"})).feeds,1);
  const configuration = JSON.parse(await readFile(out,"utf8"));
  assert.deepEqual(configuration.feeds[0], {name:"Research Blog",url:"https://a.example/feed",topics:["agent-evals"], folders:["Research","Engineering"]});
  await assert.rejects(() => importSubscriptions({input,out,topic:"different"}),{code:"EEXIST"});
  assert.deepEqual(JSON.parse(await readFile(out,"utf8")),configuration);
});

test("imports an Inoreader-style nested export, skips unsafe links and ignores plain website bookmarks", async () => {
  const { parseSubscriptions } = await import("../scripts/import-opml.mjs");
  const xml = `<opml version="2.0"><body><outline title="Software"><outline text="Papers">
  <outline text="Benchmarks" type="rss" htmlUrl="https://site.example" xmlUrl="https://site.example/atom"/>
  <outline type="rss" xmlUrl="file:///tmp/x"/><outline text="Website" htmlUrl="https://site.example"/>
  <outline type="rss" xmlUrl="https://user:pw@example.com/feed"/></outline></outline>
  <outline type="rss" text="Top level" xmlUrl="https://other.example/rss"/></body></opml>`;
  const { feeds } = parseSubscriptions(xml,"software-factories");
  assert.deepEqual(feeds.map(feed=>feed.folders),[["Software / Papers"],[]]);
  assert.deepEqual(feeds.map(feed=>feed.url),["https://site.example/atom","https://other.example/rss"]);
});

test("a subscription collection with more than 100 feeds can be discovered after import", async t => {
  const { parseSubscriptions } = await import("../scripts/import-opml.mjs");
  const options = await fixture(t);
  const outlines = Array.from({ length: 101 }, (_, i) => `<outline xmlUrl="https://feeds.example/${i}"/>`);
  const subscriptions = parseSubscriptions(`<opml><body>${outlines.join("")}</body></opml>`, "research");
  await writeFile(options.sourcesPath, JSON.stringify(subscriptions));
  const result = await discover({ ...options, fetchImpl: async () => new Response(rss) });
  assert.equal(result.sources, 101);
  assert.equal(result.added, 2);
});
