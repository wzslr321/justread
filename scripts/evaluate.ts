import { createReader } from "../selection.ts";
import profile from "../profile.example.json" with { type: "json" };
import catalog from "../readings.json" with { type: "json" };
import cases from "./fixtures/reading-intents.json" with { type: "json" };

const reader = createReader(profile, catalog);
let baselineHits = 0;
let intentHits = 0;
let firstPageHits = 0;
let shortlistHits = 0;
for (const item of cases) {
  const baseline = reader.recommend({ focus: item.focus });
  const request = { focus: item.focus, intent: item.intent };
  const reading = reader.recommend(request);
  const firstPage = [reading.article, ...reading.alternatives];
  firstPageHits += Number(firstPage.some((article) => article && item.relevant.includes(article.id)));
  const shortlist = reader.shortlist(request);
  const rank = shortlist.candidates.findIndex((candidate) => item.relevant.includes(candidate.id)) + 1;
  shortlistHits += Number(rank >= 1 && rank <= 3);
  const baseId = baseline.article?.id;
  const found = reading.article?.id;
  baselineHits += Number(baseId !== undefined && item.relevant.includes(baseId));
  const hit = found !== undefined && item.relevant.includes(found);
  intentHits += Number(hit);
  console.log(`${hit ? "HIT" : "MISS"}  ${item.intent}\n      ${found ?? "(empty)"}`);
  if (!hit) {
    console.log(`Expected ${item.relevant.join(" or ")}. Shortlist position: ${rank || "absent"}.`);
  }
}
console.log(`An accepted reading appeared on the first page for ${firstPageHits}/${cases.length} requests.`);
console.log(
  `First-card matches in ${cases.length} fixed editorial checks: focus only ${baselineHits}, focus and intent ${intentHits}.`,
);
console.log(
  `An accepted card was in the first three shortlist positions for ${shortlistHits}/${cases.length} requests.`,
);
