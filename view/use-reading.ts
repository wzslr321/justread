import type { CallToolResult } from "@modelcontextprotocol/client";
import { useApp, useDocumentTheme, useHostStyleVariables } from "@modelcontextprotocol/ext-apps/react";
import { useRef, useState, type MouseEvent } from "react";
import {
  readingRequestSchema,
  selectionSchema,
  type Article,
  type ReadingRequest,
  type Selection,
} from "../contract.ts";
import { version } from "../package.json";

type Feed = {
  query: ReadingRequest;
  focuses: Selection["focuses"];
  articles: Article[];
  nextCursor: string | null;
  revision: number;
};

type Failure = { message: string; retry?: ReadingRequest; previous?: Feed };
const loadError = "Nie udało się wczytać lektury.";

export function useReading() {
  const [feed, setFeed] = useState<Feed>();
  const [busy, setBusy] = useState(true);
  const [failure, setFailure] = useState<Failure>();
  const revision = useRef(0);
  const previousTime = useRef<Pick<ReadingRequest, "length" | "maxMinutes">>({});

  function accept(request: ReadingRequest, result: CallToolResult, previous?: Feed) {
    setBusy(false);
    const parsed = selectionSchema.safeParse(result.structuredContent);
    if (result.isError || !parsed.success) {
      setFailure({ message: loadError, retry: request, previous });
      return;
    }
    const { article, alternatives, focuses, activeFocus, nextCursor } = parsed.data;
    const articles = new Map(previous?.articles.map((item) => [item.id, item]));
    if (article) articles.set(article.id, article);
    for (const item of alternatives) articles.set(item.id, item);
    const updated: Feed = {
      query: previous?.query ?? { ...request, focus: activeFocus },
      focuses,
      articles: [...articles.values()],
      nextCursor: nextCursor === request.after ? null : nextCursor,
      revision: revision.current,
    };
    setFeed(updated);
    setFailure(undefined);
    return updated;
  }

  const { app, error } = useApp({
    appInfo: { name: "JustRead", version },
    capabilities: {},
    onAppCreated(host) {
      let input: ReadingRequest | undefined = {};
      host.ontoolinput = ({ arguments: args }) => {
        revision.current++;
        input = readingRequestSchema.safeParse(args ?? {}).data;
        previousTime.current = {};
        setBusy(Boolean(input));
        setFailure(input ? undefined : { message: loadError });
      };
      host.ontoolresult = (result) => {
        if (!input) return;
        revision.current++;
        accept(input, result);
      };
      host.ontoolcancelled = () => {
        revision.current++;
        setBusy(false);
        setFailure({ message: "Anulowano wybór lektury.", retry: input });
        input = undefined;
      };
    },
  });
  useHostStyleVariables(app, app?.getHostContext());
  const appearance = useDocumentTheme();

  async function load(request: ReadingRequest, previous?: Feed) {
    if (!app) return;
    const current = ++revision.current;
    setBusy(true);
    setFailure(undefined);
    try {
      const result = await app.callServerTool({ name: "recommend_reading", arguments: request });
      if (current !== revision.current) return;
      const updated = accept(request, result, previous);
      if (updated && app.getHostCapabilities()?.updateModelContext) {
        const context = {
          ...updated.query,
          availableInWidget: updated.articles.map(({ id }) => id),
        };
        void app
          .updateModelContext({ content: [{ type: "text", text: JSON.stringify(context) }] })
          .catch(() => {});
      }
    } catch {
      if (current === revision.current) {
        setBusy(false);
        setFailure({ message: loadError, retry: request, previous });
      }
    }
  }

  async function openSource(event: MouseEvent<HTMLAnchorElement>) {
    if (!app?.getHostCapabilities()?.openLinks) return;
    event.preventDefault();
    try {
      const result = await app.openLink({ url: event.currentTarget.href });
      if (result.isError) throw new Error("Host declined source link");
    } catch {
      setFailure({ message: "Nie udało się otworzyć źródła. Możesz skopiować adres linku." });
    }
  }

  const query = feed?.query ?? {};
  function change(filters: ReadingRequest) {
    return load({ ...query, after: undefined, readingId: undefined, ...filters });
  }
  function more() {
    // Only the latest rendered page may claim its cursor, even for two scroll events in the same frame.
    if (feed?.nextCursor && feed.revision === revision.current) {
      return load({ ...feed.query, after: feed.nextCursor }, feed);
    }
  }
  const short = query.length === "short" || (query.maxMinutes ?? Infinity) <= 5;
  function toggleTime() {
    if (short) return change({ length: undefined, maxMinutes: undefined, ...previousTime.current });
    previousTime.current = { length: query.length, maxMinutes: query.maxMinutes };
    return change({ length: undefined, maxMinutes: 5 });
  }

  const retryRequest = failure?.retry;
  return {
    appearance,
    feed,
    busy,
    short,
    change,
    more,
    toggleTime,
    openSource,
    message: error ? "Nie udało się połączyć z aplikacją. Otwórz czytelnię ponownie." : failure?.message,
    retry: retryRequest && (() => load(retryRequest, failure.previous)),
  };
}
