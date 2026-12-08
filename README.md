# JustRead

A reading feed inside your Claude chats. An agent goes through arXiv, Hacker News and engineering blogs for you, keeps what matches your interests and writes it up. When you have a minute you open the feed and read, instead of scrolling X or Reddit.

<img src="preview.png" width="360" alt="JustRead in a chat: focus buttons, time limits, a short to read on the spot and an article with its reading time.">

A short is a note you read on the spot, like a post. An article comes with a note and its reading time. What you have read does not come back.

## Set it up

You need Claude Desktop.

1. Download `justread.mcpb` from the [latest release](https://github.com/wzslr321/justread/releases/latest) and open it in Claude Desktop.
2. Open `/new` on a JustRead Worker and press **Start a new feed**. Copy the address it shows. Use a Worker someone shares with you, or [run your own](docs/own-feed.md) in three commands.
3. Paste the address into **Your feed address** in the extension's settings.
4. In a chat, say what you read and ask for the first batch: **“Use JustRead. Set my focuses to agent evals and Rust compilers, then curate my feed: find what is new on them and add the best of it.”**

Then ask **“Show me something to read from JustRead”** whenever you have a minute. The feed refills itself as you use it.

To look before you set anything up, do step 1 alone. You get a starter collection of 19 notes.

## Where your feed lives

- **The Worker** is a small program on Cloudflare's free plan. It stores feeds and hands them to Claude. One Worker serves many readers.
- **What it stores** for your feed: your focuses, the entries an agent added and which entries you have read. Your chats and files never go there.
- **Who can see it:** anyone who has your feed's address, and the person who runs the Worker. The address works like a password, so keep it to yourself.
- **How it updates:** your own Claude fills it as you use it. When you open the feed and few unread shorts are left, Claude finds new ones after showing the card. While it works with you on anything else, it adds sources that fit your focuses. You can also ask it to curate, or schedule that.

## More

- [Run your own Worker, use it on a phone, share it with a team](docs/own-feed.md)
- [Read from files on your computer instead](docs/personalize.md)
- [How it works and how to develop it](docs/develop.md)

Version 0.0.0, a pilot. The card and the starter notes are in Polish for now.
