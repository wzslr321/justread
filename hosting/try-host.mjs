import { createReader } from "../selection.mjs";
import catalog from "../readings.json";
import profile from "../profile.example.json";

// This entry point imports only the public starter profile and catalogue.
const reader = createReader(profile, catalog);
const tools = new Map([
  ["recommend_reading", reader.recommend],
  ["list_reading_candidates", reader.shortlist]
]);
const sourceUrls = new Set(catalog.flatMap(item => [item.url, ...(item.links ?? []).map(link => link.url)])
  .map(raw => new URL(raw)).filter(url => url.protocol === "https:" && !url.username && !url.password)
  .map(url => url.href));
const frame = document.getElementById("reader");
let observer;

function initialReading(query) {
  const requestedFocus = profile.focuses.find(item => item.id === query.get("focus"));
  const reading = catalog.find(item => item.id === query.get("reading"));
  const focus = requestedFocus ?? (reading && profile.focuses.find(item =>
    (item.topics ?? [item.id]).some(topic => reading.topics.includes(topic))));
  const args = focus ? { focus: focus.id } : {};
  const rawMinutes = query.get("minutes") ?? "";
  const minutes = Number(rawMinutes);
  if (/^\d{1,4}$/.test(rawMinutes) && minutes >= 1 && minutes <= 1440) args.maxMinutes = minutes;
  if (reading && reader.recommend({ ...args, readingId: reading.id }).article) args.readingId = reading.id;
  return args;
}

function restrictSourceLink(event) {
  const anchor = event.target.closest?.("a[href]");
  if (!anchor) return;
  if (!event.isTrusted || !sourceUrls.has(anchor.href)) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}

frame.addEventListener("load", () => {
  const page = frame.contentDocument;
  if (!page?.body || page.location.pathname !== "/try/card") return;
  // Native links keep the original gesture on mobile. The widget adds
  // noopener/noreferrer; the sample can open only its own published sources.
  page.addEventListener("click", restrictSourceLink, true);
  page.addEventListener("auxclick", restrictSourceLink, true);
  observer?.disconnect();
  observer = new ResizeObserver(() => {
    frame.style.height = Math.ceil(page.body.getBoundingClientRect().height) + "px";
  });
  observer.observe(page.body);
});

function send(message) {
  frame.contentWindow.postMessage({ jsonrpc: "2.0", ...message }, location.origin);
}

function toolResult(select, args) {
  return { content: [], structuredContent: select(args) };
}

window.addEventListener("message", event => {
  const request = event.data;
  if (event.origin !== location.origin || event.source !== frame.contentWindow || request?.jsonrpc !== "2.0") return;
  const { id, method, params } = request;
  if (method === "ui/initialize") {
    send({ id, result: {
      protocolVersion: params.protocolVersion,
      hostInfo: { name: "JustRead web", version: "1" },
      hostContext: { theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light" },
      hostCapabilities: { serverTools: {} }
    } });
  } else if (method === "ui/notifications/initialized") {
    const args = initialReading(new URLSearchParams(location.search));
    send({ method: "ui/notifications/tool-input", params: { arguments: args } });
    send({ method: "ui/notifications/tool-result", params: toolResult(reader.recommend, args) });
  } else if (method === "tools/call" && tools.has(params?.name)) {
    try { send({ id, result: toolResult(tools.get(params.name), params.arguments ?? {}) }); }
    catch { send({ id, error: { code: -32602, message: "Invalid reading request." } }); }
  } else if (id !== undefined) {
    send({ id, error: { code: -32601, message: "This host does not support that method." } });
  }
});
// Mount only after the bridge listener is ready.
frame.src = "/try/card";
