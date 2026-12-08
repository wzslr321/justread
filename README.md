# JustRead

![The JustRead feed in a Claude chat: a 25-second note on a new paper, then a 16-minute article](docs/hero.png)

**A reading feed for Claude.** A minute to spare? Ask for something worth reading.

Your own Claude does the scrolling for you. It goes through arXiv, Hacker News and engineering blogs for the topics you follow and writes up what is worth your time.

- **Shorts** you read on the spot in under a minute, like a post.
- **Articles** with a note and a reading time, for when you have longer.
- **Nothing twice.** What you have read does not come back.
- **Refills itself.** When you open the feed and a topic is running low, it asks Claude to find more.

Made for the minutes you would otherwise spend on X or Reddit. JustRead is an [MCP App](https://modelcontextprotocol.io/extensions/apps/overview): the feed opens inside the chat as a real interface you scroll and tap, not a wall of text.

**Watch the setup and a first read (80-second video):**

https://github.com/user-attachments/assets/8c3501b5-9746-4259-9a04-743c5bb58e06

## Set it up

You need [Claude Desktop](https://claude.com/download), Node.js 22.12 or newer and a free [Cloudflare](https://dash.cloudflare.com/sign-up) account.

### 1. Deploy your Worker

The Worker is a small server that keeps your feed and hands it to Claude. Your feed lives there, and not on your laptop, so that the same feed opens on your computer and your phone. It runs in your own Cloudflare account, on the free plan.

```sh
git clone https://github.com/wzslr321/justread.git
cd justread
npm ci
npx wrangler login
npm run deploy
```

`wrangler login` opens Cloudflare in your browser. On a new account the deploy asks you to pick a `workers.dev` subdomain. When it finishes it prints your Worker's address:

```
https://justread.<your-subdomain>.workers.dev
```

### 2. Start your feed

Open your Worker's address with `/new` at the end and press **Start a new feed**. A new subdomain can take a few minutes to start answering.

The page shows your feed's address: the Worker's address, then `/mcp/` and a long key.

```
https://justread.<your-subdomain>.workers.dev/mcp/<key>
```

Save it in your password manager. It appears only once, it works like a password, and you need it again to add your phone. [Lost it?](docs/own-feed.md#start-your-feed)

### 3. Install the extension

Download [justread.mcpb](https://github.com/wzslr321/justread/releases/latest/download/justread.mcpb), open it and press **Install** in Claude Desktop.

To build it yourself instead, run `npm run package:desktop` and open `dist/justread.mcpb`.

### 4. Paste your feed's address

In Claude Desktop open **Settings → Desktop app → Extensions → Manage**, then **Configure** next to JustRead. Paste the address from step 2 into **Your feed address** and save.

### 5. Tell Claude what you follow

A focus is a topic you follow, and each one becomes a button in your feed. In a new chat, with web search on:

> Use JustRead. Set my focuses to Rust compilers and distributed databases, then curate my feed: find what is new on them and add the best of it.

Claude asks before it uses each JustRead tool. Choose **Always allow** to stop the questions. If it says it cannot set focuses, the address did not save: repeat step 4.

That is all. From now on, ask **“Show me something to read from JustRead”** whenever you have a minute.

## Use it on your phone

The extension works only in Claude Desktop. Everywhere else, Claude reaches the same Worker through a connector.

1. On claude.ai or in Claude Desktop open **Customize → Connectors**, click **+ Add**, then **Add custom connector**, and enter your Worker's address with `/mcp` at the end.
2. Connect it. JustRead asks for your feed's key: the part of your feed's address after `/mcp/`.
3. Ask for something to read in the Claude app on your phone.

A connector works on your computer too. Once you have one, remove the extension, or Claude Desktop sees JustRead twice.

On Team and Enterprise plans only an owner can add a connector. There the phone has to wait for the team connector under [What's next](#whats-next).

## Where your feed lives, and why

Claude on your phone cannot read a file on your laptop. A connector, which is what brings a tool to Claude on every device, talks to a server on the internet. So your feed lives on one: the Worker you deployed. Two ways in, one Worker: the extension (Claude Desktop only, no admin needed) and the connector (every device).

- **In your own Cloudflare account.** Nobody else runs it, and the free plan is enough.
- **One Worker, one feed.** Once your feed exists, nobody can start another on your Worker.
- **What it keeps:** your focuses, the entries Claude added and which ones you have read. Your chats and files never go there.
- **Who can open it:** whoever has your feed's address. Keep it to yourself.
- **Where new entries come from:** your own Claude. It adds them when you ask and when a focus runs low, and it is asked to add what fits from anything it reads while working with you.

## What's next

JustRead is a pilot, and a case study in what an MCP App can be.

- **X as a source**, so the posts worth reading arrive without the timeline.
- **A connector a team adds once**, with a feed for each person.

Ideas and complaints are welcome in the [issues](https://github.com/wzslr321/justread/issues).

## More

- [Your Worker and your feed: keys, how the feed fills, what is stored](docs/own-feed.md)
- [Read from files on your computer instead of a Worker](docs/personalize.md)
- [How it works and how to develop it](docs/develop.md)

The interface speaks English and Polish and follows the language of your Claude. A new feed starts with a small collection on agent evals and software factories, in Polish for now. MIT licensed.
