---
name: "daily-frontend-study-guide"
description: "Use when running Seth Tipton's front-end study workflow: collect high-signal front-end sources, generate the five daily lessons, validate them, and write the dated standalone HTML report."
---

# Daily Frontend Study Guide

Use this skill when the task is to run or maintain the unattended daily front-end study workflow.

The workspace lives at:

- `/Users/sethtipton/Documents/Sites/skills/daily-frontend-study-guide`

## Goals

Produce a compact daily study guide that:

- focuses on high-signal official or near-official front-end sources
- balances fundamentals with fresh ecosystem movement
- generates one lesson for each required category
- writes a markdown archive plus a polished HTML study page

## Workflow

1. Read `prompt.md`, `prompts/deep.md`, `prompts/lesson-system.md`, and the YAML config files in this folder.
2. Resolve the run date and use the active writable study state root automatically.
3. Run `npm run study-collect -- --date <YYYY-MM-DD>`.
4. Run `npm run study-brief -- --date <YYYY-MM-DD>`.
5. Generate exactly five lessons inside Codex using the dated brief and `prompts/lesson-system.md`, then save the markdown draft to a temporary file.
6. Run `npm run daily-study -- --date <YYYY-MM-DD> --input-markdown-file <temp-file>` to validate, persist, and render the report.

## Success Artifacts

- `data/source-notes-<YYYY-MM-DD>.json`
- `data/generation-brief-<YYYY-MM-DD>.md`
- `data/generated-lessons-<YYYY-MM-DD>.json`
- `daily-lessons/<YYYY-MM-DD>.md`
- `reports/daily-frontend-<YYYY-MM-DD>.html`
- `last-report-open.json`

## Non-Negotiable Rules

- Always generate exactly five lessons.
- Keep lesson categories fixed to `javascript-core`, `typescript`, `react-ui`, `async-data`, and `web-platform`.
- Use `prompts/lesson-system.md` verbatim when writing the four lesson sections.
- Do not proceed to lesson generation unless same-day source notes exist and contain usable signals.
- If a source does not provide a usable code sample, write a small runnable example yourself.
- Keep the HTML self-contained and mobile-friendly.
- Preserve the source notes and topic history on each run.
- Treat browser opening as optional best effort only. It is never the success condition.
- The scheduled workflow must not depend on DevTools, Playwright, browser MCP tools, or manual imports.
