import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import metadata from "./package.json" with { type: "json" };

// Older conversation cards can still request this resource by its original URI.
const widgetUri = "ui://reading/pilot-v2.html";
const focusList = z.array(z.object({ id: z.string(), label: z.string() }));
const article = z.object({
  id: z.string(), title: z.string(), source: z.string(), format: z.string(),
  minutes: z.number(), description: z.string(), url: z.url(),
  links: z.array(z.object({ label: z.string(), url: z.url() })).optional()
});
const selectionSchema = z.object({
  focuses: focusList, activeFocus: z.string(), article: article.nullable(), exhausted: z.boolean(),
  rationale: z.string().optional(), match: z.enum(["intent", "profile", "editorial", "selected", "none"]).optional()
});
const shortlistSchema = z.object({
  focuses: focusList, activeFocus: z.string(), exhausted: z.boolean(),
  candidates: z.array(z.object({
    id: z.string(), title: z.string(), source: z.string(), format: z.string(), minutes: z.number(), angle: z.string()
  }))
});
const input = z.object({
  focus: z.string().min(1).max(200).optional().describe("Known focus ID or label. Omit for the configured focus."),
  intent: z.string().trim().min(1).max(1000).optional().describe("What the reader wants to learn or experience, in their own words. Omit for an open-ended request."),
  maxMinutes: z.number().int().min(1).max(1440).optional().describe("Hard reading-time limit requested by the user."),
  length: z.enum(["any", "short", "long"]).optional(),
  exclude: z.array(z.string().max(200)).max(500).optional().describe("IDs already shown in this conversation.")
});
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

function readingText({ article, activeFocus, focuses }) {
  if (!activeFocus) return `Available focuses: ${focuses.map(focus => focus.label).join(", ")}.`;
  if (!article) return "No eligible reading matches this selection. Try another focus or reading time.";
  return [
    article.title, article.description, `${article.source} · ${article.format} · ~${article.minutes} min`,
    article.url, ...(article.links ?? []).map(link => `${link.label} · ${link.url}`)
  ].join("\n");
}

function failure(error) {
  console.error("Reading provider failed:", error.name);
  return { isError: true, content: [{ type: "text", text: "Unable to load recommendations. Check the reading server configuration." }] };
}

export function createReadingServer({ recommend, shortlist, widgetHtml, readings, serverOptions }) {
  const server = new McpServer({ name: "justread", title: "JustRead", version: metadata.version }, serverOptions);
  const destinations = [...new Set(readings.flatMap(item => [item.url, ...(item.links ?? []).map(link => link.url)])
    .map(url => new URL(url).origin))];
  registerAppResource(server, "reading-card", widgetUri, {
    description: "Interactive reading recommendation, focus selector and saved readings."
  }, async () => ({ contents: [{
    uri: widgetUri, mimeType: RESOURCE_MIME_TYPE, text: widgetHtml,
    _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } },
      "openai/widgetCSP": { connect_domains: [], resource_domains: [], redirect_domains: destinations } }
  }] }));
  registerAppTool(server, "recommend_reading", {
    title: "Recommend a reading",
    description: "Show one curated reading for 'daj mi artykuł', 'coś do poczytania' or 'give me an article'. Honor reading time and focus; include the requested angle as intent. For nuanced requests, first inspect list_reading_candidates and supply the best grounded readingId. For another card pass shown IDs in exclude.",
    inputSchema: input.extend({ readingId: z.string().min(1).max(100).optional().describe("Exact eligible ID returned by this reader, including a saved reading.") }),
    outputSchema: selectionSchema, annotations,
    _meta: { ui: { resourceUri: widgetUri, visibility: ["model", "app"] } }
  }, async args => {
    try {
      const reading = selectionSchema.parse(await recommend(args));
      return { structuredContent: reading, content: [{ type: "text", text: readingText(reading) }] };
    } catch (error) { return failure(error); }
  });
  server.registerTool("list_reading_candidates", {
    title: "Compare possible readings",
    description: "Use for specific interests, examples or trade-offs. Read the candidate angles and choose a suitable ID using the conversation. Show that ID through recommend_reading. If none address the question, say so. For a simple request just call recommend_reading.",
    inputSchema: input, outputSchema: shortlistSchema, annotations
  }, async args => {
    try {
      const list = shortlistSchema.parse(await shortlist(args));
      return { structuredContent: list, content: [{ type: "text", text: JSON.stringify(list) }] };
    } catch (error) { return failure(error); }
  });
  return server;
}
