Run the daily front-end study workflow using [$daily-frontend-study-guide](/Users/sethtipton/Documents/Sites/skills/daily-frontend-study-guide/SKILL.md).

Requirements:

- use the active writable study state root automatically
- run the staged local pipeline for today's date
- do not use browser, DevTools, Playwright, or manual import fallback in this scheduled path
- generate exactly five lessons in the required categories
- treat success as writing the dated source notes, brief, lesson JSON, lesson markdown, and standalone HTML report
- return a compact summary with the report path and lesson titles
