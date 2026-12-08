# JustRead

A reading feed that lives in your Claude chats. An agent goes through arXiv, Hacker News and engineering blogs for you, keeps what matches your interests and writes it up. When you have a minute you open the feed and read, instead of scrolling X or Reddit.

<img src="preview.png" width="360" alt="JustRead in a chat: focus buttons, time limits, a short to read on the spot and an article with its reading time.">

The feed has two kinds of entries. A **short** is a note you read on the spot in under a minute, the way you read a post. An **article** shows how long the original takes and which question it answers. Tap it for the note, then open the original or talk it over with Claude. What you have read does not come back.

JustRead is an [MCP App](https://github.com/modelcontextprotocol/ext-apps): a small server, plus a card that Claude draws in the chat. This is version 0.0.0, a pilot. The card and the starter notes are in Polish for now.

## Try it

You need Claude Desktop.

1. Download `justread.mcpb` from the [latest release](https://github.com/wzslr321/justread/releases/latest) and open it in Claude Desktop.
2. Ask in a chat: **“Use JustRead and show me something to read.”**

You see the starter collection: 19 notes on agent evals and software factories. Tap a focus to switch topics, or **do 1 min** to keep to shorts. In this mode nothing new arrives and nothing is remembered. For that you need a feed of your own.

## Get a feed of your own

A feed lives on a small Cloudflare Worker. One Worker serves everyone who uses it, and each reader has their own focuses, readings and reading history.

1. Open `/new` on a JustRead Worker, your own or one a colleague runs, and press **Start a new feed**. Copy the address it shows.
2. In Claude Desktop, open the JustRead extension's settings and paste the address into **Your feed address**.
3. Tell Claude what you read: **“Use JustRead. Set my focuses to agent evals and Rust compilers.”**
4. Let an agent fill it: **“Curate my JustRead feed. Call `curation_brief`, find what is new on my focuses, read the originals and add the best of it.”** As a scheduled task, twice a day, this keeps the feed fresh without you.

On a phone, Claude reaches the same feed through a connector instead of the extension. [Run a Worker, connect a phone, set up curation](docs/own-feed.md)

## How it works

- **Choosing.** For an open request the feed shows the newest readings in your focus. For a specific question Claude first lists the focus with `browse_readings`, then opens the card with its picks on top.
- **Curating.** `curation_brief` tells an agent who you are, how to write an entry and what the catalogue already holds. `add_readings` checks each entry and skips duplicates. The agent reads every original before it writes about it.
- **Remembering.** A short counts as read when you reach the end of the page it is on, an article when you open its note or its original.
- **Storing.** A feed is opened by its key. The Worker keeps a digest of the key, and under it your focuses, the added readings and the IDs of what you have read.

Without a Worker, the extension can also read a profile and a catalogue from files on your computer. [Use local files](docs/personalize.md)

## Develop

With Node.js 22.12+ and npm:

```sh
npm ci
npx playwright install chromium
npm test
npm run dev
```

`npm run dev` serves a playground at `http://localhost:5199`: a small MCP Apps host that loads the card the way Claude does and shows what the card asks of it. Add `?theme=dark`, `?slow`, `?fail=1` or `?tracks` to the address to see those states. `npm run package:desktop` builds the extension and `npm run deploy` deploys the Worker.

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
