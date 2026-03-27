# Job Watch

`job-watch` is a repo-first job search workspace that combines:

- a local resume-first candidate profile
- editable source, profile, and scoring config
- deterministic gating and scoring rules
- a Codex skill plus short prompts for scheduled and manual runs
- TypeScript utilities for debugging and deterministic post-processing

The workflow is designed around this pipeline:

`collect -> normalize -> dedupe -> verify live -> hard-filter eligibility -> rank -> explain -> report`

## Resume Source Order

The candidate profile is built from:

1. `/Users/sethtipton/Documents/Sites/sethtipton.github.io/src/content/resume/seth-tipton.md`
2. `https://sethtipton.github.io/resume/` if the local file is missing

That keeps your resume source deterministic while still allowing a public fallback.

## What Lives Here

- `SKILL.md`: instructions for Codex when running this as a skill
- `prompt.md`: shared prompt overview
- `prompts/deep.md`: app prompt for the full manual or scheduled run
- `sources.yaml`: editable source catalog
- `profiles.yaml`: role-family search profiles
- `preferences.yaml`: global hard rules and report settings
- `candidate-overrides.yaml`: manual overrides layered on top of the resume
- `title-taxonomy.yaml`: title aliases and canonical role families
- `skill-taxonomy.yaml`: skill aliases and grouped clusters
- `scoring.yaml`: explainable score weights and thresholds
- `exclusions.yaml`: hard-negative patterns
- `company-lists.yaml`: priority and blocked company lists
- `automation/job-watch.toml`: versioned automation template
- `automation/manual-run.md`: manual-run guidance
- `scripts/`: optional local utilities and debugging tools

## Runtime State

Runtime files are written outside the repo to:

- `/Users/sethtipton/.codex/job-watch/candidate-profile.json`
- `/Users/sethtipton/.codex/job-watch/fetch-manifest.json`
- `/Users/sethtipton/.codex/job-watch/raw-jobs.json`
- `/Users/sethtipton/.codex/job-watch/evaluated-jobs.json`
- `/Users/sethtipton/.codex/job-watch/seen-jobs.json`
- `/Users/sethtipton/.codex/job-watch/verification-cache.json`
- `/Users/sethtipton/.codex/job-watch/normalization-cache.json`
- `/Users/sethtipton/.codex/job-watch/source-health.json`
- `/Users/sethtipton/.codex/job-watch/source-qa.json`
- `/Users/sethtipton/.codex/job-watch/rejected-jobs.jsonl`
- `/Users/sethtipton/.codex/job-watch/history/jobs.jsonl`
- `/Users/sethtipton/.codex/job-watch/history/source-runs.jsonl`
- `/Users/sethtipton/.codex/job-watch/reports/*.md`
- `/Users/sethtipton/.codex/job-watch/reports/*.html`

If that state root is not writable in the current Codex runtime, the scripts fall back automatically to:

- `/Users/sethtipton/Documents/Sites/skills/job-watch/.job-watch-state/*`

## Run Modes

Scheduled-safe unattended run:

- deterministic only
- uses only sources that are both marked `scheduled_safe` and supported by local collectors
- paginates until each supported source is exhausted or stops yielding more results
- writes dated run-bundle artifacts for auditing
- does not depend on browser, DevTools, Playwright, login-gated sources, or report opening

Manual browser-assisted enrichment:

- runs on demand
- may use browser or logged-in sources
- imports jobs through `job-import`
- reuses the same evaluation and reporting stages after import

## Dedicated Browser Profile For Manual Enrichment

Manual LinkedIn enrichment is safer and more reliable with a dedicated Chrome user-data directory instead of your main browsing profile.

Launch it with:

```bash
cd /Users/sethtipton/Documents/Sites/skills/job-watch
npm run browser:codex-profile
```

Default behavior:

- profile root: `~/.codex/browser-profiles/job-watch-manual`
- remote debugging port: `9222`
- start page: LinkedIn frontend job search

After the first launch:

1. Sign into LinkedIn manually in that dedicated Chrome window.
2. Keep that window open when you ask Codex to run the manual browser-assisted enrichment prompt.
3. Attach Codex's Chrome DevTools connection to that browser instance instead of a managed temporary browser, if your local DevTools setup supports selecting the target instance.

Do not put LinkedIn credentials, cookies, or session tokens into this repo, prompt files, JSON fixtures, or shell env files. Let Chrome persist them inside the dedicated profile directory.

Sources also carry safety metadata:

- `automation_policy: scheduled_safe` means the source is acceptable for unattended scheduled runs
- `automation_policy: manual_only` means the source should only be used during manual runs
- `collection_policy` distinguishes `official_api`, `public_ats_api`, `public_html`, and `manual_browser`

That keeps the unattended morning run deterministic while preserving a separate manual path for repair or enrichment.

## Official Connector Credentials

The official connectors currently supported in the local scripts are:

- USAJOBS API:
  - `USAJOBS_API_KEY`
  - `USAJOBS_USER_AGENT` or `JOB_WATCH_CONTACT_EMAIL`
- Adzuna API:
  - `ADZUNA_APP_ID`
  - `ADZUNA_APP_KEY`
- Greenhouse Job Board API:
  - no credentials required for public boards
  - add a source with `connector: greenhouse`
  - point `url` at a public board root such as `https://boards.greenhouse.io/<board-token>`

Greenhouse is now supported as both enrichment for discovered Greenhouse job URLs and as a first-class collector for explicit public board sources.

Credential-dependent scheduled-safe sources:

- `usajobs_federal`
- `usajobs_tech_portal`
- `adzuna_remote_frontend`

If those credentials are missing, the run still succeeds, but those sources show as checked with zero ingestion and an explicit credential note in the report.

Browser-backed source health is expected only during manual enrichment runs. The local HTTP fetch step records `http` sources automatically; browser and logged-in sources should be recorded manually with:

```bash
npm run source-health-record -- --source-id <source_id> --ok true --title "Page title" --final-url "https://example.com/final"
```

For failures, record a note or error instead of leaving the source unchecked:

```bash
npm run source-health-record -- --source-id linkedin_frontend_search --ok false --title "Sign in to LinkedIn" --final-url "https://www.linkedin.com/jobs/search/..." --note "Login required"
```

For browser-backed sources, the real success signal is ingestion into `/Users/sethtipton/.codex/job-watch/raw-jobs.json`, not just a page-load pass. A source can be healthy but still unproductive if it contributes zero normalized jobs.

Source QA is written alongside source health. It tracks:

- completeness by field
- expected completeness thresholds per source
- recent raw-yield average and trend
- alerts when a historically productive source suddenly drops to zero

## App Workflow

Scheduled run:

- open a Codex app thread or use the scheduled automation with [deep.md](/Users/sethtipton/Documents/Sites/skills/job-watch/prompts/deep.md)
- keep `JOB_WATCH_EXECUTION_POLICY=scheduled_safe`
- write the final report to the active state-root report directory
- return a compact inbox summary
- behave the same when triggered with `Run now` in the Codex app

Manual browser-assisted enrichment:

- first launch the dedicated browser profile with `cd /Users/sethtipton/Documents/Sites/skills/job-watch && npm run browser:codex-profile`
- sign into LinkedIn in that dedicated browser window and keep it open
- run [manual browser assist prompt](/Users/sethtipton/Documents/Sites/skills/job-watch/prompts/manual-browser-assist.md)
- collect browser-assisted jobs from manual-only or browser-gated sources
- import them with `npm run job-import -- --input <json-file>`
- re-run evaluation and reporting

## Optional Shell Commands

Install dependencies:

```bash
cd /Users/sethtipton/Documents/Sites/skills/job-watch
npm install
```

Build the candidate profile:

```bash
npm run profile-build
```

Generate the source fetch manifest:

```bash
npm run job-fetch
```

Evaluate a populated `raw-jobs.json` file:

```bash
npm run job-evaluate
```

Write a report from evaluated jobs:

```bash
npm run job-report
```

Run the workspace orchestrator:

```bash
npm run job-watch
```

Run the unattended scheduled-safe path explicitly:

```bash
JOB_WATCH_EXECUTION_POLICY=scheduled_safe npm run job-watch
```

Import browser-collected jobs into `raw-jobs.json`:

```bash
npm run browser:codex-profile
npm run job-import -- --input /absolute/path/to/jobs.json
```

Replace previously imported jobs for one source during re-ingest:

```bash
npm run job-import -- --input /absolute/path/to/jobs.json --replace-source=builtin_frontend_remote
```

## Notes

- Aggregators should be treated as discovery sources, not final truth.
- Final report items should be verified against a live page before they are surfaced.
- The scheduled-safe source list is intentionally narrower than the old aspirational catalog because it now reflects collectors that actually exist.
- Browser tools are reserved for manual enrichment, not the 8:00 AM unattended run.
