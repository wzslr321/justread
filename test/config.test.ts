import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { loadLibrary } from "../src/config.ts";
import { LibraryError, selectFeed } from "../src/library.ts";
import readings from "../readings.json" with { type: "json" };

async function folder(t: TestContext) {
  const path = await mkdtemp(join(tmpdir(), "justread-"));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

const profile = { focuses: [{ id: "field-notes", label: "Field notes", topics: ["software-factories"] }] };
const note = ["Private prose", "```reading-profile", JSON.stringify(profile), "```"].join("\n");

test("without a config, serves the starter library", async () => {
  // Claude Desktop hands over its placeholder when the optional setting is left blank.
  for (const blank of ["", "${user_config.reading_config}"]) {
    assert.equal(selectFeed(await loadLibrary(blank), {}).focus, "agent-evals");
  }
});

test("a profile can be JSON or a named block in a Markdown note", async (t) => {
  const path = join(await folder(t), "profile");
  for (const content of [JSON.stringify(profile), note]) {
    await writeFile(path, content);
    const feed = selectFeed(await loadLibrary(path), {});
    assert.deepEqual(feed.focuses, [{ id: "field-notes", label: "Field notes" }]);
    assert.equal(feed.readings[0]?.id, "stripe-factory");
    assert.doesNotMatch(JSON.stringify(feed), /Private prose/);
  }
  for (const invalid of ["{", '{"focuses":[]}', '{"focuses":[],"context":{"file":"other"}}', "Private prose"]) {
    await writeFile(path, invalid);
    // The reason is fit for the chat: it says what to fix and repeats nothing from the file.
    await assert.rejects(loadLibrary(path), (error) => error instanceof LibraryError && !error.message.includes("Private"));
  }
});

test("a config points at a catalogue and at a profile in a file or behind a command", async (t) => {
  const dir = await folder(t);
  const config = join(dir, "config.json");
  await writeFile(join(dir, "catalogue.json"), JSON.stringify([{ ...readings[0], title: "Local edition" }]));
  await writeFile(join(dir, "note.md"), note.replace("software-factories", "agent-evals"));

  for (const context of [
    { file: "note.md" },
    { command: [process.execPath, "-p", 'require("fs").readFileSync("note.md","utf8")'] },
  ]) {
    await writeFile(config, JSON.stringify({ catalogFile: "catalogue.json", context }));
    assert.equal(selectFeed(await loadLibrary(config), {}).readings[0]?.title, "Local edition");
  }

  await writeFile(join(dir, "note.md"), "no profile here");
  await assert.rejects(loadLibrary(config));
  await writeFile(config, JSON.stringify({ catalog: "a typo" }));
  await assert.rejects(loadLibrary(config));
  await assert.rejects(loadLibrary("./relative-file"), /absolute path/);
});
