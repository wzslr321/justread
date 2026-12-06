# JustRead

Ask Claude for something to read and scroll through a few picks in the chat. Each one has a time estimate, a short description and a link to the original. The starter collection has 19 Polish reading notes on agent evals and software factories. Most originals are in English.

<img src="preview.png" width="360" alt="JustRead showing focus buttons above a scrollable list of readings.">

## Add to Claude Desktop

1. Download **`justread.mcpb`** from the [latest release](https://github.com/wzslr321/justread/releases/latest).
2. Open it in Claude Desktop and leave the optional profile blank. You can also install it from the [Extensions settings](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop).
3. In a chat, ask **“Use JustRead. I have two minutes. How does hardware affect agent evals?”**

Start with up to three picks. Scroll down for the next three, or select **Pokaż więcej**. Tap a focus to switch topics or **Do 5 min** for shorter reads. Your question and the interests in your profile guide the selection. [Set your own focuses and sources](docs/personalize.md)

## Use it on your phone

Claude on mobile connects to an HTTPS MCP server. You can host the included Worker once and share its `/mcp` URL with your team. The Worker serves the collection you deploy. Personal files and SSH providers work in the desktop extension. [Set up a remote connector](docs/sharing.md)

## Develop

With Node.js 22.12+ and npm installed, run:

```sh
npm ci
npx playwright install chromium
npm test
npm run package:desktop
```

The app, MCP server and tests use strict TypeScript. The card is built with [Radix Themes](https://www.radix-ui.com/themes) and bundled into the desktop extension. `npm run typecheck` checks the whole project. `npm run eval` runs the recommendation checks against the starter collection.

For a local stdio client, run `npm run build`, then configure Node with `--import tsx` and the path to `server.ts`, using the project directory as the working directory. The desktop extension includes the compiled server.
