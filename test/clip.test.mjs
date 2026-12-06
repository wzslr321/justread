import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { clip } from "../scripts/clip.mjs";
import { discover, readInbox } from "../scripts/discover.mjs";
import { review } from "../scripts/review-discovery.mjs";

const permalink = "https://www.reddit.com/r/justread_fixture/comments/abc123/weekly-evals/";
const tweet = "https://x.com/justread_fixture/status/909090";
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "reading-clip-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const options = { dir, inboxPath: join(dir, "inbox.json"), catalogPath: join(dir, "readings.json") };
  await writeFile(options.catalogPath, "[]");
  return options;
}

test("a local clip enters the normal editorial queue, survives duplicate imports and exports after review", async t => {
  const options = await fixture(t);
  const title = "A field report about agent evals";
  const add = extras => clip({ ...options, url: permalink, topic: "agent-evals", title, ...extras });
  const result = await add({ url: permalink + "?utm_source=reader#comments" });
  assert.equal(result.added, true);
  assert.equal(result.status, "pending");
  assert.deepEqual(await add({ title:"Alternate title" }), { ...result, added:false });
  await add({ topic:"software-factories" });
  const { items } = await readInbox(options.inboxPath);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, title);
  assert.equal(items[0].sources[0].name,"Reddit");
  assert.deepEqual(items[0].sources[0].topics,["agent-evals","software-factories"]);
  const draft = await review({ ...options, action:"draft", id:result.id });
  const draftPath = join(options.dir, "draft.json");
  await writeFile(draftPath, JSON.stringify({ ...draft, minutes:2, format:"Post", description:"An editorially reviewed fixture." }));
  await review({ ...options, action:"approve", id:result.id, draftPath });
  assert.deepEqual(await add({}), { id:result.id, added:false, status:"approved" });
  const outputPath = join(options.dir, "combined.json");
  await review({ ...options, action:"export", outputPath });
  const catalog = JSON.parse(await readFile(outputPath));
  assert.equal(catalog[0].url,permalink);
  assert.equal(catalog[0].source,"Reddit");
  assert.equal((await add({catalogPath:outputPath})).status,"catalogued");
});

test("feed and clip merge by the same ID in either order; skipped decisions remain final", async t => {
  const options = await fixture(t);
  const sourcesPath = join(options.dir,"sources.json");
  await writeFile(sourcesPath, JSON.stringify({feeds:[{name:"Example",url:"https://site.example/feed.xml",topics:["research"]}]}));
  const xml = `<rss><channel><item><title>Social post</title><link>${tweet}?utm_source=feed</link></item><item><title>Field report</title><link>${permalink}</link></item></channel></rss>`;
  const add = url => clip({ ...options, url, title:"Local note", topic:"agent-evals" });
  const first = await add(tweet);
  await discover({...options,sourcesPath,fetchImpl:async () => new Response(xml)});
  const second = await add(permalink);
  assert.equal(second.added,false);
  const {items} = await readInbox(options.inboxPath);
  assert.equal(items.length,2);
  assert.deepEqual(items.map(item=>item.sources.length),[2,2]);
  assert.equal(items[0].sources[0].name,"X");
  await review({...options,action:"skip",id:first.id});
  assert.equal((await add(tweet)).status,"skipped");
  const pending = await review({...options,action:"list"});
  assert.deepEqual(pending.map(item=>item.id),[second.id]);
});

test("clips ignore catalog source links, reject private addresses, and never fetch the pasted URL", async t => {
  const options = await fixture(t);
  const calls = t.mock.method(globalThis, "fetch", () => { throw new Error("Clips must not use the network."); });
  await writeFile(options.catalogPath,JSON.stringify([{id:"synthesis",url:"https://example.net/synthesis",links:[{label:"Source",url:permalink}]}]));
  const add = url => clip({...options,url,title:"Post",topic:"evals"});
  assert.equal((await add(permalink+"?fbclid=1")).status,"catalogued");
  assert.equal((await add(tweet)).status,"pending");
  assert.equal((await add("https://1.1.1.1/reader-fixture")).status,"pending");
  for (const url of ["https://localhost/a", "https://127.1/a", "https://[::1]/a", "https://[::ffff:127.0.0.1]/a", "https://10.12.0.1/a", "https://home.arpa/a", "https://user:pass@example.org/a", "http://example.org/a"]) {
    await assert.rejects(() => add(url), /public HTTPS/);
  }
  assert.equal(calls.mock.callCount(),0);
});
