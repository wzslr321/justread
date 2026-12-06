import { z } from "zod";
import { rankReadings } from "./ranking.mjs";

const id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/).max(100);
const httpsUrl = z.url().refine(value => {
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password;
});
const text = z.string().trim().min(1);
const source = z.object({ label: text, url: httpsUrl });
export const readingSchema = z.object({
  id, topics: z.array(id).min(1), title: text, source: text,
  format: text, minutes: z.number().int().positive(), description: text,
  url: httpsUrl, links: z.array(source).optional(),
  angle: z.object({ pl: text.max(500), en: text.max(500).optional() }).optional()
});
const catalogSchema = z.array(readingSchema).refine(entries => new Set(entries.map(entry => entry.id)).size === entries.length, "Duplicate reading ID.");

const focusSchema = z.object({
  id, label: z.string().trim().min(1).max(100),
  topics: z.array(id).optional(),
  picks: z.array(id).default([]), context: z.string().max(2000).optional()
});
const profileSchema = z.object({
  defaultFocus: id.optional(), focuses: z.array(focusSchema).min(1),
  read: z.array(id).default([])
}).refine(profile => new Set(profile.focuses.map(focus => focus.id)).size === profile.focuses.length, "Duplicate focus ID.")
  .refine(profile => !profile.defaultFocus || profile.focuses.some(focus => focus.id === profile.defaultFocus), "Missing default focus.");

function prepareReadings(profile, catalog, { focus, length = "any", maxMinutes, exclude = [], intent }) {
  const requested = (focus ?? profile.defaultFocus ?? profile.focuses[0].id).trim().toLowerCase();
  const focuses = profile.focuses.map(({ id, label }) => ({ id, label }));
  const active = profile.focuses.find(item => item.id === requested || item.label.toLowerCase() === requested);
  if (!active) {
    return { focuses, activeFocus: "", ranked: [] };
  }
  const skip = new Set([...profile.read, ...exclude]);
  const topics = new Set(active.topics ?? [active.id]);
  const byId = new Map(catalog.map(entry => [entry.id, entry]));
  // An editor or context provider can promote individual readings across sources and topics.
  const picks = active.picks.map(pick => byId.get(pick)).filter(Boolean);
  const candidates = [...new Set([...picks, ...catalog.filter(entry => entry.topics.some(topic => topics.has(topic)))])];
  // Calculate evidence against the whole focus first. Exclusions and time limits
  // should never turn a previously weak coincidence into a strong match.
  const ranked = rankReadings(candidates, active, intent).filter(({ entry }) => !skip.has(entry.id) &&
    (maxMinutes === undefined || entry.minutes <= maxMinutes) &&
    (length === "any" || (length === "short" ? entry.minutes <= 5 : entry.minutes > 5)));
  return { focuses, activeFocus: active.id, ranked };
}

function editorialAngle(entry) {
  return entry.angle?.pl ?? entry.description.slice(0, 500);
}

function listReadingCandidates(profile, catalog, request) {
  const { focuses, activeFocus, ranked } = prepareReadings(profile, catalog, request);
  // Keep the strongest matches. Fill remaining places with different voices
  // so a host can still compare approaches when literal wording gives no clue.
  const shortlist = ranked.filter((row, index) => !index || row.match !== "editorial").slice(0, 8);
  const sources = new Set(shortlist.map(row => row.entry.source.split(" · ")[0]));
  for (const row of ranked) {
    if (shortlist.length === 8) break;
    const source = row.entry.source.split(" · ")[0];
    if (!sources.has(source)) {
      shortlist.push(row);
      sources.add(source);
    }
  }
  for (const row of ranked) {
    if (shortlist.length === 8) break;
    if (!shortlist.includes(row)) shortlist.push(row);
  }
  const candidates = shortlist.map(({ entry }) => ({
    id: entry.id, title: entry.title, source: entry.source, format: entry.format, minutes: entry.minutes,
    angle: editorialAngle(entry)
  }));
  return { focuses, activeFocus, candidates, exhausted: !ranked.length };
}

function selectReading(profile, catalog, request) {
  const { focuses, activeFocus, ranked } = prepareReadings(profile, catalog, request);
  const next = request.readingId === undefined ? ranked[0] : ranked.find(({ entry }) => entry.id === request.readingId);
  if (!next) return { focuses, activeFocus, article: null, exhausted: true, match: "none" };
  const { topics, angle, ...article } = next.entry;
  return { focuses, activeFocus, article, exhausted: false,
    rationale: editorialAngle(next.entry), match: request.readingId ? "selected" : next.match };
}

export function createReader(profileJson, catalogJson) {
  const profile = profileSchema.parse(profileJson);
  const catalog = catalogSchema.parse(catalogJson);
  return {
    recommend: (request = {}) => selectReading(profile, catalog, request),
    shortlist: (request = {}) => listReadingCandidates(profile, catalog, request)
  };
}
