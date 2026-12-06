import { z } from "zod";
import {
  articleSchema,
  focusLabelSchema,
  identifier,
  type ReadingRequest,
  type Selection,
  type Shortlist,
} from "./contract.ts";
import { rankReadings } from "./ranking.ts";

const angle = z.string().trim().min(1).max(500);
const catalogEntry = articleSchema.extend({
  topics: z.array(identifier).min(1),
  angle: z.object({ pl: angle, en: angle.optional() }).optional(),
});
const focusSchema = focusLabelSchema.extend({
  topics: z.array(identifier).optional(),
  picks: z.array(identifier).default([]),
  context: z.string().max(2000).optional(),
});
export type CatalogEntry = z.infer<typeof catalogEntry>;
export type Focus = z.infer<typeof focusSchema>;

function uniqueIds(entries: { id: string }[]) {
  return new Set(entries.map((entry) => entry.id)).size === entries.length;
}
const catalogSchema = z.array(catalogEntry).refine(uniqueIds, "Duplicate reading ID.");
const profileSchema = z
  .object({
    defaultFocus: identifier.optional(),
    focuses: z.array(focusSchema).min(1).refine(uniqueIds, "Duplicate focus ID."),
    read: z.array(identifier).default([]),
  })
  .refine(
    (profile) => !profile.defaultFocus || profile.focuses.some((focus) => focus.id === profile.defaultFocus),
    "Missing default focus.",
  );

function publicArticle({ topics, angle, ...article }: CatalogEntry) {
  return angle ? { ...article, preview: angle.pl } : article;
}

function editorialAngle(entry: CatalogEntry) {
  return entry.angle?.pl ?? entry.description.slice(0, 500);
}

export function createReader(profileInput: unknown, catalogInput: unknown) {
  const profile = profileSchema.parse(profileInput);
  const catalog = catalogSchema.parse(catalogInput);
  const byId = new Map(catalog.map((entry) => [entry.id, entry]));
  const focuses = profile.focuses.map(({ id, label }) => ({ id, label }));

  function prepare({ focus, intent, length = "any", maxMinutes, exclude = [] }: ReadingRequest) {
    const requested = (focus ?? profile.defaultFocus ?? focuses[0]?.id ?? "").trim().toLowerCase();
    const active = profile.focuses.find(
      (item) => item.id === requested || item.label.toLowerCase() === requested,
    );
    if (!active) return { activeFocus: "", ranked: [] };
    const topics = new Set(active.topics ?? [active.id]);
    const picks = active.picks.map((id) => byId.get(id)).filter((entry) => entry !== undefined);
    const candidates = new Set([
      ...picks,
      ...catalog.filter((entry) => entry.topics.some((topic) => topics.has(topic))),
    ]);
    const skip = new Set([...profile.read, ...exclude]);
    // Word frequencies describe the full focus, even when only short readings are requested.
    const ranked = rankReadings([...candidates], active, intent).filter(
      ({ entry }) =>
        !skip.has(entry.id) &&
        entry.minutes <= (maxMinutes ?? Infinity) &&
        (length === "any" || (length === "short" ? entry.minutes <= 5 : entry.minutes > 5)),
    );
    return { activeFocus: active.id, ranked };
  }

  function recommend(request: ReadingRequest = {}): Selection {
    const { activeFocus, ranked } = prepare(request);
    const empty: Selection = {
      focuses,
      activeFocus,
      exhausted: true,
      article: null,
      alternatives: [],
      nextCursor: null,
      match: "none",
    };
    let ordered = ranked;
    if (request.readingId) {
      const pinned = ranked.find((row) => row.entry.id === request.readingId);
      if (!pinned) return empty;
      ordered = [pinned, ...ranked.filter((row) => row !== pinned)];
    }
    const start = request.after ? ordered.findIndex((row) => row.entry.id === request.after) + 1 : 0;
    if (request.after && start === 0) return empty;
    const [first, ...rest] = ordered.slice(start, start + 3);
    if (!first) return empty;
    const article = publicArticle(first.entry);
    const alternatives = rest.map((row) => publicArticle(row.entry));
    const last = alternatives.at(-1) ?? article;
    return {
      focuses,
      activeFocus,
      exhausted: false,
      article,
      alternatives,
      nextCursor: start + 3 < ordered.length ? last.id : null,
      rationale: editorialAngle(first.entry),
      match: first.entry.id === request.readingId ? "selected" : first.match,
    };
  }

  function shortlist(request: ReadingRequest = {}): Shortlist {
    const { activeFocus, ranked } = prepare(request);
    const matches = ranked.filter((row, i) => i === 0 || row.match !== "editorial");
    const publisher = (entry: CatalogEntry) => entry.source.split(" · ")[0];
    const sources = new Set(matches.map((row) => publisher(row.entry)));
    const otherVoices = ranked.filter(({ entry }) => {
      const source = publisher(entry);
      if (sources.has(source)) return false;
      sources.add(source);
      return true;
    });
    const candidates = [...new Set([...matches, ...otherVoices, ...ranked])].slice(0, 8).map(({ entry }) => {
      const { id, title, source, format, minutes } = entry;
      return { id, title, source, format, minutes, angle: editorialAngle(entry) };
    });
    return { focuses, activeFocus, exhausted: !ranked.length, candidates };
  }

  return { recommend, shortlist };
}

export type Reader = ReturnType<typeof createReader>;
