import { useApp, useHostStyles, type App } from "@modelcontextprotocol/ext-apps/react";
import { useRef, useState, type MouseEvent } from "react";
import { name, version } from "../package.json";
import { Feed, type FeedQuery, type Reading } from "../src/contract.ts";
import { copyFor } from "./copy.ts";

type Mode = "replace" | "append";
type Request = { mode: Mode; query: FeedQuery };
type ToolResult = Awaited<ReturnType<App["callServerTool"]>>;

const startOver: Request = { mode: "replace", query: {} };

/** The feed on screen and everything the reader can do with it. */
export function useFeed() {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [loading, setLoading] = useState<Mode | null>("replace");
  const [failed, setFailed] = useState<Request | null>(null);
  const [visited, setVisited] = useState<ReadonlySet<string>>(new Set());
  const latest = useRef(0);
  const reported = useRef(new Set<string>());

  const { app, error } = useApp({
    appInfo: { name, version },
    capabilities: {},
    // The first page arrives with the tool call that opened the card.
    onAppCreated: (app) => {
      app.ontoolresult = (result) => {
        latest.current++;
        settle(startOver, result, null);
      };
      app.ontoolcancelled = () => settle(startOver, null, null);
    },
  });
  useHostStyles(app, app?.getHostContext());
  const host = app?.getHostCapabilities();
  // The host says which language the reader uses; without that, their browser does.
  const copy = copyFor(app?.getHostContext()?.locale ?? navigator.language);

  function settle(request: Request, result: ToolResult | null, shown: Feed | null) {
    const page = result && !result.isError ? Feed.safeParse(result.structuredContent).data : undefined;
    setLoading(null);
    setFailed(page ? null : request);
    if (!page) return;
    const next = request.mode === "append" && shown ? { ...page, readings: [...shown.readings, ...page.readings] } : page;
    setFeed(next);
    return next;
  }

  async function load(request: Request) {
    if (!app) return;
    const ticket = ++latest.current;
    setLoading(request.mode);
    setFailed(null);
    const result = await app.callServerTool({ name: "show_readings", arguments: request.query }).catch(() => null);
    if (ticket !== latest.current) return; // the reader has already asked for something else
    const next = settle(request, result, feed);
    if (next && host?.updateModelContext) void app.updateModelContext(onScreen(next)).catch(() => {});
  }

  /** Tells a server that keeps track, once for each reading. */
  function seen(ids: string[]) {
    const fresh = ids.filter((id) => !reported.current.has(id));
    if (!app || !feed?.tracksSeen || !fresh.length) return;
    for (const id of fresh) reported.current.add(id);
    void app.callServerTool({ name: "mark_seen", arguments: { ids: fresh } }).catch(() => {});
  }

  /** A short is read where it stands, so reaching the end of the list means the shorts above are done. */
  const shortsDone = () => seen(feed?.readings.filter((reading) => !reading.minutes).map((reading) => reading.id) ?? []);

  return {
    feed,
    copy,
    loading,
    visited,
    /** Which request went wrong: a whole new list, or more of the same one. */
    failed: error ? "replace" : (failed?.mode ?? null),
    retry: failed && app ? () => void load(failed) : undefined,

    /** Pills answer at once; the list follows when the server replies. */
    filter(change: Partial<Pick<Feed, "focus" | "maxMinutes">>) {
      if (!feed) return;
      const next = { ...feed, ...change };
      setFeed(next);
      void load({ mode: "replace", query: { focus: next.focus, maxMinutes: next.maxMinutes ?? undefined } });
    },

    more() {
      if (!feed || loading) return;
      shortsDone();
      const exclude = feed.readings.map((reading) => reading.id);
      void load({ mode: "append", query: { focus: feed.focus, maxMinutes: feed.maxMinutes ?? undefined, exclude } });
    },

    end: shortsDone,

    /** An article is done once its note or its original has been opened. */
    read: (id: string) => seen([id]),

    /** Hosts open links for us. Without one, the plain link does its job. */
    open(event: MouseEvent, url: string, id?: string) {
      if (id) {
        setVisited((ids) => new Set(ids).add(id));
        seen([id]);
      }
      if (!app || !host?.openLinks) return;
      event.preventDefault();
      void app.openLink({ url });
    },

    discuss: host?.message
      ? (reading: Reading) =>
          void app?.sendMessage({ role: "user", content: [{ type: "text", text: copy.ask(reading) }] })
      : undefined,
  };
}

/** Tells the model what the reader sees after tapping around, so "the second one" means something in chat. */
function onScreen(feed: Feed) {
  const limit = feed.maxMinutes ? `, up to ${feed.maxMinutes} min` : "";
  const list = feed.readings.map((reading, index) => `${index + 1}. ${reading.id}: ${reading.title ?? reading.source}`);
  return {
    content: [{ type: "text" as const, text: [`JustRead shows focus "${feed.focus}"${limit}:`, ...list].join("\n") }],
  };
}
