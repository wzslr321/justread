# Share a collection

One person with a Cloudflare account deploys the MCP server from a checkout. Everyone who connects to this URL can read the bundled collection, and nobody can change it. Choose readings that you can share. For a private feed that an agent keeps fresh, [run your own](own-feed.md) instead.

```sh
npm ci
npx wrangler login
npm run deploy
```

1. Copy the HTTPS address printed by Wrangler and append `/mcp`.
2. On Claude web, open **Customize → Connectors**, add a custom web connector named **JustRead**, paste the URL and choose **No sign-in**. Team workspaces may require an owner to add it. [Claude connectors](https://claude.ai/customize/connectors)
3. Open the same account and workspace on your phone. Ask **“Use JustRead and give me a two-minute read.”**

To change what the team reads, edit `readings.json` and `profile.example.json`, then deploy again. For local testing, `npm run preview:worker` starts the same `/mcp` endpoint on your machine.

The endpoint speaks the standard MCP Apps protocol. In ChatGPT workspaces that allow custom MCP servers, use the same URL with no authentication. Claude is the primary client for the pilot. [ChatGPT setup and availability](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
