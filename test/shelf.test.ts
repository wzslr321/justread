import assert from "node:assert/strict";
import test from "node:test";
import type { Reading } from "../src/contract.ts";
import { curationBrief } from "../src/curation.ts";
import { selectFeed } from "../src/library.ts";
import { createServer } from "../src/server.ts";
import { openShelf } from "../src/shelf.ts";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import profile from "../profile.example.json" with { type: "json" };
import readings from "../readings.json" with { type: "json" };

function shelf(saved: Record<string, unknown> = {}) {
  const kept = new Map(Object.entries(saved));
  const storage = { get: async (key: string) => kept.get(key), put: async (key: string, value: unknown) => void kept.set(key, value) };
  return { kept, ...openShelf(storage, { profile, readings }) };
}

const post: Reading = {
  id: "fresh-post",
  topics: ["agent-evals"],
  source: "Ada",
  description: "Świeża myśl.",
  url: "https://example.com/post",
};
const ids = async (own: ReturnType<typeof shelf>) => selectFeed(await own.library(), {}).readings.map((reading) => reading.id);

test("what an agent adds is dated and comes first", async () => {
  const own = shelf();
  const { added, skipped } = await own.add([post]);
  assert.deepEqual(skipped, []);
  assert.match(added[0]!.added!, /^\d{4}-\d\d-\d\dT/);
  assert.equal((await ids(own))[0], "fresh-post");
});

test("leaves out what is already there and what no focus would show", async () => {
  const own = shelf();
  await own.add([post]);
  const { added, skipped } = await own.add([
    { ...post, id: "same-page", url: "https://example.com/post/#comments" },
    { ...post, url: "https://example.com/other" },
    { ...post, id: "off-topic", url: "https://example.com/gardening", topics: ["gardening"] },
    { ...post, id: "second-post", url: "https://example.com/second" },
    { ...post, id: "starter-again", url: (readings[0] as Reading).url },
  ]);
  assert.deepEqual(added.map((reading) => reading.id), ["second-post"]);
  assert.deepEqual(skipped.map(({ id, reason }) => `${id}: ${reason}`), [
    "same-page: already in the catalogue",
    "fresh-post: already in the catalogue",
    "off-topic: no focus shows its topics",
    "starter-again: already in the catalogue",
  ]);
  assert.equal((own.kept.get("readings") as Reading[]).length, 2);
});

test("what the reader has seen does not come back, and cannot be added again", async () => {
  const own = shelf();
  await own.add([post]);
  await own.markSeen(["fresh-post", "metr-mergeable-patches"]);
  await own.markSeen(["fresh-post"]);
  assert.deepEqual(own.kept.get("seen"), ["fresh-post", "metr-mergeable-patches"]);
  assert.deepEqual((await ids(own)).slice(0, 2), ["what-counts-as-done", "infra-noise"]);
  assert.equal((await own.add([post])).skipped[0]?.reason, "already in the catalogue");
});

test("a saved profile replaces the starter one", async () => {
  const own = shelf({ profile: { focuses: [{ id: "judges", label: "Judges", topics: ["agent-evals"], context: "Private wish." }] } });
  const library = await own.library();
  assert.deepEqual(library.profile.focuses.map((focus) => focus.label), ["Judges"]);

  const brief = curationBrief(library);
  assert.match(brief, /- judges "Judges" \(topics: agent-evals\): Private wish\./);
  assert.ok(brief.includes((readings[0] as Reading).url), "lists what the catalogue holds");
});

test("a feed asks the model to keep it fed, and to refill it when the shorts run out", async () => {
  const own = shelf();
  const [near, far] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "justread-test", version: "0.0.0" });
  await Promise.all([createServer("", own.library, own).connect(far), client.connect(near)]);
  const shown = async () => JSON.stringify((await client.callTool({ name: "show_readings", arguments: {} })).content);

  assert.match(client.getInstructions() ?? "", /keep it fed as you work with them/);
  assert.match(await shown(), /has not chosen focuses yet[^]*set_focuses/, "a new reader gets focuses without asking");
  await own.setFocuses({ focuses: [{ id: "agent-evals", label: "Evals" }] });
  assert.match(await shown(), /Unread in this focus: \d+, of them \d+ shorts\./);
  assert.doesNotMatch(await shown(), /running low|not chosen/);

  const shorts = (await own.library()).readings.filter((reading) => !reading.minutes).map((reading) => reading.id);
  await own.markSeen(shorts);
  assert.match(await shown(), /of them 0 shorts\.[^]*running low[^]*curation_brief/);
  await client.close();
});
