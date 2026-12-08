import assert from "node:assert/strict";
import test from "node:test";
import { secondsToRead } from "../src/contract.ts";
import { openLibrary, selectFeed } from "../src/library.ts";
import profile from "../profile.example.json" with { type: "json" };
import readings from "../readings.json" with { type: "json" };

const starter = openLibrary(profile, readings);
const ids = (query: Parameters<typeof selectFeed>[1], library = starter) =>
  selectFeed(library, query).readings.map((reading) => reading.id);

test("opens on the default focus with the first three readings", () => {
  const feed = selectFeed(starter, {});
  assert.equal(feed.focus, "agent-evals");
  assert.deepEqual(ids({}), ["metr-mergeable-patches", "what-counts-as-done", "infra-noise"]);
  assert.equal(feed.more, true);
});

test("finds a focus by id or label and falls back to the default", () => {
  assert.equal(selectFeed(starter, { focus: "software factories" }).focus, "software-factories");
  assert.equal(selectFeed(starter, { focus: "gardening" }).focus, "agent-evals");
});

test("keeps to the time limit and reports it back", () => {
  const feed = selectFeed(starter, { maxMinutes: 15 });
  assert.equal(feed.maxMinutes, 15);
  assert.ok(feed.readings.length > 0 && feed.readings.every((reading) => secondsToRead(reading) <= 15 * 60));
});

test("a reading without minutes is a short, timed by its own words", () => {
  const [article] = starter.readings;
  assert.equal(secondsToRead(article!), 16 * 60);
  const { minutes, title, ...short } = article!;
  assert.equal(secondsToRead({ ...short, description: "słowo ".repeat(45) }), 15);

  const shorts = selectFeed(starter, { maxMinutes: 1 }).readings;
  assert.deepEqual(shorts.map((reading) => reading.id), ["what-counts-as-done", "infra-noise", "metr-time-horizon"]);
  assert.ok(shorts.every((reading) => reading.minutes === undefined));
});

test("puts the model's picks first, in the order given", () => {
  assert.deepEqual(ids({ ids: ["hal-cost", "infra-noise"] }).slice(0, 2), ["hal-cost", "infra-noise"]);
});

test("pages through a focus without repeats until nothing is left", () => {
  const seen: string[] = [];
  for (let feed = selectFeed(starter, {}); ; feed = selectFeed(starter, { exclude: seen })) {
    seen.push(...feed.readings.map((reading) => reading.id));
    if (!feed.more) break;
  }
  assert.equal(seen.length, 15);
  assert.equal(new Set(seen).size, 15);
});

test("a focus can name its topics, pick readings from anywhere and hide what was read", () => {
  const personal = openLibrary(
    {
      focuses: [{ id: "field-notes", label: "Field notes", topics: [], picks: ["infra-noise", "stripe-factory"] }],
      read: ["infra-noise"],
    },
    readings,
  );
  assert.deepEqual(ids({}, personal), ["stripe-factory"]);
  assert.deepEqual(ids({ ids: ["infra-noise"] }, personal), ["stripe-factory"]);
});

test("refuses a profile or catalogue that contradicts itself", () => {
  const focus = { id: "evals", label: "Evals" };
  assert.throws(() => openLibrary({ focuses: [] }, readings));
  assert.throws(() => openLibrary({ focuses: [focus, focus] }, readings));
  assert.throws(() => openLibrary({ focuses: [focus], defaultFocus: "missing" }, readings));
  assert.throws(() => openLibrary({ focuses: [focus], focus: "a typo" }, readings));
  assert.throws(() => openLibrary(profile, [readings[0], readings[0]]));
  assert.throws(() => openLibrary(profile, [{ ...readings[0], title: undefined }]), /minutes needs a title/);
});
