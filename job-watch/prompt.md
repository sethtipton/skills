`job-watch` is repo-first.

Use `SKILL.md` as the durable control plane.

Scheduled-safe runs should:

- build the candidate profile
- use deterministic supported sources only
- fetch broadly until each supported source is exhausted
- verify live listings before reporting them
- apply hard eligibility filters before ranking
- write coherent raw, evaluated, rejected, source-health, source-QA, markdown, and HTML artifacts
- write a dated run bundle for auditing

Manual enrichment runs may:

- use browser-assisted or logged-in sources
- import jobs with `npm run job-import -- --input <json-file>`
- re-run evaluation and reporting on top of the deterministic baseline

Success means the report artifacts were written and are internally consistent.

Browser opening is optional best effort only.
