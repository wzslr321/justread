import { z } from "zod";
import { Focus, id, Reading, type Feed, type FeedQuery } from "./contract.ts";

const distinct = (items: { id: string }[]) => new Set(items.map((item) => item.id)).size === items.length;

const ProfileFocus = Focus.extend({
  /** Readings with any of these topics belong to the focus. Defaults to the focus's own id. */
  topics: z.array(id).optional(),
  /** Readings to show first, whatever their topics. */
  picks: z.array(id).default([]),
  /** What the reader wants from this focus, in their own words. The model reads it when it chooses. */
  context: z.string().max(2000).optional(),
});

export const Profile = z
  .strictObject({
    defaultFocus: id.optional(),
    focuses: z.tuple([ProfileFocus], ProfileFocus).refine(distinct, "Two focuses share an id."),
    read: z.array(id).default([]),
  })
  .refine(
    ({ defaultFocus, focuses }) => !defaultFocus || focuses.some((focus) => focus.id === defaultFocus),
    "defaultFocus names a focus that does not exist.",
  );

const Catalogue = z.array(Reading).refine(distinct, "Two readings share an id.");

export type Library = { profile: z.infer<typeof Profile>; readings: Reading[] };

export function openLibrary(profile: unknown, readings: unknown): Library {
  return { profile: Profile.parse(profile), readings: Catalogue.parse(readings) };
}

const PAGE_SIZE = 3;

/** Every reading that fits the query, in the order the reader should see it. */
export function candidates({ profile, readings }: Library, query: FeedQuery) {
  const wanted = query.focus?.toLowerCase();
  const focus =
    profile.focuses.find((focus) => focus.id === wanted || focus.label.toLowerCase() === wanted) ??
    profile.focuses.find((focus) => focus.id === profile.defaultFocus) ??
    profile.focuses[0];

  const topics = focus.topics ?? [focus.id];
  const hidden = new Set([...profile.read, ...(query.exclude ?? [])]);
  const first = [...(query.ids ?? []), ...focus.picks];
  const rank = (reading: Reading) => (first.includes(reading.id) ? first.indexOf(reading.id) : first.length);

  const pool = readings
    .filter((reading) => focus.picks.includes(reading.id) || reading.topics.some((topic) => topics.includes(topic)))
    .filter((reading) => !hidden.has(reading.id) && reading.minutes <= (query.maxMinutes ?? Infinity))
    .sort((a, b) => rank(a) - rank(b));

  return { focus, pool };
}

export function selectFeed(library: Library, query: FeedQuery): Feed {
  const { focus, pool } = candidates(library, query);
  return {
    focuses: library.profile.focuses.map(({ id, label }) => ({ id, label })),
    focus: focus.id,
    maxMinutes: query.maxMinutes ?? null,
    readings: pool.slice(0, PAGE_SIZE),
    more: pool.length > PAGE_SIZE,
  };
}
