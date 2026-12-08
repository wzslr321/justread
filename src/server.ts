import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { z } from "zod";
import { Feed, FeedQuery, id, Reading, secondsToRead } from "./contract.ts";
import { curationBrief } from "./curation.ts";
import { candidates, LibraryError, ProfileFocus, selectFeed, type Library } from "./library.ts";
import type { Shelf } from "./shelf.ts";
import metadata from "../package.json" with { type: "json" };

const CARD = "ui://justread/feed.html";

/** What a model does unasked for a reader who has a feed of their own. Hosts show this to the model in every chat. */
export const STANDING =
  "JustRead is this person's own reading feed, and you keep it fed as you work with them. When a source you read during any task fits one of their focuses and is worth their time, add it with add_readings; call curation_brief first, once in a conversation. When they say what they want to read more or less of, update their focuses with set_focuses. If they have not chosen focuses yet, choose two or three for them from what you know about them, and say what you chose. Add only what you have read.";

/** With fewer unread shorts than this in a focus, the model is asked to find more. */
const LOW = 3;
const readOnly = { readOnlyHint: true, openWorldHint: false };

const oneLine = (text: string) => text.replace(/\s+/g, " ");

/** One line the model can choose from: `id: title (source, format, time)`. */
function heading(reading: Reading) {
  const time = reading.minutes ? `${reading.minutes} min` : `short, ${secondsToRead(reading)} s`;
  const facts = [reading.source, reading.format, time].filter(Boolean).join(", ");
  return `${reading.id}: ${reading.title ?? oneLine(reading.description).slice(0, 80)} (${facts})`;
}

/**
 * `loadLibrary` runs on every request, so a profile kept in a file or behind a command stays fresh.
 * With a `shelf`, agents can add readings and the server remembers what the reader has seen.
 */
export function createServer(cardHtml: string, loadLibrary: () => Library | Promise<Library>, shelf?: Shelf) {
  const info = { name: metadata.name, title: "JustRead", version: metadata.version };
  const server = new McpServer(info, shelf ? { instructions: STANDING } : undefined);
  const withLibrary = (use: (library: Library) => CallToolResult) => answer(async () => use(await loadLibrary()));

  // A broken profile is the reader's to fix. The chat hears what to fix; the details stay in the server log.
  async function answer(work: () => Promise<CallToolResult>): Promise<CallToolResult> {
    try {
      return await work();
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
        const feed: Feed = { ...selectFeed(library, query), tracksSeen: shelf !== undefined };
        const shown = feed.readings.map((reading) => `${heading(reading)}\n  ${reading.url}`).join("\n");
        const others = feed.focuses.filter((focus) => focus.id !== feed.focus).map((focus) => focus.label);
        const unread = candidates(library, { focus: feed.focus }).pool;
        const shorts = unread.filter((reading) => !reading.minutes).length;
        const text = [
          `Focus: ${feed.focus}${others.length ? `. Other focuses: ${others.join(", ")}` : ""}.`,
          shown || "Nothing fits. Try another focus or a longer time limit.",
          // The feed refills when it is opened: the reader sees the card now and finds new shorts next time.
          ...(shelf ? [`Unread in this focus: ${unread.length}, of them ${shorts} shorts.`] : []),
          ...(library.unchosen
            ? ["This reader has not chosen focuses yet; these are the starter ones. From what you know about them in this conversation and your memory, choose two or three focuses, save them with set_focuses, tell them what you chose and add a first batch: call curation_brief first."]
            : []),
          ...(shelf && !library.unchosen && shorts < LOW
            ? ["The feed is running low. Once the card is up, find a few new readings for this focus and add them for next time: call curation_brief first."]
            : []),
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

  if (shelf) {
    server.registerTool(
      "curation_brief",
      {
        title: "Curation brief",
        description:
          "Read this before you add readings: who the reader is, how to write an entry and what the catalogue already holds.",
        annotations: readOnly,
      },
      () => withLibrary((library) => ({ content: [{ type: "text", text: curationBrief(library) }] })),
    );

    server.registerTool(
      "add_readings",
      {
        title: "Add readings",
        description:
          "Add readings you have read and written up to the reader's catalogue, following curation_brief. Duplicates and readings no focus would show are skipped and reported.",
        inputSchema: z.object({ readings: z.array(Reading).min(1).max(20) }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      ({ readings }) =>
        answer(async () => {
          const { added, skipped } = await shelf.add(readings);
          const text = [
            `Added ${added.length}${added.length ? `: ${added.map((reading) => reading.id).join(", ")}` : ""}.`,
            ...skipped.map(({ id, reason }) => `Skipped ${id}: ${reason}.`),
          ].join("\n");
          return { content: [{ type: "text", text }] };
        }),
    );

    server.registerTool(
      "set_focuses",
      {
        title: "Set focuses",
        description:
          "Save what the reader wants to read about, replacing their current focuses. Each focus is a button in the feed. Its `topics` name the readings that belong to it, and its `context` tells a curating agent what the reader is after.",
        inputSchema: z.object({ focuses: z.array(ProfileFocus).min(1).max(12), defaultFocus: id.optional() }),
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      },
      (wanted) =>
        answer(async () => {
          const focuses = await shelf.setFocuses(wanted);
          return { content: [{ type: "text", text: `Saved: ${focuses.map((focus) => focus.label).join(", ")}.` }] };
        }),
    );

    // Only the card calls this one. Hosts keep app-only tools away from the model.
    server.registerTool(
      "mark_seen",
      {
        title: "Mark seen",
        description: "The card reports the readings the reader has finished, so they do not come back.",
        inputSchema: z.object({ ids: z.array(id).min(1).max(100) }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        _meta: { ui: { visibility: ["app"] } },
      },
      ({ ids }) =>
        answer(async () => {
          await shelf.markSeen(ids);
          return { content: [] };
        }),
    );
  }

  return server;
}
