import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { readingRequestSchema, selectionSchema, shortlistSchema, type Selection } from "./contract.ts";
import type { Reader } from "./selection.ts";
import catalog from "./readings.json" with { type: "json" };
import metadata from "./package.json" with { type: "json" };

const widgetUri = "ui://justread/card-v4.html";
const resources = {
  "reading-card": widgetUri,
  "reading-card-v3": "ui://justread/card-v3.html",
  "reading-card-v2": "ui://reading/pilot-v2.html",
};
const origins = [
  ...new Set(
    catalog
      .flatMap(({ url, links }) => [url, ...(links ?? []).map((link) => link.url)])
      .map((url) => new URL(url).origin),
  ),
];
const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

function readingText({ article, alternatives, activeFocus, focuses }: Selection): string {
  if (!activeFocus) return `Available focuses: ${focuses.map((focus) => focus.label).join(", ")}.`;
  if (!article) return "No eligible reading matches this selection. Try another focus or reading time.";
  return [article, ...alternatives]
    .map((item) =>
      [
        `${item.title} — ${item.source} · ${item.minutes} min`,
        item.preview ?? item.description,
        item.url,
        ...(item.links ?? [])
          .filter((link) => link.url !== item.url)
          .map((link) => `${link.label} · ${link.url}`),
      ].join("\n"),
    )
    .join("\n\n");
}

function providerFailure(): CallToolResult {
  return {
    isError: true,
    content: [
      { type: "text", text: "Unable to load recommendations. Check the reading server configuration." },
    ],
  };
}

export function createReadingServer(widgetHtml: string, loadReader: () => Reader | Promise<Reader>) {
  const server = new McpServer({ name: metadata.name, title: "JustRead", version: metadata.version });
  // Old conversations reference the resource URI returned when their card was created.
  for (const [name, uri] of Object.entries(resources)) {
    registerAppResource(server, name, uri, { description: "Interactive reading card." }, async () => ({
      contents: [
        {
          uri,
          mimeType: RESOURCE_MIME_TYPE,
          text: widgetHtml,
          _meta: {
            ui: { csp: { connectDomains: [], resourceDomains: [] } },
            "openai/widgetCSP": { connect_domains: [], resource_domains: [], redirect_domains: origins },
          },
        },
      ],
    }));
  }
  registerAppTool(
    server,
    "recommend_reading",
    {
      title: "Recommend a reading",
      description:
        "Show up to three readings for the user’s focus, question (intent), and time budget (maxMinutes). For a specific interest, compare the shortlist and pass the best readingId. For more readings, pass nextCursor as after with the same request.",
      inputSchema: readingRequestSchema,
      outputSchema: selectionSchema,
      annotations,
      _meta: { ui: { resourceUri: widgetUri, visibility: ["model", "app"] } },
    },
    async (args) => {
      try {
        const selection = (await loadReader()).recommend(args);
        return { content: [{ type: "text", text: readingText(selection) }], structuredContent: selection };
      } catch {
        return providerFailure();
      }
    },
  );
  server.registerTool(
    "list_reading_candidates",
    {
      title: "Compare possible readings",
      description: "Compare readings for a specific question. Use recommend_reading to show the chosen ID.",
      inputSchema: readingRequestSchema.omit({ readingId: true, after: true }),
      outputSchema: shortlistSchema,
      annotations,
    },
    async (args) => {
      try {
        const shortlist = (await loadReader()).shortlist(args);
        return { content: [{ type: "text", text: JSON.stringify(shortlist) }], structuredContent: shortlist };
      } catch {
        return providerFailure();
      }
    },
  );
  return server;
}
