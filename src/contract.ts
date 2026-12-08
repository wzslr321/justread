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

export const Reading = z.object({
  id,
  topics: z.array(id).min(1),
  title: text,
  source: text,
  format: text,
  minutes: z.int().positive(),
  /** A sentence or two on the question this reading answers. Shown before the note is opened. */
  angle: text.max(500).optional(),
  /** The note itself. */
  description: text,
  url: link,
  links: z.array(z.object({ label: text, url: link })).optional(),
});
export type Reading = z.infer<typeof Reading>;

export const Focus = z.object({ id, label: text.max(100) });
export type Focus = z.infer<typeof Focus>;

/** What to show. The model fills these fields when it opens the card; the card fills them when you tap. */
export const FeedQuery = z.object({
  focus: text.max(200).optional().describe("Focus id or label. Omit for the reader's current focus."),
  maxMinutes: z.int().min(1).max(1440).optional().describe("Only readings that fit in this many minutes."),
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
});
export type Feed = z.infer<typeof Feed>;
