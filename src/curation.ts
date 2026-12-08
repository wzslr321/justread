import type { Library } from "./library.ts";

const KNOWN_LIMIT = 400;

/** Everything an agent needs before it adds readings: who it curates for, the house rules and what is already there. */
export function curationBrief({ profile, readings }: Library) {
  const focuses = profile.focuses.map((focus) => {
    const topics = (focus.topics ?? [focus.id]).join(", ");
    return `- ${focus.id} "${focus.label}" (topics: ${topics})${focus.context ? `: ${focus.context}` : ""}`;
  });
  const shorts = readings.filter((reading) => !reading.minutes);
  const sample = shorts.find((reading) => !reading.links) ?? shorts[0];

  return [
    "You choose what this reader reads instead of scrolling X, Reddit and paper feeds. Add little, and only what is worth their time. Adding nothing is a fine result.",
    "",
    "Focuses",
    ...focuses,
    "",
    "What to look for",
    "Work published since the newest entries below: results, numbers, methods, failures and sharp disagreements that move the reader forward on a focus. Look at arXiv, Hacker News, engineering blogs, lab and benchmark write-ups and well-argued posts by practitioners. Skip announcements, marketing, reposts and anything the catalogue already covers.",
    "",
    "How to write an entry",
    "- Read the original first. Every fact and number comes from it. If you could not open it, leave it out.",
    "- Default to a short: a note of 40 to 90 words that is the whole reading. Say what was found or claimed, the number or detail that matters, and what it changes for the focus. A blank line starts a new paragraph. Leave `minutes` out. A `title` is optional: one line that makes the reader stop.",
    "- Make it an article only when the original deserves the reader's time. Set `minutes`, a `title`, a `format` and a one-sentence `angle`. The `description` says what they will take from it.",
    "- Write in your own words, without hype and without describing the text (\"this article discusses\"). Use the language the reader uses with you; if you cannot tell, the language of the sample below.",
    "- `source` is who wrote or published it. `url` is the original, not a page about it.",
    "- `id` is a few lowercase words joined by hyphens. `topics` are those of the focus it serves.",
    ...(sample ? ["", "Sample entry", JSON.stringify(sample, null, 2)] : []),
    "",
    "Already in the catalogue, newest first",
    ...readings.slice(0, KNOWN_LIMIT).map((reading) => reading.url),
    "",
    "Add your picks with add_readings.",
  ].join("\n");
}
