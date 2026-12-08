# JustRead

Ask Claude for something to read and scroll through picks in the chat. A short is there to read on the spot, in well under a minute, the way you read a post. An article shows how long it takes and which question it answers. Tap it to read the note, then open the original or talk it over with Claude. The starter collection has 8 shorts and 11 articles in Polish on agent evals and software factories. Most originals are in English.

JustRead is a private pilot. The first public release will be `0.1.0`, after repository cleanup and maintainer approval.

<img src="preview.png" width="360" alt="JustRead in a chat: focus buttons, time limits, a short to read on the spot and an article with its reading time.">

## Add to Claude Desktop

1. Download and unzip the **desktop** artifact from the [latest successful build on main](https://github.com/wzslr321/justread/actions/workflows/ci.yml?query=branch%3Amain+is%3Asuccess). To build locally, run `npm ci` and `npm run package:desktop` to create `dist/justread.mcpb`.
2. Open **`justread.mcpb`** in Claude Desktop and leave the optional profile blank. You can also install it from the [Extensions settings](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop).
3. In a chat, ask **“Use JustRead. I have two minutes. How does hardware affect agent evals?”**

The feed opens with three readings and loads more as you scroll. Tap a focus to switch topics, or **do 1 min** to keep to shorts. Tap an article to open its note. Under a short or an open note, **Otwórz oryginał** opens the source and **Omów w czacie** asks Claude about it.

For an open request the feed follows your profile. For a specific question, Claude reads the list of readings in the focus, along with what your profile says you want from it, and puts its picks first. [Set your own focuses and sources](docs/personalize.md)

## Use it on your phone

Claude on mobile connects to an HTTPS MCP server, and the included Cloudflare Worker is one. It runs in two ways.

- **Your own feed.** With an access key, the Worker keeps one reader's shelf. An agent adds readings on a schedule, the feed opens with the newest ones and what you have seen does not come back. [Run your own feed](docs/own-feed.md)
- **A shared collection.** Without a key, anyone with the `/mcp` URL can read the collection you deploy, and nobody can change it. [Share a collection](docs/sharing.md)

Personal files and SSH providers work in the desktop extension.

## Develop

With Node.js 22.12+ and npm installed, run:

```sh
npm ci
npx playwright install chromium
npm test
npm run dev
```

`npm run dev` builds the card and serves a playground at `http://localhost:5199`: a small MCP Apps host that loads the card the way Claude does and shows what the card asks of it. Add `?theme=dark`, `?slow` or `?fail=1` to the address to see those states. `npm run package:desktop` builds the extension.

| Path | What it holds |
| --- | --- |
| `src/contract.ts` | The shapes the server, the card and the tests share: a reading, a query, a feed. |
| `src/library.ts` | The profile and catalogue formats, and the rules that pick and order readings. |
| `src/config.ts` | Loads a personal profile or catalogue from a file or a command. |
| `src/shelf.ts` | A reader's own shelf in a key-value store: readings an agent added and what the reader has seen. |
| `src/curation.ts` | The brief an agent reads before it adds readings. |
| `src/server.ts` | The MCP server. `show_readings` opens the card and `browse_readings` lists a focus for the model. With a shelf, `curation_brief` and `add_readings` let an agent fill the feed. |
| `src/stdio.ts`, `src/worker.ts` | The entry points for Claude Desktop and for Cloudflare. |
| `src/relay.ts` | Lets the desktop extension open a feed that lives on a Worker. |
| `widget/` | The card. `feed.tsx` draws it, `use-feed.ts` talks to the host, `theme.css` maps the host's colours onto [shadcn/ui](https://ui.shadcn.com) tokens. |
| `dev/` | The playground. |

Everything is strict TypeScript. The card uses shadcn/ui components on Tailwind CSS and takes its colours and fonts from the host. For a local stdio client, run `npm run build`, then start Node with `--import tsx src/stdio.ts` from the project directory.
