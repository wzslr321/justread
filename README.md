# JustRead

Ask Claude for something to read. JustRead opens one card with a time estimate, a link to the original and buttons for your current interests. The starter collection has 19 Polish reading notes on agent evals and software factories. Most originals are in English.

<img src="preview.png" width="360" alt="A JustRead card with focus buttons, a short reading and its source.">

## Add to Claude Desktop

1. Download **`justread.mcpb`** from the [latest release](https://github.com/wzslr321/justread/releases/latest).
2. Open it in Claude Desktop and leave the optional profile blank. You can also install it from the [Extensions settings](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop).
3. In a chat, ask **“Use JustRead. I have two minutes. How does hardware affect agent evals?”**

Choose a focus to change topics, **Do 5 min** for a short piece or **Daj inną** for the next one. Your question and the interests in your profile guide the selection. [Set your own focuses and sources](docs/personalize.md)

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

For a local stdio client, run `npm run build` once and use `node server.mjs` as its command. The widget uses Preact and [Basecoat UI](https://basecoatui.com/) and ships inside the extension. `npm run eval` runs the recommendation checks against the starter collection.
