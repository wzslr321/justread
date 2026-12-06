import { readFile } from "node:fs/promises";
import { listReadingCandidates, selectReading } from "../catalog.mjs";

const cases = JSON.parse(await readFile(new URL("./fixtures/reading-intents.json", import.meta.url), "utf8"));
let baselineHits = 0;
let intentHits = 0;
let shortlistHits = 0;
for (const item of cases) {
  const options = { publicDemo: true };
  const baseline = await selectReading({ focus: item.focus }, options);
  const request = { focus: item.focus, intent: item.intent };
  const reading = await selectReading(request, options);
  const shortlist = await listReadingCandidates(request, options);
  const rank = shortlist.candidates.findIndex(candidate => item.relevant.includes(candidate.id)) + 1;
  shortlistHits += Number(rank >= 1 && rank <= 3);
  const baseId = baseline.article?.id;
  const found = reading.article?.id;
  baselineHits += Number(item.relevant.includes(baseId));
  intentHits += Number(item.relevant.includes(found));
  console.log(`${item.relevant.includes(found) ? "HIT" : "MISS"}  ${item.intent}\n      ${found ?? "(empty)"}`);
  if (!item.relevant.includes(found)) {
    console.log(`Expected ${item.relevant.join(" or ")}. Shortlist position: ${rank || "absent"}.`);
  }
}
console.log(`First-card matches in ${cases.length} fixed editorial checks: focus only ${baselineHits}, focus and intent ${intentHits}.`);
console.log(`An accepted card was in the first three shortlist positions for ${shortlistHits}/${cases.length} requests.`);
