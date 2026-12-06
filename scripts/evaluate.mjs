import { createReader } from "../selection.mjs";
import profile from "../profile.example.json" with { type: "json" };
import catalog from "../readings.json" with { type: "json" };
import cases from "./fixtures/reading-intents.json" with { type: "json" };

const reader = createReader(profile, catalog);
let baselineHits = 0;
let intentHits = 0;
let shortlistHits = 0;
for (const item of cases) {
  const baseline = reader.recommend({ focus: item.focus });
  const request = { focus: item.focus, intent: item.intent };
  const reading = reader.recommend(request);
  const shortlist = reader.shortlist(request);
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
