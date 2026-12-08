import { z } from "zod";
import { Focus, id, Reading, secondsToRead, type Feed, type FeedQuery } from "./contract.ts";

const distinct = (items: { id: string }[]) => new Set(items.map((item) => item.id)).size === items.length;

export const ProfileFocus = Focus.extend({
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

export type Library = {
  profile: z.infer<typeof Profile>;
  readings: Reading[];
  /** True while a reader with a feed of their own still has the starter focuses. */
  unchosen?: boolean;
};

/** A problem with the reader's own files, worded so that it is safe to show in the chat. */
export class LibraryError extends Error {}

export function openLibrary(profile: unknown, readings: unknown): Library {
  return { profile: check("profile", Profile, profile), readings: check("catalogue", Catalogue, readings) };
}

/** Says which fields are wrong without repeating what they hold. */
function check<Shape extends z.ZodType>(name: string, shape: Shape, input: unknown): z.infer<Shape> {
  const result = shape.safeParse(input);
  if (result.success) return result.data;
  throw new LibraryError(`The ${name} is not valid.\n${z.prettifyError(result.error)}`);
}

const PAGE_SIZE = 3;

/** Every reading that fits the query, in the order the reader should see it: picks, then the newest. */
export function candidates({ profile, readings }: Library, query: FeedQuery) {
  const wanted = query.focus?.toLowerCase();
  const focus =
    profile.focuses.find((focus) => focus.id === wanted || focus.label.toLowerCase() === wanted) ??
    profile.focuses.find((focus) => focus.id === profile.defaultFocus) ??
    profile.focuses[0];

  const topics = focus.topics ?? [focus.id];
  const hidden = new Set([...profile.read, ...(query.exclude ?? [])]);
  const seconds = (query.maxMinutes ?? Infinity) * 60;
  const first = [...(query.ids ?? []), ...focus.picks];
  const rank = (reading: Reading) => (first.includes(reading.id) ? first.indexOf(reading.id) : first.length);
  const newest = (a: Reading, b: Reading) => (b.added ?? "").localeCompare(a.added ?? "");

  const pool = readings
    .filter((reading) => focus.picks.includes(reading.id) || reading.topics.some((topic) => topics.includes(topic)))
    .filter((reading) => !hidden.has(reading.id) && secondsToRead(reading) <= seconds)
    .sort((a, b) => rank(a) - rank(b) || newest(a, b));

  return { focus, pool };
}

export function selectFeed(library: Library, query: FeedQuery): Omit<Feed, "tracksSeen"> {
  const { focus, pool } = candidates(library, query);
  return {
    focuses: library.profile.focuses.map(({ id, label }) => ({ id, label })),
    focus: focus.id,
    maxMinutes: query.maxMinutes ?? null,
    readings: pool.slice(0, PAGE_SIZE),
    more: pool.length > PAGE_SIZE,
  };
}
