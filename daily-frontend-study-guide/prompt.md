`daily-frontend-study-guide` is repo-first.

Use `SKILL.md` as the durable control plane and `prompts/deep.md` as the short launcher.

Every run should:

- use the YAML config in this folder
- write state to the active study state root
- collect deterministic study signals with `npm run study-collect`
- write a dated generation brief with `npm run study-brief`
- generate exactly five lessons for `javascript-core`, `typescript`, `react-ui`, `async-data`, and `web-platform`
- validate and persist the lesson JSON and markdown outputs
- write the standalone dated HTML report
- write `last-report-open.json`

Success means the dated artifacts were written and are internally consistent.

Browser opening is optional best effort only.

Scheduled runs must not depend on DevTools, Playwright, browser MCP tools, or manual import fallback.
