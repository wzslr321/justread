import { z } from "zod";

const text = z.string().trim().min(1);
const url = z.url().refine((value) => {
  if (!URL.canParse(value)) return false;
  const parsed = new URL(value);
  return parsed.protocol === "https:" && !parsed.username && !parsed.password;
}, "Expected an HTTPS URL without credentials.");

export const identifier = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/)
  .max(100);
export const articleSchema = z.object({
  id: identifier,
  title: text,
  source: text,
  format: text,
  minutes: z.number().int().positive(),
  description: text,
  preview: text.max(500).optional(),
  url,
  links: z.array(z.object({ label: text, url })).optional(),
});
export const focusLabelSchema = z.object({ id: identifier, label: text.max(100) });

export const readingRequestSchema = z.object({
  focus: text.max(200).optional().describe("Known focus ID or label."),
  intent: text.max(1000).optional().describe("What the reader wants to learn, in their own words."),
  maxMinutes: z.number().int().min(1).max(1440).optional(),
  length: z.enum(["any", "short", "long"]).optional(),
  exclude: z
    .array(z.string().max(200))
    .max(500)
    .optional()
    .describe("IDs already shown in this conversation."),
  readingId: text.max(100).optional().describe("Exact eligible reading ID to show first."),
  after: identifier
    .optional()
    .describe("The previous page’s nextCursor. Keep its original filters and readingId."),
});

const result = z.object({
  focuses: z.array(focusLabelSchema),
  activeFocus: z.string(),
  exhausted: z.boolean(),
});
export const selectionSchema = result.extend({
  article: articleSchema.nullable(),
  alternatives: z.array(articleSchema).max(2).default([]),
  nextCursor: identifier.nullable().default(null),
  match: z.enum(["intent", "profile", "editorial", "selected", "none"]).optional(),
  rationale: z.string().optional(),
});
export const shortlistSchema = result.extend({
  candidates: z.array(
    articleSchema
      .pick({ id: true, title: true, source: true, format: true, minutes: true })
      .extend({ angle: text }),
  ),
});

export type Article = z.infer<typeof articleSchema>;
export type ReadingRequest = z.infer<typeof readingRequestSchema>;
export type Selection = z.infer<typeof selectionSchema>;
export type Shortlist = z.infer<typeof shortlistSchema>;
