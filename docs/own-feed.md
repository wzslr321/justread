# Run JustRead for yourself or your team

Deploy the Worker once. Everyone who connects to it gets a feed of their own: their focuses, the readings an agent adds for them and a memory of what they have seen. Phones and computers open the same feed, newest first.

## Deploy

```sh
npm ci
npx wrangler login
npm run deploy
```

The first deploy creates two stores in your Cloudflare account: `SHELF` for the feeds and `OAUTH_KV` for connections. If Wrangler asks for their IDs instead, create each with `npx wrangler kv namespace create <name>` and add the ID it prints to `wrangler.jsonc`.

## Connect

Your address is the one Wrangler printed, followed by `/mcp`:

```
https://justread.<your-subdomain>.workers.dev/mcp
```

On Claude web, open **Customize → Connectors**, add a custom web connector named **JustRead** and paste the address. On Team and Enterprise plans an owner adds it once under **Organization settings → Connectors**, and every member then connects for themselves. [Claude connectors](https://claude.ai/customize/connectors)

Connecting opens a page with two choices. **Start a new feed** gives you an empty feed over the starter collection and shows its key once. **Open my feed** takes the key of a feed you already have, so the same feed follows you to another account.

Nobody signs in. A feed's key is its only lock, and the server stores only a digest of it. Anyone who can reach the address can start a feed, so share it with people you would give one to.

## Your focuses

The first time you ask for something to read, Claude chooses two or three focuses from what it knows about you and tells you what it chose. To change them, say what you want:

> Use JustRead. Set my focuses to agent evals and Rust compilers. For agent evals I care about how results are verified.

Each focus becomes a button in the feed, and its description tells a curating agent what to look for. [The profile format](personalize.md) says what a focus can hold.

## How the feed fills

Your own Claude fills the feed as you use it, in three ways.

- **When you open it.** If few unread shorts are left in the focus, Claude shows the card and then finds new readings for next time.
- **While it works with you.** In any chat where JustRead is connected, Claude adds a source it has read when the source fits one of your focuses.
- **When you ask.** **“Curate my JustRead feed”** or **“Add this to JustRead: `<link>`.”**

Claude asks before it adds anything, until you choose **Always allow** for the tool.

To fill the feed on a clock instead, ask Claude for a scheduled task, twice a day, with this prompt:

> Curate my JustRead feed. Call `curation_brief` first. Then find what was published since the last run on my focuses, read the originals, and add at most six entries with `add_readings`. Prefer shorts. If nothing is good enough, add nothing and say so.

`curation_brief` tells the agent what your focuses are, how to write an entry and which pages the catalogue already holds. `add_readings` checks every entry, skips duplicates and reports what it left out.

## What counts as seen

A short is done when you reach the end of the page it is on. An article is done when you open its note or its original. Articles you have not opened stay in the feed, below newer readings.

## Open a feed without a connector

Some clients cannot show the connect page: the desktop extension, scripts, command-line agents. Give them the address with the feed's key at the end:

```
https://justread.<your-subdomain>.workers.dev/mcp/<key>
```

Opening `/new` on the Worker starts a feed and shows this address, so a reader without a connector needs nothing else. In Claude Desktop, install `justread.mcpb` and paste the address into **Your feed address** in the extension's settings. Keep the address out of screenshots: whoever has it can read the feed and add to it.

A scheduled task that curates through the extension runs through that computer, so the computer has to be on.

To choose a key yourself instead of taking a generated one, run `npx wrangler secret put ACCESS_KEY` and paste a long random string such as the output of `openssl rand -hex 24`. That key always opens a feed.

## What is stored

For each feed, three values in your Cloudflare account: the readings agents added, the IDs of readings its reader has seen and their focuses. Connections are stored as hashes. The starter collection ships inside the Worker.
