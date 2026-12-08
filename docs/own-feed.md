# Your Worker and your feed

A JustRead Worker holds one reader's feed: your focuses, the readings an agent adds for you and a memory of what you have seen. Your computer and your phone open the same feed, newest first.

## Deploy

```sh
npm ci
npx wrangler login
npm run deploy
```

The first deploy creates two stores in your Cloudflare account: `SHELF` for the feed and `OAUTH_KV` for connections. If Wrangler asks for their IDs instead, create each with `npx wrangler kv namespace create <name>` and add the ID it prints to `wrangler.jsonc`.

## Start your feed

Open `/new` on your Worker and press **Start a new feed**. The page shows your feed's address, once:

```
https://justread.<your-subdomain>.workers.dev/mcp/<key>
```

The last part is the feed's key. Nobody signs in: the key is the feed's only lock, and the Worker stores only a digest of it. Keep the address out of screenshots, because whoever has it can read the feed and add to it.

**One Worker, one feed.** Once yours exists, `/new` is closed and nobody can start another on your Worker. Cloudflare's store can take up to a minute to settle, so the door closes within that minute. One Worker for a whole team, with a feed for each person, is planned for when JustRead is added as a connector.

To choose the key yourself, skip `/new`: run `npx wrangler secret put ACCESS_KEY` and paste a long random string such as the output of `openssl rand -hex 32`. Your feed's address then ends with that key.

Lost the address? It cannot be shown again. Start over: in the Cloudflare dashboard, delete every key that begins with `feed:` from the `SHELF` store, then open `/new`. The old feed's entries go with them.

## Open it

- **Claude Desktop, with the extension.** Install `justread.mcpb` and paste the feed's address into **Your feed address** in the extension's settings.
- **Everywhere, with a connector.** On claude.ai or in Claude Desktop open **Customize → Connectors**, click **+ Add**, then **Add custom connector**, and enter your Worker's address followed by `/mcp`. When you connect, JustRead asks for your feed's key. On a Worker that has no feed yet it offers to start one and shows the key once. On Team and Enterprise plans only an owner can add a connector.
- **Scripts and command-line agents.** Give them the feed's address.

## Your focuses

The first time you ask for something to read, Claude chooses two or three focuses from what it knows about you and tells you what it chose. To change them, say what you want:

> Use JustRead. Set my focuses to agent evals and Rust compilers. For agent evals I care about how results are verified.

Each focus becomes a button in the feed, and its description tells a curating agent what to look for. [The profile format](personalize.md) says what a focus can hold.

## How the feed fills

Your own Claude fills the feed as you use it, in three ways.

- **When you open it.** If few unread shorts are left in the focus, Claude shows the card and then finds new readings for next time.
- **While it works with you.** In any chat where JustRead is connected, Claude is asked to add a source it has read when the source fits one of your focuses.
- **When you ask.** **“Curate my JustRead feed”** or **“Add this to JustRead: `<link>`.”**

Claude asks before it adds anything, until you choose **Always allow** for the tool.

To fill the feed on a clock instead, ask Claude for a scheduled task, twice a day, with this prompt:

> Curate my JustRead feed. Call `curation_brief` first. Then find what was published since the last run on my focuses, read the originals, and add at most six entries with `add_readings`. Prefer shorts. If nothing is good enough, add nothing and say so.

`curation_brief` tells the agent what your focuses are, how to write an entry and which pages the catalogue already holds. `add_readings` checks every entry, skips duplicates and reports what it left out.

A scheduled task that curates through the extension runs through that computer, so the computer has to be on.

## What counts as seen

A short is done when you reach the end of the page it is on. An article is done when you open its note or its original. Articles you have not opened stay in the feed, below newer readings.

## What is stored

Three values in your Cloudflare account: the readings agents added, the IDs of readings you have seen and your focuses. Connections are stored as hashes. The starter collection ships inside the Worker.
