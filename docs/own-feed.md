# Run your own feed

A Worker with an access key is one reader's own JustRead. It keeps the readings an agent adds and remembers what you have seen. Your phone and your computer open the same feed, newest first.

## Deploy

```sh
npm ci
npx wrangler login
npm run deploy
npx wrangler secret put ACCESS_KEY
```

When Wrangler asks for the key, paste a long random string such as the output of `openssl rand -hex 24`. The first deploy creates the `SHELF` storage in your Cloudflare account. If Wrangler asks for its ID instead, run `npx wrangler kv namespace create SHELF` and add the ID it prints to `wrangler.jsonc`.

## Connect

Your address is the one Wrangler printed, followed by `/mcp/` and your key:

```
https://justread.<your-subdomain>.workers.dev/mcp/<your key>
```

On Claude web, open **Customize → Connectors**, add a custom web connector named **JustRead**, paste the address and choose **No sign-in**. [Claude connectors](https://claude.ai/customize/connectors)

Team and Enterprise workspaces let only an owner add connectors, and a connector an owner adds is offered to every member. To keep the feed yours there, use the desktop extension instead: build it with `npm run package:desktop`, install `dist/justread.mcpb` and paste the same address into **Your feed address** in its settings. Claude Desktop then opens your feed, and agents working through that computer can add to it. Phones need a connector.

The key is the only lock. Anyone who has the address can read your feed and add to it, so keep it out of screenshots. To replace it, run `npx wrangler secret put ACCESS_KEY` again and update the connector.

## Let an agent fill it

Ask Claude to set up a scheduled task, twice a day, with this prompt:

> Curate my JustRead feed. Call `curation_brief` first. Then find what was published since the last run on my focuses, read the originals, and add at most six entries with `add_readings`. Prefer shorts. If nothing is good enough, add nothing and say so.

`curation_brief` tells the agent what your focuses are, how to write an entry and which pages the catalogue already holds. `add_readings` checks every entry, skips duplicates and reports what it left out. Any agent with the connector can curate the same way, and so can you from a chat: **“Add this to JustRead: `<link>`.”**

## What counts as seen

A short is done when you reach the end of the page it is on. An article is done when you open its note or its original. Articles you have not opened stay in the feed, below newer readings.

## Your own focuses

Write a profile as in [Choose your focus buttons](personalize.md) and save it on the shelf:

```sh
npx wrangler kv key put profile --path profile.json --binding SHELF --remote
```

Readings an agent adds need a topic that one of your focuses shows.

## What is stored

Three values in your Cloudflare account: the readings agents added, the IDs of readings you have seen and your profile, if you saved one. Nothing is public without the key. The starter collection ships inside the Worker.
