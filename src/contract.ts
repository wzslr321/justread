import { z } from "zod";

const text = z.string().trim().min(1);
const link = z.url().refine((value) => {
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password;
}, "Expected an HTTPS URL without credentials.");

export const id = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/)
  .max(100);

/**
 * Something worth reading, in one of two sizes.
 * An article lives elsewhere and takes `minutes`; the card shows its headline and keeps the note one tap away.
 * A short has no `minutes`: the note is the whole reading, and the card shows it at once, like a post.
 */
export const Reading = z
  .object({
    id,
    topics: z.array(id).min(1),
    source: text,
    /** The note: a few sentences in the curator's own words. A blank line starts a new paragraph. */
    description: text,
    url: link,
    links: z.array(z.object({ label: text, url: link })).optional(),
    title: text.optional(),
    format: text.optional(),
    /** How long the original takes. Leave it out for a short. */
    minutes: z.int().positive().optional(),
    /** A sentence or two on the question an article answers. Shown before its note is opened. */
    angle: text.max(500).optional(),
    /** When an agent added the reading. The server sets it, and newer readings come first. */
    added: z.iso.datetime().optional(),
  })
  .refine((reading) => !reading.minutes || reading.title, "A reading with minutes needs a title.");
export type Reading = z.infer<typeof Reading>;

/** How long the reading takes: the original for an article, the note itself for a short. */
export function secondsToRead(reading: Reading) {
  if (reading.minutes) return reading.minutes * 60;
  const words = `${reading.title ?? ""} ${reading.description}`.trim().split(/\s+/).length;
  // About 180 words a minute, to the nearest five seconds.
  return Math.max(5, Math.round(words / 3 / 5) * 5);
}

export const Focus = z.object({ id, label: text.max(100) });
export type Focus = z.infer<typeof Focus>;

/** What to show. The model fills these fields when it opens the card; the card fills them when you tap. */
export const FeedQuery = z.object({
  focus: text.max(200).optional().describe("Focus id or label. Omit for the reader's current focus."),
  maxMinutes: z
    .int()
    .min(1)
    .max(1440)
    .optional()
    .describe("Only readings that fit in this many minutes. 1 keeps to shorts, read right in the card."),
  ids: z.array(z.string().max(100)).max(20).optional().describe("Readings to put first, best match first."),
  exclude: z
    .array(z.string().max(100))
    .max(500)
    .optional()
    .describe("Readings already on screen. The card sets this to load more."),
});
export type FeedQuery = z.infer<typeof FeedQuery>;

/** One page of readings, with the filters that produced it. */
export const Feed = z.object({
  focuses: z.array(Focus),
  focus: id,
  maxMinutes: z.int().positive().nullable(),
  readings: z.array(Reading),
  more: z.boolean(),
  /** The server remembers what the reader has seen, so the card reports it. */
  tracksSeen: z.boolean(),
});
export type Feed = z.infer<typeof Feed>;
