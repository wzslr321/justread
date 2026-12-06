import { App } from "@modelcontextprotocol/ext-apps";
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import metadata from "../package.json" with { type: "json" };
import { Reader } from "./reader.jsx";

const app = new App({ name: "JustRead", version: metadata.version }, {});
const loadError = "Nie udało się wczytać lektury.";

function applyTheme({ theme } = {}) {
  if (theme) document.documentElement.classList.toggle("dark", theme === "dark");
}

function ReadingApp() {
  const [card, setCard] = useState({ selection: null, filters: {}, shown: [] });
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const retry = useRef(null);
  const revision = useRef(0);
  const previousTime = useRef(null);

  function fail(message, args = null) {
    retry.current = args;
    setError(message);
    setBusy(false);
  }

  function receive(args, result) {
    const selection = result?.structuredContent;
    if (result?.isError || !Array.isArray(selection?.focuses) || typeof selection.activeFocus !== "string") {
      fail(loadError, args);
      return;
    }
    const { intent, length = "any", maxMinutes, exclude = [] } = args;
    const shown = selection.article ? [...new Set([...exclude, selection.article.id])] : exclude;
    const next = { selection, filters: { intent, length, maxMinutes }, shown };
    setCard(next);
    setBusy(false);
    setError("");
    retry.current = null;
    return next;
  }

  async function request(args) {
    const version = ++revision.current;
    setBusy(true);
    setError("");
    try {
      const result = await app.callServerTool({ name: "recommend_reading", arguments: args });
      if (version !== revision.current) return;
      const next = receive(args, result);
      if (!next || !app.getHostCapabilities()?.updateModelContext) return;
      const { article, activeFocus } = next.selection;
      const context = {
        focus: activeFocus,
        ...next.filters,
        shown: next.shown,
        currentArticle: article && { id: article.id, title: article.title, url: article.url },
      };
      void app
        .updateModelContext({ content: [{ type: "text", text: JSON.stringify(context) }] })
        .catch(() => {});
    } catch {
      if (version === revision.current) fail(loadError, args);
    }
  }

  useEffect(() => {
    let input = {};
    app.ontoolinput = (params) => {
      ++revision.current;
      input = params.arguments ?? {};
      previousTime.current = null;
      setBusy(true);
    };
    app.ontoolresult = (result) => {
      ++revision.current;
      receive(input, result);
    };
    app.ontoolcancelled = () => {
      ++revision.current;
      fail("Anulowano wybór lektury.", input);
    };
    app.onhostcontextchanged = applyTheme;
    applyTheme({ theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light" });
    app
      .connect()
      .then(() => applyTheme(app.getHostContext()))
      .catch(() => {
        fail("Nie udało się połączyć z aplikacją. Otwórz czytelnię ponownie.");
      });
    return () => {
      ++revision.current;
      void app.close();
    };
  }, []);

  const { selection, filters, shown } = card;
  const focus = selection?.activeFocus;
  const query = { focus, ...filters };
  function toggleShort() {
    if (filters.length === "short" || filters.maxMinutes <= 5) {
      return request({ focus, intent: filters.intent, ...previousTime.current });
    }
    previousTime.current = { length: filters.length, maxMinutes: filters.maxMinutes };
    return request({ focus, intent: filters.intent, maxMinutes: 5 });
  }

  async function open(url, event) {
    if (!app.getHostCapabilities()?.openLinks) return;
    event.preventDefault();
    try {
      if ((await app.openLink({ url })).isError) throw new Error("Link declined");
    } catch {
      fail("Nie udało się otworzyć źródła. Możesz skopiować adres linku.");
    }
  }

  return (
    <Reader
      selection={selection}
      filters={filters}
      busy={busy}
      error={error}
      canRetry={Boolean(retry.current)}
      canRestart={shown.length > 0}
      onFocus={(focus) => request({ ...filters, focus })}
      onNext={() => request({ ...query, exclude: shown.slice(-500) })}
      onToggleShort={toggleShort}
      onRestart={() => request(query)}
      onResetTime={() => request({ focus, intent: filters.intent })}
      onRetry={() => request(retry.current)}
      onOpen={open}
    />
  );
}

render(<ReadingApp />, document.getElementById("root"));
