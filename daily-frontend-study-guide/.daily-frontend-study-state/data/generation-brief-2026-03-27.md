# Daily Front-End Study Guide Brief

Date: 2026-03-27

## System prompt

Use this verbatim when generating the lessons inside Codex:

Generate today's 4 front-end lessons for javascript-core, react-ui, async-data, and web-platform.

Use only the official docs and high-signal sources provided below. Prefer depth and clarity over novelty.

For each category, select ONE concept that is either foundational, recently relevant from the sources, or both.

Output in this exact markdown format for each lesson:

**Title**  
Concrete skill/concept name.

**Why this matters**  
2–4 plain-English sentences.

**ELI5**  
Super short, friendly explanation.

**When you’d use it**  
2–3 realistic use cases.

**Code example**  
Small, runnable, commented snippet (vanilla JS or React as appropriate).

**Common mistake**  
What people usually get wrong.

**Modern best practice**  
What the pros do today.

**Industry signal** (only if relevant)  
One tight note + link from today's sources.

**Connections**  
One sentence linking to another category or prior lesson.

**Practice task**  
10–15 minute exercise.

**One-sentence takeaway**  
Memorable hook.

Keep every lesson concise (3–6 minutes to read). Include one tiny runnable code example. Only mention social posts if they add genuine teaching value.

Sources today: [insert collected RSS summaries here]

Output:

## Required lesson order

- javascript-core
- react-ui
- async-data
- web-platform

## Run rules

- Return the lessons in this exact order, each starting with a markdown heading like `## category-id`.
- Use fenced code blocks for every code example.
- Avoid repeating recent topics unless today's sources strongly justify it.
- Prefer source diversity across the four lessons.
- Include at least one source URL from today's signals in each lesson.
- If the source material lacks a usable snippet, write the code example yourself.

## Curriculum backlog

- javascript-core: Language fundamentals, mental models, and everyday debugging patterns.
  backlog ideas: Closures and lexical scope; Array iteration and transformation; Objects, references, and mutation; Modules and dependency boundaries; Error handling and stack traces; Equality, coercion, and truthiness; Functions as values
- react-ui: Component design, rendering behavior, forms, and composition in modern React.
  backlog ideas: Controlled vs uncontrolled inputs; Component composition and slots; Rendering lists with stable keys; State ownership and lifting state; Server and client component boundaries; Transitions and perceived responsiveness; Accessibility in component APIs
- async-data: Networking, async control flow, server state, and resilience in production UIs.
  backlog ideas: fetch and Response handling; AbortController and request cancellation; Loading, error, and empty states; Optimistic updates; Caching and revalidation; Race conditions in UI data flows; Streaming and incremental rendering
- web-platform: Browser APIs, performance, accessibility, tooling, and standards.
  backlog ideas: IntersectionObserver; View transitions; Form semantics and native validation; Core Web Vitals; CSS nesting and cascade layers; Progressive enhancement; Web components interoperability

## Recent lesson history

- 2026-03-26 | javascript-core | ESLint 10 flat-config migration without breaking older tooling | slug=eslint-flat-config-migration-without-breaking-older-tooling | sources=javascript_weekly
- 2026-03-26 | react-ui | useEffectEvent for stable React event logic without stale closures | slug=useeffectevent-stable-react-event-logic-without-stale-closures | sources=this_week_in_react
- 2026-03-26 | async-data | AbortSignal timeouts for fetch flows that fail fast instead of hanging | slug=abortsignal-timeouts-fetch-flows-that-fail-fast-instead-hanging | sources=web_dev
- 2026-03-26 | web-platform | CSS view transitions for route changes that stay in the platform | slug=css-view-transitions-route-changes-that-stay-platform | sources=mdn_blog

## Selected teaching inputs

1. [React GitHub Releases] React 19.2 release notes: cacheSignal for request cancellation | Wednesday, October 1, 2025 at 5:50 PM EDT | Score: 96
URL: https://github.com/facebook/react/releases/tag/v19.2.0
Summary: The React 19.2 release notes introduce cacheSignal as a way to know when a cache lifetime is over so in-flight work can be aborted when a render completes, aborts, or fails. It is an official async-data signal for React Server Components and cached fetch flows.
Why this is high-signal: official source; release or changelog signal; concrete API or platform change; has enough detail to teach from

2. [React Blog] React Activity boundaries for hidden UI with preserved state | Friday, March 27, 2026 at 10:15 AM EDT | Score: 95
URL: https://react.dev/reference/react/Activity
Summary: React 19.2 introduces Activity as a way to hide UI with display none, clean up effects while hidden, keep rendering hidden children at lower priority, and restore prior state when visible again. It gives teams a stable primitive for pre-rendering likely-next views without discarding local UI state.
Why this is high-signal: official source; docs or platform post; concrete API or platform change; has enough detail to teach from

3. [Chrome for Developers] focusgroup for arrow-key navigation without roving tabindex | Friday, March 27, 2026 at 10:15 AM EDT | Score: 93
URL: https://developer.chrome.com/blog/focusgroup-rfc?hl=en
Summary: Chrome's focusgroup proposal gives composite widgets native arrow-key navigation, a single Tab stop, and last-focused memory without custom roving-tabindex code. It is a strong accessibility and component API signal for teams building menus, tablists, toolbars, and listboxes.
Why this is high-signal: official source; docs or platform post; concrete API or platform change; has enough detail to teach from

4. [MDN Blog] JavaScript resource management with using and DisposableStack | Friday, March 27, 2026 at 10:15 AM EDT | Score: 94
URL: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Resource_management
Summary: MDN's JavaScript resource management guide frames disposal as a correctness feature, not an optimization. It highlights using and await using declarations, Symbol.dispose and Symbol.asyncDispose, and DisposableStack or AsyncDisposableStack for cases where cleanup needs to be coordinated manually.
Why this is high-signal: official source; docs or platform post; concrete API or platform change; has enough detail to teach from

## Next step

Write the four lesson sections as markdown, save that draft to a temporary file, then pass it to `npm run study-generate -- --date <date> --input-markdown-file <path>`.