import { App } from "@modelcontextprotocol/ext-apps";
import metadata from "./package.json" with { type: "json" };
import { createReadingShelf, maxRead, maxSaved } from "./widget-state.js";

const app = new App({ name: "JustRead", version: metadata.version }, {});
const byId = id => document.getElementById(id);
const history = new Map();
let selection;
let filters = {};
let previousDuration;
let shelf;
let hostInput = {};
let initialDelivery;
let sequence = 0;
let pending = false;
let retryAction;

function selectionFilters(args) {
  return { length: args.length ?? "any", ...(args.maxMinutes && { maxMinutes: args.maxMinutes }), ...(args.intent && { intent: args.intent }) };
}

function seenFor(focus, query = filters) {
  const key = JSON.stringify([focus, query.length, query.maxMinutes, query.intent]);
  if (!history.has(key)) history.set(key, new Set());
  return history.get(key);
}

function sourceUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {
    // Missing or malformed source URLs cannot be opened.
  }
  return null;
}

function showError(message = "", retry) {
  retryAction = retry;
  byId("retry").hidden = !retry;
  byId("error").textContent = message;
}

function setBusy(value) {
  pending = value;
  byId("result").setAttribute("aria-busy", String(value));
  for (const button of document.querySelectorAll("button")) button.disabled = value;
}

function renderFocuses(focuses, activeFocus) {
  const group = byId("focuses");
  const existing = new Map(Array.from(group.children, button => [button.dataset.focus, button]));
  for (const [index, focus] of focuses.entries()) {
    const button = existing.get(focus.id) ?? document.createElement("button");
    button.type = "button";
    button.dataset.focus = focus.id;
    button.textContent = focus.label;
    button.setAttribute("aria-pressed", String(focus.id === activeFocus));
    if (group.children[index] !== button) group.insertBefore(button, group.children[index] ?? null);
    existing.delete(focus.id);
  }
  for (const removed of existing.values()) removed.remove();
  group.hidden = !focuses.length;
}

function currentReference() {
  const article = selection?.article;
  if (!article) return null;
  const links = (article.links ?? []).filter(item => sourceUrl(item.url)).slice(0, 8)
    .map(item => ({ label: item.label.slice(0, 150), url: sourceUrl(item.url) }));
  return { id: article.id, title: article.title.slice(0, 500), focus: selection.activeFocus,
    url: sourceUrl(article.url), ...(links.length && { links }) };
}

function sourceRow(reference, kind) {
  const row = document.createElement(kind === "recent" ? "div" : "li");
  row.className = "shelf-row";
  const open = document.createElement("button");
  open.type = "button";
  open.className = "shelf-pick";
  open.textContent = reference.title;
  open.onclick = () => openSaved(reference);
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "quiet shelf-remove";
  remove.textContent = kind === "read" ? "Cofnij" : "Usuń";
  const labels = { saved: "Usuń z odłożonych", recent: "Usuń ostatnio otwartą lekturę", read: "Oznacz jako nieprzeczytane" };
  remove.setAttribute("aria-label", `${labels[kind]}: ${reference.title}`);
  remove.onclick = () => {
    if (kind === "read") void unmarkRead(reference.id);
    else if (kind === "saved") void removeSaved(reference);
    else void changeShelf(state => ({ ...state, recent: null }));
  };
  row.append(open, remove);
  return row;
}

function setShelfOpen(open) {
  byId("shelf").hidden = !open;
  byId("shelf-toggle").setAttribute("aria-expanded", String(open));
}

function renderShelf() {
  if (!shelf) return;
  const { saved, recent, read } = shelf.state;
  const hasEntries = Boolean(recent || saved.length || read.length);
  const recentVisible = recent && !saved.some(item => item.id === recent.id);
  const opened = byId("shelf-toggle").getAttribute("aria-expanded") === "true";
  byId("shelf-toggle").hidden = !hasEntries;
  byId("shelf-toggle").textContent = read.length ? "Moje lektury" : saved.length ? `Odłożone · ${saved.length}` : "Wznów lekturę";
  setShelfOpen(hasEntries && opened);
  byId("recent-block").hidden = !recentVisible;
  byId("recent-entry").replaceChildren(...(recentVisible ? [sourceRow(recent, "recent")] : []));
  byId("saved-block").hidden = !saved.length;
  byId("saved-list").replaceChildren(...saved.map(reference => sourceRow(reference, "saved")));
  byId("read-block").hidden = !read.length;
  byId("read-label").textContent = `Przeczytane · ${read.length}`;
  byId("read-list").replaceChildren(...read.map(reference => sourceRow(reference, "read")));
  const isRead = read.some(item => item.id === selection?.article?.id);
  byId("mark-read").setAttribute("aria-pressed", String(isRead));
  byId("mark-read").textContent = isRead ? "Przeczytane ✓" : "Przeczytane";
  byId("shelf-scope").textContent = {
    widget: "Lista jest przechowywana w tej karcie rozmowy.",
    session: "Lista jest przechowywana w tej karcie przeglądarki.",
    memory: "Lista jest dostępna do zamknięcia tego widoku.",
  }[shelf.mode];
  byId("copy-shelf").hidden = !saved.length && !recent;
  byId("copy-text").hidden = true;
  const bookmarked = saved.some(item => item.id === selection?.article?.id);
  byId("bookmark").setAttribute("aria-pressed", String(bookmarked));
  byId("temporary-hint").hidden = !bookmarked || shelf.mode !== "memory";
  byId("bookmark").textContent = bookmarked ? "Odłożone ✓" : "Na później";
}

async function changeShelf(change, announce = false) {
  if (!shelf) return;
  await shelf.update(change);
  renderShelf();
  if (announce) byId("announcement").textContent = byId("shelf-scope").textContent;
}

function removeSaved(reference) {
  return changeShelf(state => ({
    ...state,
    saved: state.saved.filter(item => item.id !== reference.id),
    recent: state.recent?.id === reference.id ? null : state.recent,
  }));
}

function unmarkRead(id) {
  return changeShelf(state => ({ ...state, read: state.read.filter(item => item.id !== id) }));
}

function openSaved(reference) {
  void request({ focus: reference.focus, length: "any", readingId: reference.id }, { reference });
}

function isShort() {
  return filters.length === "short" || (filters.maxMinutes && filters.maxMinutes <= 5);
}

function renderResult() {
  const { article, focuses, activeFocus } = selection;
  const seen = seenFor(activeFocus);
  renderFocuses(focuses, activeFocus);
  byId("initial").hidden = true;
  byId("reading-head").hidden = !activeFocus;
  byId("quick-time").setAttribute("aria-pressed", String(Boolean(isShort())));
  byId("quick-time").textContent = `Do ${Math.min(5, filters.maxMinutes ?? 5)} min`;
  byId("bookmark").hidden = !article || !shelf;
  byId("mark-read").hidden = !article || !shelf;
  renderShelf();
  byId("article").hidden = !article;
  byId("empty").hidden = Boolean(article);
  byId("next").hidden = !article;
  const readIds = new Set(shelf?.state.read.map(item => item.id));
  const canRestart = [...seen].some(id => !readIds.has(id));
  byId("restart").hidden = Boolean(article) || !canRestart;
  byId("any").hidden = Boolean(article) || filters.length === "any" && !filters.maxMinutes;
  byId("actions").hidden = !article && !canRestart && filters.length === "any" && !filters.maxMinutes;
  byId("open").hidden = !article || !sourceUrl(article.url);
  if (!article) {
    byId("metadata").textContent = "";
    byId("empty").textContent = readIds.size ? "Brak kolejnej nieprzeczytanej lektury w tym wyborze." : seen.size
      ? "To już wszystkie lektury w tym wyborze."
      : "Na razie brakuje lektur do tego wyboru.";
    byId("announcement").textContent = byId("empty").textContent;
    return;
  }

  byId("metadata").textContent = [article.source, article.format, article.minutes && `ok. ${article.minutes} min`]
    .filter(Boolean).join(" · ");
  byId("headline").textContent = article.title;
  byId("description").textContent = article.description;
  const hasRationale = ["profile", "intent"].includes(selection.match) && selection.rationale &&
    !article.description.startsWith(selection.rationale);
  byId("match-note").hidden = !hasRationale;
  byId("match-note").open = false;
  byId("rationale").textContent = hasRationale ? selection.rationale : "";
  const original = sourceUrl(article.url);
  if (original) byId("open").href = original;
  else byId("open").removeAttribute("href");
  const references = (article.links ?? []).filter(source => sourceUrl(source.url));
  const fullSourceList = references.length > 1 && references.some(source => sourceUrl(source.url) === original);
  if (fullSourceList) byId("open").hidden = true;
  const sources = byId("sources");
  sources.replaceChildren();
  for (const source of references) {
    const url = sourceUrl(source.url);
    if (!fullSourceList && url === original) continue;
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = source.label;
    sources.append(link);
  }
  sources.hidden = !sources.childElementCount;
  byId("announcement").textContent = article.title;
}

function accept(result, args) {
  const data = result?.structuredContent;
  if (result?.isError || !data || !Array.isArray(data.focuses) || typeof data.activeFocus !== "string") {
    throw new Error("Could not load a recommendation.");
  }
  filters = selectionFilters(args);
  const seen = seenFor(data.activeFocus);
  for (const id of args.exclude ?? []) seen.add(id);
  if (data.article) seen.add(data.article.id);
  selection = data;
  showError();
  renderResult();
}

function shareSelection() {
  if (!app.getHostCapabilities()?.updateModelContext) return;
  const article = selection.article;
  const context = {
    focus: selection.activeFocus,
    ...filters,
    currentArticle: article ? { id: article.id, title: article.title, url: article.url } : null,
    shown: [...seenFor(selection.activeFocus)],
  };
  void app.updateModelContext({ content: [{ type: "text", text: JSON.stringify(context) }] }).catch(() => {});
}

async function request(args, { reset = false, reference } = {}) {
  const current = ++sequence;
  setBusy(true);
  showError();
  try {
    const readIds = shelf?.refresh().read.map(item => item.id) ?? [];
    const excluded = [...new Set([...(args.exclude ?? []), ...readIds])].slice(0, 500);
    const input = args.readingId || !excluded.length ? args : { ...args, exclude: excluded };
    const result = await app.callServerTool({ name: "recommend_reading", arguments: input });
    if (current !== sequence) return;
    if (reference && !result.isError && result.structuredContent?.article?.id !== reference.id) {
      if (result.structuredContent?.article !== null) throw new Error("Unexpected saved reading.");
      await changeShelf(state => ({
        ...state, saved: state.saved.filter(item => item.id !== reference.id),
        read: state.read.filter(item => item.id !== reference.id),
        recent: state.recent?.id === reference.id ? null : state.recent,
      }));
      if (current === sequence) showError("Ta lektura nie jest już dostępna w tym temacie.");
      return;
    }
    if (reset && result?.structuredContent && !result.isError) seenFor(args.focus, selectionFilters(args)).clear();
    accept(result, args);
    if (reference) {
      setShelfOpen(false);
      const refreshed = currentReference();
      await changeShelf(state => ({
        ...state, saved: state.saved.map(item => item.id === refreshed.id ? refreshed : item), recent: refreshed,
      }));
    }
    if (current === sequence) shareSelection();
  } catch {
    if (current !== sequence) return;
    byId("initial").hidden = true;
    showError("Nie udało się wczytać lektury.", () => request(args, { reset, reference }));
  } finally {
    if (current === sequence) setBusy(false);
  }
}

byId("focuses").addEventListener("click", event => {
  const focus = event.target.closest("button")?.dataset.focus;
  if (pending || !focus || focus === selection.activeFocus) return;
  const previouslySeen = [...seenFor(focus)];
  // Returning to a focus reopens its last article, including after exhausting it.
  void request({ focus, ...filters, exclude: previouslySeen.slice(0, -1) });
});
byId("next").addEventListener("click", () => {
  const focus = selection.activeFocus;
  void request({ focus, ...filters, exclude: [...seenFor(focus)] });
});
byId("restart").addEventListener("click", () => {
  void request({ focus: selection.activeFocus, ...filters, exclude: [] }, { reset: true });
});
byId("any").addEventListener("click", () => {
  void request({ focus: selection.activeFocus, length: "any", ...(filters.intent && { intent: filters.intent }), exclude: [] }, { reset: true });
});
byId("quick-time").addEventListener("click", () => {
  const focus = selection.activeFocus;
  let next;
  if (isShort()) {
    next = previousDuration ?? selectionFilters({ intent: filters.intent });
    previousDuration = undefined;
  } else {
    previousDuration = filters;
    next = selectionFilters({ intent: filters.intent, maxMinutes: 5 });
  }
  void request({ focus, ...next, exclude: [] });
});
byId("mark-read").addEventListener("click", () => {
  const reference = currentReference();
  if (!reference || !shelf) return;
  const { id, focus, title } = reference;
  void changeShelf(state => {
    if (state.read.some(item => item.id === id)) return { ...state, read: state.read.filter(item => item.id !== id) };
    return { ...state, read: [{ id, focus, title: title.slice(0, 150) }, ...state.read].slice(0, maxRead) };
  }, true);
});
byId("bookmark").addEventListener("click", () => {
  const reference = currentReference();
  if (!reference || !shelf) return;
  const saved = shelf.refresh().saved;
  if (saved.some(item => item.id === reference.id)) {
    void removeSaved(reference);
  } else if (saved.length >= maxSaved) {
    setShelfOpen(true);
    showError(`Masz już ${maxSaved} odłożonych lektur. Usuń jedną, żeby dodać kolejną.`);
  } else {
    showError();
    void changeShelf(state => ({ ...state, saved: [reference, ...state.saved.filter(item => item.id !== reference.id)] }), true);
  }
});
byId("shelf-toggle").addEventListener("click", () => {
  shelf.refresh();
  renderShelf();
  setShelfOpen(byId("shelf").hidden && !byId("shelf-toggle").hidden);
});
function markdownLink(title, value) {
  const escaped = title.replaceAll("\\", "\\\\").replaceAll("[", "\\[").replaceAll("]", "\\]").replaceAll(/\s+/g, " ");
  const url = sourceUrl(value);
  return url ? `[${escaped}](${url.replaceAll("(", "%28").replaceAll(")", "%29")})` : escaped;
}

byId("copy-shelf").addEventListener("click", async () => {
  const { saved, recent } = shelf.state;
  const items = recent && !saved.some(item => item.id === recent.id) ? [...saved, recent] : saved;
  const lines = items.flatMap(item => {
    const linkedTitle = markdownLink(item.title, item.url);
    const sources = (Array.isArray(item.links) ? item.links : [])
      .filter(source => typeof source?.label === "string" && sourceUrl(source.url))
      .map(source => "  - " + markdownLink(source.label, source.url));
    return ["- " + linkedTitle, ...sources];
  });
  const text = lines.join("\n");
  try {
    await navigator.clipboard.writeText(text);
    byId("announcement").textContent = "Skopiowano linki.";
  } catch {
    const field = byId("copy-text");
    field.value = text;
    field.hidden = false;
    field.focus();
    field.select();
  }
});
byId("retry").addEventListener("click", () => retryAction?.());

document.addEventListener("click", async event => {
  const link = event.target.closest("a[href]");
  if (!link) return;
  const reference = currentReference();
  const trackOpening = () => {
    if (reference && shelf) void changeShelf(state => ({ ...state, recent: reference }));
  };
  if (!app.getHostCapabilities()?.openLinks) {
    trackOpening();
    return;
  }
  event.preventDefault();
  try {
    const result = await app.openLink({ url: link.href });
    if (result.isError) throw new Error("Link request declined.");
    trackOpening();
  } catch {
    showError("Nie udało się otworzyć źródła. Możesz skopiować adres linku.");
  }
});

function applyTheme(context) {
  if (context?.theme) document.documentElement.dataset.theme = context.theme;
}

app.onhostcontextchanged = applyTheme;
app.ontoolinput = params => { hostInput = params.arguments ?? {}; previousDuration = undefined; };
function deliverHostResult(result, args) {
  ++sequence;
  setBusy(false);
  try {
    const article = result.structuredContent?.article;
    if (!result.isError && !args.readingId && article && shelf.refresh().read.some(item => item.id === article.id)) {
      void request({ ...args, focus: result.structuredContent.activeFocus });
      return;
    }
    accept(result, args);
  } catch {
    byId("initial").hidden = true;
    showError("Nie udało się wczytać lektury.", () => request(args));
  }
}
app.ontoolresult = result => {
  if (shelf) deliverHostResult(result, hostInput);
  else initialDelivery = { result, args: hostInput };
};
app.ontoolcancelled = () => {
  initialDelivery = undefined;
  ++sequence;
  setBusy(false);
  byId("initial").hidden = true;
  showError("Anulowano wybór lektury.", () => request(hostInput));
};

app.connect()
  .then(() => {
    applyTheme(app.getHostContext());
    shelf = createReadingShelf(window, app.getHostVersion()?.name ?? "mcp");
    if (initialDelivery) {
      deliverHostResult(initialDelivery.result, initialDelivery.args);
      initialDelivery = undefined;
    } else renderShelf();
  })
  .catch(() => {
    byId("initial").hidden = true;
    setBusy(false);
    showError("Nie udało się połączyć z aplikacją. Otwórz czytelnię ponownie.");
  });
