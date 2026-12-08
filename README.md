# JustRead

**A reading feed for Claude.** A minute to spare? Ask Claude for something worth reading.

https://github.com/user-attachments/assets/9b92a9ad-c098-443c-9cb1-52f01c8bcfc9

Your own Claude does the scrolling for you. It goes through arXiv, Hacker News and engineering blogs for the topics you follow and writes up what is worth your time.

- **Shorts** you read on the spot in under a minute, like a post.
- **Articles** with a note and a reading time, for when you have longer.
- **Nothing twice.** What you have read does not come back.
- **Self-filling.** When a topic runs low, Claude looks for more.

Made for the minutes you would otherwise spend on X or Reddit.

## Set it up

You need [Claude Desktop](https://claude.com/download), Node.js 22.12 or newer and a free [Cloudflare](https://dash.cloudflare.com/sign-up) account.

### 1. Deploy your Worker

The Worker is a small server that keeps your feed and hands it to Claude. It runs in your own Cloudflare account, on the free plan.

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

Open your Worker's address with `/new` at the end, for example `https://justread.<your-subdomain>.workers.dev/new`, and press **Start a new feed**. Copy the address it shows. It appears only once and works like a password.

### 3. Install the extension

```sh
npm run package:desktop
```

Double-click `dist/justread.mcpb` and press **Install** in Claude Desktop.

### 4. Paste your feed's address

In Claude Desktop open **Settings → Desktop app → Extensions → Manage**, then **Configure** next to JustRead. Paste the address from step 2 into **Your feed address** and save.

### 5. Tell Claude what you follow

In a new chat:

> Use JustRead. Set my focuses to Rust compilers and distributed databases, then curate my feed: find what is new on them and add the best of it.

Claude asks before it uses each JustRead tool. Choose **Always allow** to stop the questions.

That is all. From now on, ask **“Show me something to read from JustRead”** whenever you have a minute.

## Use it on your phone

The extension works only on your computer. Everywhere else Claude reaches the same Worker through a connector.

1. On [claude.ai](https://claude.ai) open **Customize → Connectors → Add → Add custom connector**. Name it JustRead and paste your Worker's address with `/mcp` at the end.
2. Press **Connect**, choose **Open my feed** and paste your feed's key: the part of your feed's address after `/mcp/`.
3. Ask for something to read in the Claude app on your phone.

The connector works on your computer too, so after this you can do without the extension. On Team and Enterprise plans only an owner can add a connector, which is why the setup starts with the extension.

## Where your feed lives

Your feed lives on a server and not in a file on your computer, so that one feed opens everywhere you use Claude: through the extension on your computer, through a connector on your phone.

- **In your own Cloudflare account**, on the Worker you deployed. Nobody else runs it.
- **What it keeps:** your focuses, the entries Claude added and which ones you have read. Your chats and files never go there.
- **Who can open it:** anyone who has your feed's address. Keep it to yourself.
- **Where new entries come from:** only from your own Claude. It adds them when you ask, when a focus runs low, and when it reads something that fits while working with you.

## More

- [One Worker for a whole team, and how feeds and keys work](docs/own-feed.md)
- [Read from files on your computer instead of a Worker](docs/personalize.md)
- [How it works and how to develop it](docs/develop.md)

Version 0.0.0, a pilot. The card speaks English and Polish and follows the language of your Claude. A feed also carries a small starter collection on agent evals and software factories, in Polish for now. MIT licensed.
