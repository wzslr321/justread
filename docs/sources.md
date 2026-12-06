# Add readings to a personal collection

From a checkout, run `npm ci`. Candidates from feeds and saved links go into a local review queue. Approving a candidate adds it to the next catalogue export.

## Find candidates

Run `npm run discover` for the bundled feeds. To use your own, save your OPML export as `.local/subscriptions.opml` (create the `.local` directory if needed), then import it with a topic ID. Change `.local/sources.json` if individual feeds need different topics. Keep it private if subscription URLs contain credentials or tokens.

```sh
npm run import:opml -- --input .local/subscriptions.opml --topic agent-evals --out .local/sources.json
npm run discover -- --sources .local/sources.json
npm run review -- list
```

For an individual paper, article or social post, use its public HTTPS permalink and your own title. The command saves the URL for review.

```sh
npm run clip -- "https://example.org/a-post" --title "Where two graders disagreed" --topic agent-evals
```

## Review and export

1. Run `npm run review -- list`. Open an original and copy its candidate ID. Create `.local/` if it does not exist.
2. Run `npm run --silent review -- draft CANDIDATE_ID > .local/draft.json`. Edit the title, estimated minutes and description. For a synthesis, add `links` with a `label` and `url` for each primary source. The optional `angle.pl` and `angle.en` describe the question the reading answers.
3. Run `npm run review -- approve CANDIDATE_ID --draft .local/draft.json` or `npm run review -- skip CANDIDATE_ID`.
4. Run `npm run review -- export --out .local/readings.json`. This builds a personal collection from the bundled readings and everything approved in this inbox. Point the desktop extension at a config containing `{"catalogFile":"readings.json"}` beside the exported file. [Profile and catalogue settings](personalize.md#use-a-personal-catalogue-or-an-existing-provider)

The review commands remember decisions in your user data directory. `--inbox FILE` selects a separate queue. If you already maintain a catalogue with your own edits, pass `--catalog FILE` to discovery, clipping and review, and export to a **different** file. That preserves the existing entries when you add new ones.
