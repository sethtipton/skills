# Daily Frontend Study Guide Manual Run

Open a Codex conversation in the `daily-frontend-study-guide` project and ask it to run the study guide using:

- `Run the daily front-end study workflow using /Users/sethtipton/Documents/Sites/skills/daily-frontend-study-guide/prompts/deep.md`

The run should:

- fetch the configured front-end feeds and APIs with the local deterministic collector
- write the dated generation brief
- generate the five lessons directly in Codex
- write the markdown and HTML outputs
- treat the dated HTML report as the success artifact

Useful shell path:

```bash
cd /Users/sethtipton/Documents/Sites/skills/daily-frontend-study-guide
npm run study-collect -- --date YYYY-MM-DD
npm run study-brief -- --date YYYY-MM-DD
npm run daily-study -- --date YYYY-MM-DD --input-markdown-file /absolute/path/to/draft.md
```
