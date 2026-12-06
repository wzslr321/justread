# Share a reader with your team

Deploy the included Cloudflare Worker once. Colleagues can open a reading on their phone immediately or add the same collection to their chat. Anyone with its URL can read the entire bundled collection. Keep private profiles and personal collections in the [desktop extension](personalize.md).

## Deploy

Use a Cloudflare account and run these commands from the project directory.

```sh
npm ci
npx wrangler login
npm run deploy
```

Wrangler prints an HTTPS address ending in `workers.dev`. Open it and choose **Try a reading**. To preview locally first, run `npm run preview:worker`. [Cloudflare’s CLI guide](https://developers.cloudflare.com/workers/get-started/guide/)

| Share this path on your deployed site | What the recipient gets |
| --- | --- |
| `/` | Setup page with the connector URL and a link to the browser reader |
| `/try?reading=infra-noise` | A one-minute card about hardware and benchmark scores |
| `/mcp` | Endpoint for a chat client |

To change the team edition, edit `readings.json` and `profile.example.json`, then deploy again. The Worker serves the same catalogue to everyone. Each reader’s saved list stays with their host.

## Connect a chat

- **Claude, including mobile.** On the web, open **Customize → Connectors**, add a custom web connector, paste the HTTPS `/mcp` URL, and choose **No sign-in**. Use the same Claude account on your phone. Team and Enterprise workspaces can require an owner to add the connector first. [Claude connector settings](https://claude.ai/customize/connectors) · [Claude setup guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
- **ChatGPT.** On ChatGPT web, open **Plugins → Add custom MCP server**, paste the HTTPS `/mcp` URL and select no authentication. Availability depends on plan and workspace permissions. Select JustRead in the chat and ask for a reading. [ChatGPT setup and availability](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

For colleagues who only use Claude Desktop, share the [desktop extension release](https://github.com/wzslr321/justread/releases/latest). Each installation can load a different collection.
