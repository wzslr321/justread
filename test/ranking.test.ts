import assert from "node:assert/strict";
import { test } from "node:test";
import { createReader } from "../selection.ts";
import catalog from "../readings.json" with { type: "json" };
import profile from "../profile.example.json" with { type: "json" };

const reader = createReader(profile, catalog);

test("the same focus supports distinct, concrete reading requests in Polish and English", () => {
  const examples: [string, string][] = [
    ["What happens to scores if the second team can use more RAM and CPU?", "infra-noise"],
    ["Szukam krótkiego przykładu z SQL, w którym agent zgaduje nazwy kolumn.", "simon-sql-schema"],
    ["How can I check whether our new wiki helps anyone navigate the repository?", "wikibench-documentation"],
    ["Jak ponownie ocenić zapisane odpowiedzi po zmianie kryteriów?", "smevals-regrade"],
    ["Does the model memorize a patch if training data includes this benchmark?", "openai-benchmark-audit"],
  ];
  for (const [intent, expected] of examples) {
    const reading = reader.recommend({ intent });
    assert.equal(reading.article?.id, expected, intent);
    assert.equal(reading.article?.preview, catalog.find((entry) => entry.id === expected)?.angle?.pl);
    assert.equal(reading.match, "intent");
    assert.equal(reader.shortlist({ intent }).candidates[0]?.id, expected);
  }
});

test("a two-minute budget, read history and a named choice are hard constraints", () => {
  const shortlist = reader.shortlist({ maxMinutes: 2, exclude: ["infra-noise"] });
  assert.ok(shortlist.candidates.length >= 2 && shortlist.candidates.length <= 8);
  assert.ok(
    shortlist.candidates.every((x) => x.minutes <= 2 && x.id !== "infra-noise" && x.angle.length > 10),
  );
  assert.equal(new Set(shortlist.candidates.map((item) => item.id)).size, shortlist.candidates.length);
  const candidate = shortlist.candidates[1];
  assert.ok(candidate);
  const selection = reader.recommend({ readingId: candidate.id, maxMinutes: 2 });
  assert.ok(selection.article);
  assert.equal(selection.article.id, candidate.id);
  assert.equal(selection.match, "selected");
  assert.equal(reader.recommend({ readingId: "hal-cost", maxMinutes: 2 }).article, null);
  assert.equal(
    reader.recommend({ readingId: selection.article.id, exclude: [selection.article.id] }).article,
    null,
  );
});

test("weak evidence preserves defaults, private context helps within a focus, specific requests take precedence", () => {
  const focus = {
    id: "agent-evals",
    label: "Agent evals",
    context: "Calibrating a judge with human labels. private-marker",
  };
  const custom = createReader({ focuses: [focus] }, catalog);
  const picked = createReader({ focuses: [{ ...focus, picks: ["hal-cost", "infra-noise"] }] }, catalog);
  assert.equal(custom.recommend().article?.id, "hamel-judge-disagreement");
  assert.equal(custom.recommend().match, "profile");
  assert.equal(picked.recommend().article?.id, "hal-cost");
  assert.equal(
    picked.recommend({ intent: "human labels for a judge" }).article?.id,
    "hamel-judge-disagreement",
  );
  assert.equal(reader.recommend({ intent: "gardening and walnut cake" }).match, "editorial");
  assert.equal(
    reader.recommend({ intent: "gardening and walnut cake" }).article?.id,
    reader.recommend().article?.id,
  );
  assert.doesNotMatch(
    JSON.stringify(custom.shortlist()) + JSON.stringify(custom.recommend()),
    /private-marker/,
  );
});

test("expressing disinterest in a subject does not promote that subject", () => {
  const query = { intent: "Pomiń SQL, interesuje mnie koszt eksperymentu", maxMinutes: 2 };
  assert.ok(!reader.shortlist(query).candidates.some((entry) => entry.id === "simon-sql-schema"));
  const wanted = reader.recommend({ intent: "regrade outputs without rerunning the models" });
  assert.equal(wanted.article?.id, "smevals-regrade");
  const saved = createReader(
    { focuses: [{ id: "agent-evals", label: "Agent evals", context: "Avoid SQL." }] },
    catalog,
  );
  assert.ok(!saved.shortlist({ maxMinutes: 2 }).candidates.some((entry) => entry.id === "simon-sql-schema"));
  assert.equal(saved.recommend({ intent: "Datasette SQL columns" }).article?.id, "simon-sql-schema");
});

test("operator-supplied catalogues work without translations, predeclared topics or an editorial angle", () => {
  const base = {
    topics: ["coffee"],
    source: "Coffee journal",
    minutes: 3,
    format: "Column",
    url: "https://example.org/coffee",
  };
  const reader = createReader({ focuses: [{ id: "coffee", label: "Coffee" }] }, [
    { ...base, id: "grind", title: "Buying a grinder", description: "Burr size changes grind uniformity." },
    {
      ...base,
      id: "water",
      title: "Water chemistry",
      description: "How carbonate hardness buffers acidity.",
    },
  ]);
  const result = reader.recommend({ intent: "carbonate buffer" });
  assert.ok(result.article);
  assert.equal(result.article.id, "water");
  assert.equal(result.rationale, result.article.description);
});

test("pages follow the focus order with an optional pinned first reading and keep the original filters", () => {
  const entries = Array.from({ length: 10 }, (_, i) => ({
    id: `page-${i}`,
    topics: ["testing"],
    title: `Reading ${i}`,
    source: "Notes",
    format: "Post",
    minutes: i === 9 ? 10 : 2,
    description: "Details.",
    url: `https://example.org/${i}`,
  }));
  const edition = createReader({ focuses: [{ id: "testing", label: "Testing" }], read: ["page-6"] }, entries);
  const base = { maxMinutes: 2, exclude: ["page-2"] };
  for (const readingId of [undefined, "page-7"]) {
    const request = { ...base, readingId };
    const eligible = ["page-0", "page-1", "page-3", "page-4", "page-5", "page-7", "page-8"];
    const order = readingId ? [readingId, ...eligible.filter((id) => id !== readingId)] : eligible;
    let after: string | undefined;
    for (let i = 0; i < order.length; i += 3) {
      const page = edition.recommend({ ...request, after });
      assert.ok(page.article);
      const articles = [page.article, ...page.alternatives];
      assert.deepEqual(
        articles.map((item) => item.id),
        order.slice(i, i + 3),
      );
      assert.ok(articles.every((item) => item.description && item.url && !("topics" in item)));
      assert.equal(page.nextCursor, i + 3 < order.length ? order[i + 2] : null);
      assert.equal(page.match, readingId && i === 0 ? "selected" : "editorial");
      after = page.nextCursor ?? undefined;
    }
    for (const missing of [
      { after: "missing" },
      { after: "page-6" },
      { after: "page-8" },
      { readingId: "missing" },
    ]) {
      const page = edition.recommend({ ...request, ...missing });
      assert.equal(page.article, null);
      assert.deepEqual(page.alternatives, []);
      assert.equal(page.nextCursor, null);
      assert.equal(page.exhausted, true);
    }
  }
});
