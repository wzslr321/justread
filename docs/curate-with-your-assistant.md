# Ask an assistant to curate an edition

Open this checkout in an assistant with terminal and web access. Replace the first sentence with one or two questions you actually want to read about.

```text
This week I want to know when automated graders disagree with human reviewers.
Find up to two readings for my personal JustRead collection. Zero is fine.

Read the originals. Look for an experiment with a result and a limitation, a
first-hand engineering decision, or a short post with one concrete observation.
Check the catalogue and its source links for duplicates.

Follow docs/sources.md. Work in a fresh directory inside .local/. Use my
existing .local/readings.json as the base if present, or start with the bundled
readings.json. Pass that base with --catalog and a fresh --inbox to each clip
and review command. Write the card in my language. Give it a specific title,
a time estimate and enough detail to decide whether to open the original.
For a synthesis, include labelled primary-source links.

Export to a new file. Verify it contains every old card and only the approved
additions before replacing .local/readings.json. Preserve any existing profile
and config. On first setup, create a matching profile and config in .local/
using docs/personalize.md. Leave the bundled collection as it is.

Give me the titles, one reason for each pick and the absolute config file path
to select in the JustRead desktop extension.
```
