# How it works and how to develop it

JustRead is an [MCP App](https://github.com/modelcontextprotocol/ext-apps): a small server, plus a card that Claude draws in the chat.

- **Choosing.** For an open request the feed shows the newest readings in your focus. For a specific question Claude first lists the focus with `browse_readings`, then opens the card with its picks on top.
- **Curating.** The server's instructions ask the model to add fitting sources as it works, and `show_readings` tells it when a focus is running low on shorts. `curation_brief` tells it who you are, how to write an entry and what the catalogue already holds. `add_readings` checks each entry and skips duplicates.
- **Remembering.** A short counts as read when you reach the end of the page it is on, an article when you open its note or its original.
- **Storing.** A feed is opened by its key. The Worker keeps a digest of the key, and under it your focuses, the added readings and the IDs of what you have read.

## Run it locally

With Node.js 22.12+ and npm:

```sh
npm ci
npx playwright install chromium
npm test
npm run dev
```

`npm run dev` serves a playground at `http://localhost:5199`: a small MCP Apps host that loads the card the way Claude does and shows what the card asks of it. Add `?theme=dark`, `?slow`, `?fail=1` or `?tracks` to the address to see those states. `npm run package:desktop` builds the extension and `npm run deploy` deploys the Worker.

## Where things are

| Path | What it holds |
| --- | --- |
| `src/contract.ts` | The shapes the server, the card and the tests share: a reading, a query, a feed. |
| `src/library.ts` | The profile and catalogue formats, and the rules that pick and order readings. |
| `src/server.ts` | The MCP server and its tools. |
| `src/shelf.ts` | One reader's shelf in a key-value store: focuses, added readings, what was read. |
| `src/curation.ts` | The brief an agent reads before it adds readings. |
| `src/worker.ts`, `src/connect.ts` | The Cloudflare entry point, and the pages where a reader starts or opens a feed. |
| `src/stdio.ts`, `src/relay.ts`, `src/config.ts` | The Claude Desktop entry point. It relays to a feed on a Worker, or reads local files. |
| `widget/` | The card. `feed.tsx` draws it, `use-feed.ts` talks to the host, `theme.css` maps the host's colours onto [shadcn/ui](https://ui.shadcn.com) tokens. |
| `dev/` | The playground. |

Everything is strict TypeScript. The card uses shadcn/ui components on Tailwind CSS and takes its colours and fonts from the host.
