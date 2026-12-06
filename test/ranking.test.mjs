import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { selectReading } from "../catalog.mjs";
import { createReader } from "../selection.mjs";

const catalog = JSON.parse(await readFile(new URL("../readings.json", import.meta.url), "utf8"));
const publicProfile = JSON.parse(await readFile(new URL("../profile.example.json", import.meta.url), "utf8"));
const reader = createReader(publicProfile, catalog);

test("the same focus supports distinct, concrete reading requests in Polish and English", () => {
  const examples = [
    ["What happens to scores if the second team can use more RAM and CPU?", "infra-noise"],
    ["Szukam krótkiego przykładu z SQL, w którym agent zgaduje nazwy kolumn.", "simon-sql-schema"],
    ["How can I check whether our new wiki helps anyone navigate the repository?", "wikibench-documentation"],
    ["Jak ponownie ocenić zapisane odpowiedzi po zmianie kryteriów?", "smevals-regrade"],
    ["Does the model memorize a patch if training data includes this benchmark?", "openai-benchmark-audit"]
  ];
  for (const [intent, expected] of examples) {
    const reading = reader.recommend({ intent });
    assert.equal(reading.article?.id, expected, intent);
    assert.equal(reading.match, "intent");
    assert.equal(reader.shortlist({ intent }).candidates[0].id, expected);
  }
});

test("a two-minute budget, read history and a named choice are hard constraints", () => {
  const shortlist = reader.shortlist({ maxMinutes: 2, exclude: ["infra-noise"] });
  assert.ok(shortlist.candidates.length >= 2 && shortlist.candidates.length <= 8);
  assert.ok(shortlist.candidates.every(x => x.minutes <= 2 && x.id !== "infra-noise" && x.angle.length > 10));
  assert.equal(new Set(shortlist.candidates.map(item => item.id)).size, shortlist.candidates.length);
  const selection = reader.recommend({ readingId: shortlist.candidates[1].id, maxMinutes: 2 });
  assert.equal(selection.article.id, shortlist.candidates[1].id);
  assert.equal(selection.match, "selected");
  assert.equal(reader.recommend({ readingId: "hal-cost", maxMinutes: 2 }).article, null);
  assert.equal(reader.recommend({ readingId: selection.article.id, exclude: [selection.article.id] }).article, null);
});

test("weak evidence preserves defaults, private context helps within a focus, specific requests take precedence", () => {
  const focus = { id: "agent-evals", label: "Agent evals", context: "Calibrating a judge with human labels. private-marker" };
  const custom = createReader({ focuses: [focus] }, catalog);
  const picked = createReader({ focuses: [{ ...focus, picks: ["hal-cost", "infra-noise"] }] }, catalog);
  assert.equal(custom.recommend().article.id, "hamel-judge-disagreement");
  assert.equal(custom.recommend().match, "profile");
  assert.equal(picked.recommend().article.id, "hal-cost");
  assert.equal(picked.recommend({ intent: "human labels for a judge" }).article.id, "hamel-judge-disagreement");
  assert.equal(reader.recommend({ intent: "gardening and walnut cake" }).match, "editorial");
  assert.equal(reader.recommend({ intent: "gardening and walnut cake" }).article.id, reader.recommend().article.id);
  assert.doesNotMatch(JSON.stringify(custom.shortlist()) + JSON.stringify(custom.recommend()), /private-marker/);
});

test("expressing disinterest in a subject does not promote that subject", () => {
  const query = { intent: "Pomiń SQL, interesuje mnie koszt eksperymentu", maxMinutes: 2 };
  assert.ok(!reader.shortlist(query).candidates.some(entry => entry.id === "simon-sql-schema"));
  const wanted = reader.recommend({ intent: "regrade outputs without rerunning the models" });
  assert.equal(wanted.article.id, "smevals-regrade");
  const saved = createReader({ focuses: [{ id: "agent-evals", label: "Agent evals", context: "Avoid SQL." }] }, catalog);
  assert.ok(!saved.shortlist({ maxMinutes: 2 }).candidates.some(entry => entry.id === "simon-sql-schema"));
  assert.equal(saved.recommend({ intent: "Datasette SQL columns" }).article.id, "simon-sql-schema");
});

test("operator-supplied catalogues work without translations, predeclared topics or an editorial angle", () => {
  const base = { topics: ["coffee"], source: "Coffee journal", minutes: 3, format: "Column", url: "https://example.org/coffee" };
  const reader = createReader({ focuses: [{ id: "coffee", label: "Coffee" }] }, [
    { ...base, id: "grind", title: "Buying a grinder", description: "Burr size changes grind uniformity." },
    { ...base, id: "water", title: "Water chemistry", description: "How carbonate hardness buffers acidity." }
  ]);
  const result = reader.recommend({ intent: "carbonate buffer" });
  assert.equal(result.article.id, "water");
  assert.equal(result.rationale, result.article.description);
});

test("an installation can select a standalone JSON profile or a fenced Markdown profile", async t => {
  const dir = await mkdtemp(join(tmpdir(), "direct-reading-profile-"));
  const previous = process.env.READING_CONFIG;
  t.after(async () => {
    if (previous === undefined) delete process.env.READING_CONFIG;
    else process.env.READING_CONFIG = previous;
    await rm(dir, { recursive: true, force: true });
  });
  const path = join(dir, "context");
  process.env.READING_CONFIG = path;
  const profile = JSON.stringify({ focuses: [{ id: "picks", label: "My picks", picks: ["infra-noise"] }] });
  const fence = "`".repeat(3);
  for (const text of [profile, ["private prose", fence + "reading-profile", profile, fence].join("\n")]) {
    await writeFile(path, text);
    const result = await selectReading();
    assert.equal(result.article.id, "infra-noise");
    assert.doesNotMatch(JSON.stringify(result), /private prose/);
  }
  for (const invalid of ["{", '{"focuses":[]}', '{"focuses":[],"context":{"file":"other"}}', "plain note"]) {
    await writeFile(path, invalid);
    await assert.rejects(selectReading());
    assert.equal((await selectReading({}, { publicDemo: true })).activeFocus, "agent-evals");
  }
});
