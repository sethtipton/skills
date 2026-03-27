# Daily Frontend Study Guide

`daily-frontend-study-guide` is a repo-first Codex study workspace. The lesson-writing step is Codex-native, but the rest of the pipeline stays in local scripts so the workflow can remain unattended and auditable.

The workflow is:

`collect -> brief -> Codex writes lessons -> validate/persist -> report`

## What Lives Here

- `run-daily-study.js`: orchestrator for the deterministic stages after a lesson draft exists
- `SKILL.md`: instructions for Codex when running this as a skill
- `prompt.md`: shared prompt overview
- `prompts/deep.md`: short automation and thread launcher
- `prompts/lesson-system.md`: exact lesson-writing system prompt Codex should use verbatim
- `sources.yaml`: editable source catalog for RSS feeds, APIs, and HTML scraping
- `curriculum-backlog.yaml`: seeded concepts per lesson category
- `preferences.yaml`: runtime defaults for timezone, lesson order, and repeat window
- `data/topics-db.json`: seed topic history used to avoid repeats
- `automation/daily-frontend-study-guide.toml`: versioned automation template
- `automation/manual-run.md`: manual-run guidance
- `scripts/`: local utilities and staged workflow scripts

## Runtime State

Runtime files are written outside the repo to:

- `/Users/sethtipton/.codex/daily-frontend-study-guide/fetch-manifest.json`
- `/Users/sethtipton/.codex/daily-frontend-study-guide/source-health.json`
- `/Users/sethtipton/.codex/daily-frontend-study-guide/data/source-notes-YYYY-MM-DD.json`
- `/Users/sethtipton/.codex/daily-frontend-study-guide/data/generation-brief-YYYY-MM-DD.md`
- `/Users/sethtipton/.codex/daily-frontend-study-guide/data/generated-lessons-YYYY-MM-DD.json`
- `/Users/sethtipton/.codex/daily-frontend-study-guide/data/topics-db.json`
- `/Users/sethtipton/.codex/daily-frontend-study-guide/daily-lessons/YYYY-MM-DD.md`
- `/Users/sethtipton/.codex/daily-frontend-study-guide/reports/daily-frontend-YYYY-MM-DD.html`

If that state root is not writable in the current Codex runtime, the scripts fall back automatically to:

- `/Users/sethtipton/Documents/Sites/skills/daily-frontend-study-guide/.daily-frontend-study-state/*`

## Run Modes

Scheduled unattended run:

- deterministic local collection only
- same-day non-empty source notes are required before lesson generation
- success means the dated artifacts exist and are internally consistent
- browser opening is optional and not part of success

Manual thread run:

- same pipeline as the scheduled run
- useful for testing or re-running today's report on demand
- may use `study-import` manually if you are repairing a blocked collect step, but that is not part of the daily scheduled path

In the Codex app, `Run now` should behave exactly like the scheduled run. It should not switch to a browser-assisted collection path.

## Setup

Install dependencies:

```bash
cd /Users/sethtipton/Documents/Sites/skills/daily-frontend-study-guide
npm install
```

## Manual App Run

Open a Codex conversation in this workspace and ask:

- `Run the daily front-end study workflow using daily-frontend-study-guide/prompts/deep.md`

The intended sequence is:

1. `npm run study-collect -- --date <YYYY-MM-DD>`
2. `npm run study-brief -- --date <YYYY-MM-DD>`
3. Codex reads the dated brief plus [lesson-system.md](/Users/sethtipton/Documents/Sites/skills/daily-frontend-study-guide/prompts/lesson-system.md), writes the four lesson sections to a temporary markdown file, then runs:

```bash
npm run daily-study -- --date <YYYY-MM-DD> --input-markdown-file /tmp/daily-frontend-study-guide-<YYYY-MM-DD>.md
```

`study-generate.ts` validates the draft, updates `topics-db.json`, writes the dated markdown/JSON outputs, and hands off to the HTML report stage.

## Optional Shell Commands

Fetch fresh signals:

```bash
npm run study-collect
```

Write the dated generation brief:

```bash
npm run study-brief
```

Persist a Codex-authored lesson draft:

```bash
npm run study-generate -- --input-markdown-file /tmp/daily-frontend-study-guide-YYYY-MM-DD.md
```

Render the HTML report:

```bash
npm run study-report
```

Render and open the HTML report:

```bash
npm run study-report:open
```

Run the full post-draft pipeline:

```bash
npm run daily-study -- --input-markdown-file /tmp/daily-frontend-study-guide-YYYY-MM-DD.md
```

If you want the OS to try opening the finished report after it is written, use `npm run daily-study:open ...`, but opening is optional and not part of success.

## Daily Automation

The 8:00 AM automation should use the skill and prompt files, not an inline runbook.

Scheduled behavior:

- run `/Users/sethtipton/Documents/Sites/skills/daily-frontend-study-guide/prompts/deep.md`
- collect deterministically with local scripts
- require same-day non-empty source notes before lesson generation
- author the five lessons
- persist the dated JSON, markdown, and standalone HTML artifacts
- post a compact inbox summary

The scheduled run must not depend on Playwright, DevTools, browser opening, or manual import fallback.

## Notes

- The HTML report is fully standalone and includes recent-report day navigation in the report header area.
- `data/topics-db.json` in the repo is only a seed file. The mutable history lives under `/Users/sethtipton/.codex/daily-frontend-study-guide/data/topics-db.json`.
- `react.dev/blog` is scraped as HTML because React does not provide a stable RSS feed for the blog.
- The generation brief is the handoff between deterministic collection and Codex-authored lesson writing.
- `last-report-open.json` is a convenience payload for manual opening, not the success condition for scheduled runs.
