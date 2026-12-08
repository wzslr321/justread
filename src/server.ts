import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { Feed, FeedQuery, secondsToRead, type Reading } from "./contract.ts";
import { candidates, LibraryError, selectFeed, type Library } from "./library.ts";
import metadata from "../package.json" with { type: "json" };

const CARD = "ui://justread/feed.html";
const readOnly = { readOnlyHint: true, openWorldHint: false };

const oneLine = (text: string) => text.replace(/\s+/g, " ");

/** One line the model can choose from: `id: title (source, format, time)`. */
function heading(reading: Reading) {
  const time = reading.minutes ? `${reading.minutes} min` : `short, ${secondsToRead(reading)} s`;
  const facts = [reading.source, reading.format, time].filter(Boolean).join(", ");
  return `${reading.id}: ${reading.title ?? oneLine(reading.description).slice(0, 80)} (${facts})`;
}

/** `loadLibrary` runs on every request, so a profile kept in a file or behind a command stays fresh. */
export function createServer(cardHtml: string, loadLibrary: () => Library | Promise<Library>) {
  const server = new McpServer({ name: metadata.name, title: "JustRead", version: metadata.version });

  // A broken profile is the reader's to fix. The chat hears what to fix; the details stay in the server log.
  async function withLibrary(use: (library: Library) => CallToolResult): Promise<CallToolResult> {
    try {
      return use(await loadLibrary());
    } catch (error) {
      console.error(error);
      const reason = error instanceof LibraryError ? error.message : "The server log has the reason.";
      return { isError: true, content: [{ type: "text", text: `JustRead could not load its reading library. ${reason}` }] };
    }
  }

  registerAppResource(server, "Reading feed", CARD, { _meta: { ui: { prefersBorder: false } } }, () => ({
    contents: [{ uri: CARD, mimeType: RESOURCE_MIME_TYPE, text: cardHtml }],
  }));

  registerAppTool(
    server,
    "show_readings",
    {
      title: "Show readings",
      description:
        "Open the reading feed when the user wants something to read. For an open request, pass at most a focus and a time limit. For a specific question, call browse_readings first and pass the best matches as ids.",
      inputSchema: FeedQuery,
      outputSchema: Feed,
      annotations: readOnly,
      _meta: { ui: { resourceUri: CARD } },
    },
    (query) =>
      withLibrary((library) => {
        const feed = selectFeed(library, query);
        const shown = feed.readings.map((reading) => `${heading(reading)}\n  ${reading.url}`).join("\n");
        const others = feed.focuses.filter((focus) => focus.id !== feed.focus).map((focus) => focus.label);
        const text = [
          `Focus: ${feed.focus}${others.length ? `. Other focuses: ${others.join(", ")}` : ""}.`,
          shown || "Nothing fits. Try another focus or a longer time limit.",
        ].join("\n");
        return { structuredContent: feed, content: [{ type: "text", text }] };
      }),
  );

  server.registerTool(
    "browse_readings",
    {
      title: "Browse readings",
      description:
        "List every reading in a focus, with what the reader wants from that focus, so you can choose the ones that answer their question. Then show your choice with show_readings.",
      inputSchema: FeedQuery.pick({ focus: true, maxMinutes: true }),
      annotations: readOnly,
    },
    (query) =>
      withLibrary((library) => {
        const { focus, pool } = candidates(library, query);
        const text = [
          `Focus: ${focus.label} (${focus.id})`,
          ...(focus.context ? [`The reader says: ${focus.context}`] : []),
          ...pool.map((reading) => `${heading(reading)}\n  ${oneLine(reading.angle ?? reading.description)}`),
          ...(pool.length ? [] : ["No readings fit."]),
        ].join("\n");
        return { content: [{ type: "text", text }] };
      }),
  );

  return server;
}
