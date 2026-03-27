robot

# Repo Guide

## Layout

- `capture-website-assets/`: standalone screenshot skill.
- `daily-frontend-study-guide/`: unattended daily study workflow.
- `job-watch/`: unattended scheduled-safe job watch plus manual browser-assisted enrichment.

## Source Of Truth

- Repo files are the source of truth for prompts, skills, scripts, config, and automation templates.
- Versioned automation files live in:
  - `/Users/sethtipton/Documents/Sites/skills/daily-frontend-study-guide/automation/daily-frontend-study-guide.toml`
  - `/Users/sethtipton/Documents/Sites/skills/job-watch/automation/job-watch.toml`
- Sync live app-managed files after repo prompt changes when they are accessible:
  - `/Users/sethtipton/.codex/automations/daily-frontend-study/automation.toml`
  - `/Users/sethtipton/.codex/automations/job-watch/automation.toml`

## Daily Study

- Pipeline: `study-collect -> study-brief -> Codex lesson draft -> study-generate -> study-report`.
- Done means same-day non-empty source notes, dated brief, dated lesson JSON, dated lesson markdown, and dated standalone HTML all exist.
- Scheduled runs must not depend on DevTools, Playwright, browser fallback, or report opening.
- Preferred prompt: `/Users/sethtipton/Documents/Sites/skills/daily-frontend-study-guide/prompts/deep.md`

## Job Watch

- Scheduled pipeline: `profile-build -> job-fetch -> job-evaluate -> job-report`.
- Manual enrichment pipeline: collect browser-assisted jobs separately, import with `job-import`, then re-run evaluate and report.
- Scheduled runs must use deterministic supported scheduled-safe sources only.
- Scheduled runs must not depend on DevTools, Playwright, browser login, `manual_only` sources, or OS browser opening.
- Manual browser-assisted enrichment should start by launching the dedicated Chrome profile with `cd /Users/sethtipton/Documents/Sites/skills/job-watch && npm run browser:codex-profile`, then signing into LinkedIn in that window, then running `/Users/sethtipton/Documents/Sites/skills/job-watch/prompts/manual-browser-assist.md`.
- Preferred scheduled-safe prompt: `/Users/sethtipton/Documents/Sites/skills/job-watch/prompts/deep.md`

## Outputs

- Daily study state root resolves to `~/.codex/daily-frontend-study-guide` or `.daily-frontend-study-state/`.
- Job-watch state root resolves to `~/.codex/job-watch` or `.job-watch-state/`.
- Verify reports at:
  - `daily-frontend-study-guide/.../reports/daily-frontend-YYYY-MM-DD.html`
  - `job-watch/.../reports/YYYY-MM-DD.html`
- Job-watch also writes dated bundles in `runs/<generated-at>/`.

## Manual Testing

- Daily study:
  - `cd /Users/sethtipton/Documents/Sites/skills/daily-frontend-study-guide`
  - `npm run study-collect -- --date YYYY-MM-DD`
  - `npm run study-brief -- --date YYYY-MM-DD`
  - `npm run daily-study -- --date YYYY-MM-DD --input-markdown-file /absolute/path/to/draft.md`
- Job watch scheduled-safe:
  - `cd /Users/sethtipton/Documents/Sites/skills/job-watch`
  - `JOB_WATCH_EXECUTION_POLICY=scheduled_safe npm run job-watch`
- Job watch manual enrichment:
  - `cd /Users/sethtipton/Documents/Sites/skills/job-watch`
  - `npm run browser:codex-profile`
  - sign into LinkedIn in the dedicated browser window and keep it open
  - `npm run job-import -- --input /absolute/path/to/import.json`
  - `npm run job-evaluate`
  - `npm run job-report`
