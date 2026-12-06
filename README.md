# JustRead

Ask your chat for a reading that fits the question on your mind and the time you have. A two-minute break might get you a short note on why hardware changes an agent’s benchmark score. With more time, you could read Notion’s account of building a software factory.

JustRead is an MCP App for Claude and compatible ChatGPT workspaces. The starter collection covers agent evals and software factories. The cards and controls are in Polish, and most originals are in English.

## Install in Claude Desktop

Claude Desktop for macOS and Windows includes the Node.js runtime the extension uses. [MCP bundle guide](https://github.com/modelcontextprotocol/mcpb#language-choice-recommendation)

1. Download **`justread.mcpb`** from the [latest release](https://github.com/wzslr321/justread/releases/latest).
2. In Claude Desktop, open **Settings → Desktop app → Extensions → Manage → Advanced settings → Install Extension**. Select the file and leave **Configuration file** blank to use the starter collection. [Claude’s installation guide](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop)
3. In a new chat, ask **“Use JustRead. I have two minutes. How can hardware affect an agent eval?”** Tap a focus to switch topics or save the card with **Na później**. The shelf shows how long your host will keep it.

<img src="preview.png" width="370" alt="A Polish reading card with a time estimate, two focus buttons and a link to the original.">

## Try it in a browser

In the project directory, run these commands with Node.js 22.12 or newer and npm.

```sh
npm ci
npm run demo
```

Open [the local reader](http://127.0.0.1:8787/try). The browser demo uses the bundled collection and needs no account or model key. For **Claude on mobile, ChatGPT, or a team**, deploy the included Worker and share its setup URL. [Hosting and chat connections](docs/sharing.md)

## Make it yours

- **Choose the focus buttons.** Give each a question such as “When does an automated grader disagree with a human?” Load the profile from a file or a command you already use. [Personal profiles](docs/personalize.md)
- **Bring your own reading.** Import RSS subscriptions or save a single paper, Reddit thread or post. Review candidates before adding them to the collection. [Sources and review](docs/sources.md)
- **Curate with an assistant.** Give your agent a focus and a limit of two picks. It can read originals and prepare a personal collection in the checkout. [Curation prompt](docs/curate-with-your-assistant.md)

## Development

```sh
npm ci
npx playwright install chromium
npm test
npm run eval
```

`npm test` builds the widget and runs the server and browser tests. `npm run eval` compares the first recommendation with the expected reading for eight [sample requests](scripts/fixtures/reading-intents.json). `npm run stdio` serves local MCP clients and `npm start` serves MCP over HTTP on loopback. `npm run package:desktop` builds `dist/justread.mcpb` using `zip` on macOS and Linux or `tar.exe` on Windows.

CI checks pushes and pull requests. To cut a release, push a `vX.Y.Z` tag matching `package.json`. GitHub Actions builds and tests the extension, then creates the release with `justread.mcpb` and `SHA256SUMS`.
