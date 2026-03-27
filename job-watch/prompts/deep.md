Run the scheduled-safe job-watch workflow using [$job-watch](/Users/sethtipton/Documents/Sites/skills/job-watch/SKILL.md).

Requirements:

- set `JOB_WATCH_EXECUTION_POLICY=scheduled_safe`
- use the active writable state root automatically
- stay inside deterministic supported scheduled-safe sources only
- do not use DevTools, Playwright, browser login, or `manual_only` sources
- fetch broadly until each supported source is exhausted or stops yielding more results
- write coherent raw, evaluated, rejected, source-health, source-QA, markdown, and standalone HTML artifacts
- write a dated run bundle under `runs/`
- return a compact summary with the report path, surfaced counts, and any source failures
