# Use local files

With a feed of your own you set focuses by telling Claude, and an agent adds the readings. This page is for the other way to run JustRead: the desktop extension reading a profile and a catalogue from files on your computer.

Download the [example profile](../examples/personal-profile.json?raw=true). In Claude Desktop’s JustRead extension settings, select it under **Configuration file**. Ask for a reading in a new chat. You should see **Can I trust the judge?** and **Which steps should I automate?**

Each focus has a short button `label`. Its `topics` select eligible readings, and `context` says what you want from them. Claude reads `context` when it chooses readings for a specific question. This profile adds one button.

```json
{
  "defaultFocus": "judge-disagreements",
  "focuses": [
    {
      "id": "judge-disagreements",
      "label": "Can I trust the judge?",
      "topics": ["agent-evals"],
      "context": "I want cases where an automated judge disagrees with a human reviewer."
    }
  ],
  "read": []
}
```

To make another button, add a focus with a unique lowercase, hyphenated ID. The starter topic IDs are `agent-evals` and `software-factories`. You can include an ordered `picks` array of article IDs on a focus, or add known article IDs to `read` to exclude them across all focuses. A new subject needs readings with a matching topic. Use [readings.json](../readings.json) as a template. Each reading needs a unique `id`, `topics`, `source`, `description` and an HTTPS `url`.

A reading comes in two sizes. An article also has a `title`, a `format` and the `minutes` its original takes. Its `description` is the note a reader opens, and an optional `angle` is the sentence or two shown before that, and what Claude compares when it chooses. Leave `minutes` out to make a short. Its `description` is the whole reading, shown at once like a post, so keep it to what you can read in under a minute. A `title` and a `format` are optional on a short. In any `description`, a blank line starts a new paragraph.

If you keep your interests in Markdown, wrap the same JSON in a fenced block labelled `reading-profile` and choose the Markdown file. The reader loads the profile on every request, so edits show up the next time you ask. If a file is missing or a field is wrong, Claude says which one. That message names fields and never repeats what they hold.

The chat receives the focus labels and the readings on screen. When Claude browses a focus to answer a specific question, it also receives that focus’s `context` and the list of readings in it. The rest of a Markdown note stays on your machine.

## Use a personal catalogue or an existing provider

For a custom collection, put `readings.json`, `profile.json` and a `config.json` together. Select `config.json` in the extension. Paths inside it are relative to the config file.

```json
{
  "catalogFile": "readings.json",
  "context": { "file": "profile.json" }
}
```

For a profile on another machine, `context.command` can call a provider you already use. This example reads a profile through an existing `reader-host` SSH alias with key-based login.

```json
{
  "context": {
    "command": ["ssh", "-o", "BatchMode=yes", "reader-host", "cat reader/profile.json"]
  }
}
```

Select this config as above, or set `READING_CONFIG` to its absolute path for the Node server. The command should print a profile as JSON or a Markdown `reading-profile` block and finish within eight seconds. Only use configs you trust, because the command runs with your local account’s permissions.
