---
name: "job-watch"
description: "Use when running Seth Tipton's job-watch workflow: do a deterministic scheduled-safe morning run from supported sources, or a separate manual browser-assisted enrichment run when explicitly requested."
---

# Job Watch

Use this skill when the task is to run or maintain Seth Tipton's job-watch workflow.

The workspace lives at:

- `/Users/sethtipton/Documents/Sites/skills/job-watch`

The preferred resume source is:

- `/Users/sethtipton/Documents/Sites/sethtipton.github.io/src/content/resume/seth-tipton.md`

If that file is missing, fall back to:

- `https://sethtipton.github.io/resume/`

## Goals

Produce a full job report that:

- focuses on new or materially changed jobs
- filters out bad-fit roles before scoring
- uses explainable component scores
- records why jobs matched or were rejected

## Scheduled-Safe Workflow

1. Read `prompt.md`, `prompts/deep.md`, and the YAML config files in this folder.
2. Build or refresh the candidate profile from the local resume, with website fallback only if the local file is missing.
3. Run the deterministic unattended pipeline with `JOB_WATCH_EXECUTION_POLICY=scheduled_safe`.
4. Stay inside deterministic supported sources only. Do not depend on browser, DevTools, Playwright, login-gated, or `manual_only` sources.
5. Fetch broadly until each supported source is exhausted or the source itself stops yielding more results.
6. Normalize, dedupe, verify, hard-gate, score, and report the jobs.
7. Treat the run as successful only after the dated markdown report, dated HTML report, and dated run-bundle artifacts are written.

## Manual Browser-Assisted Enrichment

Use manual browser assistance only when explicitly requested.

1. Run the deterministic workflow first or start from the latest scheduled-safe state.
2. Collect browser-assisted jobs from `manual_only` or browser-gated sources.
3. Import them with `npm run job-import -- --input <json-file>`.
4. Re-run `npm run job-evaluate` and `npm run job-report`.
5. Keep that workflow clearly manual-only and auditable.

## Non-Negotiable Rules

- Never report a job that fails the hard eligibility gate.
- Never report a job without a live URL check unless the source is explicitly marked as an exception.
- Prefer official ATS or company pages over aggregator mirrors.
- Save evidence for both matched and rejected jobs.
- Keep the report concise and actionable.
- Do not expose internal collection handoff files to the user unless debugging is requested.
- The scheduled-safe run must not depend on DevTools, Playwright, browser login, `manual_only` sources, or OS browser opening.
- Browser opening is optional best effort only and never the success condition.

## Report Shape

The report should contain:

- `Strong matches`
- `Good matches`
- `Weak matches`
- `Rejected`
- `Source issues`

Each reported job should include:

- title
- company
- location or remote status
- compensation if known
- employment type if known
- source
- score
- confidence
- why it matched
- why it might not
- apply link
- canonical job ID
- verification metadata
