# Daily Front-End Study Guide Brief

Date: 2026-03-26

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

None yet.

## Selected teaching inputs

1. [React GitHub Releases] 19.2.4 (January 26th, 2026) | Monday, January 26, 2026 at 1:29 PM EST | Score: 100
URL: https://github.com/facebook/react/releases/tag/v19.2.4
Summary: ## React Server Components - Add more DoS mitigations to Server Actions, and harden Server Components ([#35632](https://github.com/facebook/react/pull/35632) by @gnoff, @lubieowoce, @sebmarkbage, @unstubbable)
Why this is high-signal: official source; high-trust source; release or changelog signal; concrete API or platform change; matches foundational backlog topics; has enough detail to teach from; collapsed duplicate coverage

2. [web.dev] New to the web platform in February | Thursday, February 26, 2026 at 3:00 AM EST | Score: 94
URL: https://web.dev/blog/web-platform-02-2026?hl=en
Summary: Discover some of the interesting features that have landed in stable and beta web browsers during February 2026.
Why this is high-signal: official source; high-trust source; docs or platform post; concrete API or platform change; matches foundational backlog topics; has enough detail to teach from; collapsed duplicate coverage

3. [React GitHub Releases] 19.0.3 (December 11th, 2025) | Thursday, December 11, 2025 at 7:12 PM EST | Score: 100
URL: https://github.com/facebook/react/releases/tag/v19.0.3
Summary: ## React Server Components - Add extra loop protection to React Server Functions (@sebmarkbage [#35351](https://github.com/facebook/react/pull/35351))
Why this is high-signal: official source; high-trust source; release or changelog signal; concrete API or platform change; matches foundational backlog topics; has enough detail to teach from; collapsed duplicate coverage

4. [MDN Blog] A beginner-friendly guide to view transitions in CSS | Wednesday, October 8, 2025 at 8:00 PM EDT | Score: 90
URL: https://developer.mozilla.org/en-US/blog/view-transitions-beginner-guide/
Summary: Learn how to bring smooth, animated navigation to multi-page apps with view transitions. With just one line of CSS, you can enable seamless transitions between pages.
Why this is high-signal: official source; high-trust source; docs or platform post; concrete API or platform change; matches foundational backlog topics; has enough detail to teach from

5. [React Blog] React Blog | Score: 86
URL: https://react.dev/blog/2026/02/24/the-react-foundation
Summary: This blog is the official source for the updates from the React team. Anything important, including release notes or deprecation notices, will be posted here first. You can also follow the @react.dev account on Bluesky, or @reactjs account on Twitter, but you won’t miss anything…
Why this is high-signal: official source; high-trust source; docs or platform post; concrete API or platform change; matches foundational backlog topics; has enough detail to teach from

6. [Chrome for Developers] Chrome 147 beta | Wednesday, March 11, 2026 at 3:00 AM EDT | Score: 82
URL: https://developer.chrome.com/blog/chrome-147-beta?hl=en
Summary: Get a preview of the next Chrome release with this post detailing the features in the current beta.
Why this is high-signal: official source; high-trust source; docs or platform post; concrete API or platform change; matches foundational backlog topics; has enough detail to teach from

7. [Chrome for Developers] New in Chrome 146 | Tuesday, March 10, 2026 at 3:00 AM EDT | Score: 78
URL: https://developer.chrome.com/blog/new-in-chrome-146?hl=en
Summary: Scroll-triggered animations, Scoped custom element registries, Sanitizer API, and more.
Why this is high-signal: official source; high-trust source; docs or platform post; concrete API or platform change; matches foundational backlog topics

8. [web.dev] Navigation API - a better way to navigate, is now Baseline Newly Available | Tuesday, February 17, 2026 at 3:00 AM EST | Score: 78
URL: https://web.dev/blog/baseline-navigation-api?hl=en
Summary: The Navigation API is now Baseline Newly available, providing a better way to handle navigation in single-page applications.
Why this is high-signal: official source; high-trust source; docs or platform post; concrete API or platform change; has enough detail to teach from

9. [MDN Blog] Image formats: Color models for humans and devices | Monday, May 5, 2025 at 8:00 PM EDT | Score: 76
URL: https://developer.mozilla.org/en-US/blog/color-models-humans-devices/
Summary: Images help bring more color and life to the web. This post describes how images are represented by humans and on different devices, with details about color spaces and vision theory.
Why this is high-signal: official source; high-trust source; docs or platform post; matches foundational backlog topics; has enough detail to teach from

10. [web.dev] January 2026 Baseline monthly digest | Monday, March 2, 2026 at 3:00 AM EST | Score: 74
URL: https://web.dev/blog/baseline-digest-jan-2026?hl=en
Summary: Read about various happenings with Baseline during January 2026
Why this is high-signal: official source; high-trust source; docs or platform post; concrete API or platform change

11. [MDN Blog] Image formats: Pixel data from encoders to decoders | Sunday, August 3, 2025 at 8:00 PM EDT | Score: 72
URL: https://developer.mozilla.org/en-US/blog/image-formats-pixels-graphics/
Summary: From individual pixels to fully decoded images on your screen, raw pixel data gets transformed, compressed, and efficiently delivered. Learn about the techniques and optimizations that shrink image information without any perceivable loss in quality.
Why this is high-signal: official source; high-trust source; docs or platform post; matches foundational backlog topics; has enough detail to teach from

12. [Frontend Focus] The Great CSS Expansion: Replacing JS with native features | Tuesday, March 24, 2026 at 8:00 PM EDT | Score: 54
URL: https://frontendfoc.us/issues/734
Summary: 🚀 Frontend Focus #​734 — March 25, 2026 | Read on the web The Great CSS Expansion — A well-organized walkthrough of how modern CSS can replace many of the features we once relied on JavaScript for, along with what CSS is still yet to solve. A solid look at the native features w…
Why this is high-signal: newsletter signal; high-trust source; concrete API or platform change; matches foundational backlog topics; has enough detail to teach from

13. [JavaScript Weekly] TypeScript 6.0 RC and Solid 2.0 beta arrive | Monday, March 9, 2026 at 8:00 PM EDT | Score: 54
URL: https://javascriptweekly.com/issues/776
Summary: #​776 — March 10, 2026 Read on the Web JavaScript Weekly Solid v2.0.0 Beta: The is Over — After a long experimental phase, Solid 2.0’s first beta lands with first-class async support where computations can return Promises or async iterables, and the reactive graph suspends and r…
Why this is high-signal: newsletter signal; high-trust source; concrete API or platform change; matches foundational backlog topics; has enough detail to teach from

14. [Chrome for Developers] When to use WebMCP and MCP | Wednesday, March 11, 2026 at 3:00 AM EDT | Score: 68
URL: https://developer.chrome.com/blog/webmcp-mcp-usage?hl=en
Summary: Learn the different purposes of WebMCP and MCP, and how to use them together for agentic experiences.
Why this is high-signal: official source; high-trust source; docs or platform post; matches foundational backlog topics; has enough detail to teach from

15. [This Week In React] This Week In React #273: ⚛️ RedwoodSDK, Next.js, TanStack, RSC, Async React, SSR, Base UI, AI | 📱 Expo UI, Ease, Expo APIs, Keyboard, Flow, DnD, AI | 🔀 TC39, Temporal, Vite, Vite+, Vitest, Oxlint, Node.js, Bun | Tuesday, March 17, 2026 at 8:00 PM EDT | Score: 52
URL: https://thisweekinreact.com/newsletter/273
Summary: Hi everyone, Seb and Jan here 👋!
Why this is high-signal: newsletter signal; high-trust source; concrete API or platform change; matches foundational backlog topics

16. [MDN Blog] Image formats: Codecs and compression tools | Tuesday, November 4, 2025 at 7:00 PM EST | Score: 68
URL: https://developer.mozilla.org/en-US/blog/image-formats-codecs-compression-tools/
Summary: Image compression involves countless trade-offs between quality, size, and speed. In this final part of the series, we experiment with codecs, metrics, and tools to find practical ways to balance efficiency and visual fidelity.
Why this is high-signal: official source; high-trust source; docs or platform post; matches foundational backlog topics; has enough detail to teach from

17. [JavaScript Weekly] TypeScript 6.0, Next.js 16.2, and a new Node.js runtime | Monday, March 23, 2026 at 8:00 PM EDT | Score: 50
URL: https://javascriptweekly.com/issues/778
Summary: #​778 — March 24, 2026 Read on the Web JavaScript Weekly Announcing TypeScript 6.0 — Over six months in the making, TypeScript 6.0 is designed to bridge the gap between its self-hosted compiler and the (almost ready) Go-powered native compiler of TypeScript 7.0 . There are new f…
Why this is high-signal: newsletter signal; high-trust source; concrete API or platform change; matches foundational backlog topics; has enough detail to teach from

18. [Frontend Focus] A new tool to improve load performance | Tuesday, March 17, 2026 at 8:00 PM EDT | Score: 50
URL: https://frontendfoc.us/issues/733
Summary: 🚀 Frontend Focus #​733 — March 18, 2026 | Read on the web JPEG Compression — A highly technical breakdown that looks at the underlying mechanics of JPEG compression and file size reduction and how the techniques behind it all lean on the bias of human vision and perception. Sop…
Why this is high-signal: newsletter signal; high-trust source; concrete API or platform change; matches foundational backlog topics; has enough detail to teach from

## Next step

Write the four lesson sections as markdown, save that draft to a temporary file, then pass it to `npm run study-generate -- --date <date> --input-markdown-file <path>`.