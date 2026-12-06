import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { selectReading } from "../catalog.mjs";

test("custom context can promote an individual reading and never appears in the public demo", async t => {
  const folder = await mkdtemp(join(tmpdir(), "reader-context-"));
  const previous = process.env.READING_CONFIG;
  t.after(async () => {
    if (previous === undefined) delete process.env.READING_CONFIG;
    else process.env.READING_CONFIG = previous;
    await rm(folder, { recursive: true, force: true });
  });
  const profile = {
    focuses: [{ id: "field-notes", label: "Field notes", picks: ["infra-noise", "stripe-factory"], topics: [] }],
    read: ["infra-noise"]
  };
  await writeFile(join(folder, "note.md"), [
    "Unrelated private prose", "```reading-profile", JSON.stringify(profile), "```"
  ].join("\n"));
  const config = join(folder, "config.json");
  await writeFile(config, JSON.stringify({ context: { file: "note.md" } }));
  process.env.READING_CONFIG = config;
  const reading = await selectReading({ focus: "Field notes" });
  assert.equal(reading.article.id, "stripe-factory");
  assert.doesNotMatch(JSON.stringify(reading), /Unrelated private prose/);
  assert.equal((await selectReading({ exclude: ["stripe-factory"] })).exhausted, true);
  assert.equal((await selectReading({ length: "short" })).article, null);
  assert.equal((await selectReading({}, { publicDemo: true })).activeFocus, "agent-evals");
  await writeFile(config, JSON.stringify({ context: { command: [process.execPath, "-e", "process.stdout.write('invalid')"] } }));
  await assert.rejects(selectReading({}));
  assert.ok((await selectReading({}, { publicDemo: true })).article);
});
