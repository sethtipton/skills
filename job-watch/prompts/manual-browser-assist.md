Run the manual browser-assisted job-watch enrichment workflow using [$job-watch](/Users/sethtipton/Documents/Sites/skills/job-watch/SKILL.md).

Requirements:

- start from the latest deterministic job-watch state
- inspect only the browser-gated or logged-in sources that are explicitly useful
- collect jobs in an auditable import payload
- include verification metadata on imported jobs whenever available
- write browser source-health records for inspected manual sources
- import the jobs with `npm run job-import -- --input <json-file>`
- re-run evaluation and reporting
- return a compact summary that distinguishes imported jobs from the deterministic baseline
