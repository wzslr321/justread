import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { loadReader } from "../catalog.ts";

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), "justread-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

const profile = {
  focuses: [
    { id: "field-notes", label: "Field notes", picks: ["infra-noise", "stripe-factory"], topics: [] },
  ],
  read: ["infra-noise"],
};
const note = ["Private prose", "```reading-profile", JSON.stringify(profile), "```"].join("\n");

test("a profile can be JSON or a named block in a Markdown file", async (t) => {
  const path = join(await fixture(t), "profile");
  for (const content of [JSON.stringify(profile), note]) {
    await writeFile(path, content);
    const reader = await loadReader(path);
    const reading = reader.recommend({ focus: "Field notes" });
    assert.equal(reading.article?.id, "stripe-factory");
    assert.doesNotMatch(JSON.stringify(reading), /Private prose/);
    assert.equal(reader.recommend({ exclude: ["stripe-factory"] }).exhausted, true);
    assert.equal(reader.recommend({ length: "short" }).article, null);
  }
  for (const invalid of ["{", '{"focuses":[]}', '{"focuses":[],"context":{"file":"other"}}', "plain note"]) {
    await writeFile(path, invalid);
    await assert.rejects(loadReader(path));
  }
});

test("desktop reloads file and command providers relative to their configuration", async (t) => {
  const dir = await fixture(t);
  const config = join(dir, "config.json");
  const original = (await loadReader("")).recommend({ readingId: "infra-noise" }).article;
  assert.ok(original);
  const reading = { ...original, title: "Local edition", topics: ["agent-evals"] };
  await writeFile(join(dir, "catalog.json"), JSON.stringify([reading]));
  const localProfile = { focuses: [{ id: "agent-evals", label: "Agent evals" }] };
  await writeFile(join(dir, "note"), ["```reading-profile", JSON.stringify(localProfile), "```"].join("\n"));
  for (const context of [
    { file: "note" },
    { command: [process.execPath, "-p", 'require("fs").readFileSync("note","utf8")'] },
  ]) {
    await writeFile(config, JSON.stringify({ catalogFile: "catalog.json", context }));
    assert.equal((await loadReader(config)).recommend().article?.title, "Local edition");
  }
  await writeFile(join(dir, "note"), "invalid");
  await assert.rejects(loadReader(config));
  await assert.rejects(loadReader("./relative-file"), /absolute path/);
});
