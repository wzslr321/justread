/**
 * A minimal MCP Apps host for working on the card without Claude.
 *
 *   ?theme=dark               dark palette (the default follows your system)
 *   ?bare                     send no palette or fonts, to see the card's own fallbacks
 *   ?query={"maxMinutes":2}   arguments of the tool call that opens the card
 *   ?slow                     answer the card's requests after a pause
 *   ?fail=2                   refuse the card's first two requests
 *   ?cancelled                cancel the tool call that opens the card
 *   ?tracks                   act like a server that remembers what the reader has seen
 *   ?lang=pl                  tell the card the reader's language (the default is your browser's)
 *
 * Everything the card asks the host to do is shown at the bottom of the page and kept in `window.hostLog`.
 */
import { AppBridge, PostMessageTransport, type McpUiStyles } from "@modelcontextprotocol/ext-apps/app-bridge";
import inter from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?inline";
import interExt from "@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2?inline";
import { FeedQuery } from "../src/contract.ts";
import { openLibrary, selectFeed } from "../src/library.ts";
import profile from "../profile.example.json";
import readings from "../readings.json";

const params = new URLSearchParams(location.search);
const systemTheme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
const theme = params.get("theme") === "dark" ? "dark" : params.get("theme") === "light" ? "light" : systemTheme;
const library = openLibrary(profile, readings);

// Close to Claude's palette. Real hosts send their own.
const palette = {
  light: {
    "--color-background-primary": "#faf9f5",
    "--color-background-secondary": "#f0eee6",
    "--color-background-inverse": "#141413",
    "--color-text-primary": "#141413",
    "--color-text-secondary": "#5e5d59",
    "--color-text-inverse": "#faf9f5",
    "--color-border-primary": "#1f1e1d26",
    "--color-ring-primary": "#5e5d59",
  },
  dark: {
    "--color-background-primary": "#262624",
    "--color-background-secondary": "#30302e",
    "--color-background-inverse": "#faf9f5",
    "--color-text-primary": "#faf9f5",
    "--color-text-secondary": "#c2c0b6",
    "--color-text-inverse": "#141413",
    "--color-border-primary": "#dedcd126",
    "--color-ring-primary": "#c2c0b6",
  },
}[theme];

// Inter stands in for the system sans a phone would use.
const face = (family: string, url: string, range = "") =>
  `@font-face{font-family:${family};font-weight:100 900;src:url(${url}) format("woff2");${range}}`;
const fonts = face("Inter", inter) + face("Inter", interExt, "unicode-range:U+0100-02BA,U+1E00-1E9F,U+2020,U+20A0-20AB");
const variables = { ...palette, "--font-sans": "Inter, system-ui, sans-serif" };

const hostLog: { event: string; detail: unknown }[] = [];
Object.assign(window, { hostLog });
const status = document.querySelector("output")!;
const record = (event: string) => async (detail: unknown) => {
  const { url, content } = detail as { url?: string; content?: { text?: string }[] };
  hostLog.push({ event, detail });
  status.textContent = `${event} → ${url ?? content?.[0]?.text?.replaceAll("\n", " · ")}`;
  return {};
};

const show = (args: unknown) => ({
  structuredContent: { ...selectFeed(library, FeedQuery.parse(args ?? {})), tracksSeen: params.has("tracks") },
  content: [],
});

const frame = document.querySelector("iframe")!;
document.documentElement.style.colorScheme = theme;
for (const [name, value] of Object.entries(variables)) document.documentElement.style.setProperty(name, value);
document.head.append(Object.assign(document.createElement("style"), { textContent: fonts }));

const styles = { variables: variables as McpUiStyles, css: { fonts } };
const bridge = new AppBridge(
  null,
  { name: "playground", version: "0.0.0" },
  { openLinks: {}, serverTools: {}, message: { text: {} }, updateModelContext: { text: {} } },
  { hostContext: { theme, locale: params.get("lang") ?? undefined, ...(params.has("bare") ? {} : { styles }) } },
);

let refusals = Number(params.get("fail") ?? 0);
bridge.oncalltool = async ({ name, arguments: args }) => {
  if (name === "mark_seen") {
    hostLog.push({ event: "seen", detail: args });
    return { content: [] };
  }
  hostLog.push({ event: "call", detail: args });
  if (params.has("slow")) await new Promise((done) => setTimeout(done, 600));
  if (refusals-- > 0) throw new Error("The playground refused this request.");
  return show(args);
};
bridge.onopenlink = record("open");
bridge.onmessage = record("message");
bridge.onupdatemodelcontext = record("context");
bridge.onsizechange = ({ height }) => height && (frame.style.height = `${height}px`);
bridge.oninitialized = () =>
  void (params.has("cancelled")
    ? bridge.sendToolCancelled({ reason: "The playground cancelled this call." })
    : bridge.sendToolResult(show(JSON.parse(params.get("query") ?? "{}"))));

frame.src = "card.html";
await bridge.connect(new PostMessageTransport(frame.contentWindow!, frame.contentWindow!));
