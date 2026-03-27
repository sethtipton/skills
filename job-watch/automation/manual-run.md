# Manual Browser-Assisted Enrichment

Use this workflow on demand when you want extra coverage from browser-gated or logged-in sources after the deterministic scheduled-safe run.

## Dedicated Browser Profile

Before browser-assisted runs, launch the dedicated Chrome profile for Codex:

```bash
cd /Users/sethtipton/Documents/Sites/skills/job-watch
npm run browser:codex-profile
```

That launcher opens Chrome with:

- a dedicated user-data directory at `~/.codex/browser-profiles/job-watch-manual`
- remote debugging on `localhost:9222`
- a LinkedIn jobs search tab as the initial page

Manual setup you still need to do yourself:

- sign into LinkedIn once inside that dedicated browser window
- keep that browser window open during manual enrichment runs
- point the Codex Chrome DevTools connection at that dedicated browser instance

Do not store LinkedIn credentials, cookies, or tokens in repo files, prompts, or env files.

## Codex App Thread

Open a Codex conversation in the `job-watch` project and ask it to run:

- `Run the manual browser-assisted job-watch enrichment using /Users/sethtipton/Documents/Sites/skills/job-watch/prompts/manual-browser-assist.md`

That workflow should:

- start from the latest deterministic state
- use browser or logged-in sources only when explicitly helpful
- write browser-source health records for inspected browser sources
- import jobs with `npm run job-import -- --input <json-file>`
- re-run `npm run job-evaluate`
- re-run `npm run job-report`

It is manual-only. It is not part of the 8:00 AM unattended critical path.

## Local Shell

```bash
cd /Users/sethtipton/Documents/Sites/skills/job-watch
npm run job-import -- --input /absolute/path/to/import.json
npm run job-evaluate
npm run job-report
```
