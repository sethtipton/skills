---
name: capture-website-assets
description: Headless website screenshot capture and post-processing for portfolio, case-study, or marketing assets. Use when Codex needs to open a URL in a fresh headless browser, control viewport width before capture, remove popups or chat widgets, save a full-page screenshot plus a top-section crop, resize the outputs, and encode optimized WebP files without using the user's active browser session.
---

# Capture Website Assets

## Overview

Capture portfolio-ready website images with a deterministic local script instead of ad hoc browser tool calls. Use the bundled Playwright + Sharp pipeline for final output, and only fall back to MCP browser tools when a site needs debugging or custom selector discovery.

## Workflow

1. Work inside the skill directory: `/Users/sethtipton/Documents/Sites/skills/capture-website-assets`.
2. Install the bundled dependencies with `npm install` if `node_modules` is missing or stale.
3. Run `npm run capture -- <url> [flags]` to produce the screenshots.
4. Read [capture-config.md](./references/capture-config.md) only when the page needs custom popup selectors, blocked domains, or extra waits.
5. Use Playwright MCP or Chrome DevTools MCP only to debug a stubborn page. Do not use those tools for the final asset capture unless the script cannot complete the page reliably.

## Commands

Use the default full-page and top-section workflow:

```bash
npm run capture -- "https://example.com"
```

Set the browser width before capture and choose an output directory:

```bash
npm run capture -- "https://example.com" --browser-width 1440 --output-dir ../output
```

Use a site-specific override file when generic popup cleanup is not enough:

```bash
npm run capture -- "https://example.com" --config ./site-overrides.json
```

## Defaults

- Launch fresh headless Chromium every run.
- Create a new browser context for the capture.
- Set a desktop viewport of `1440x1100` unless overridden.
- Save a full-page WebP and a top `1000px` crop from the same master screenshot.
- Resize both outputs to `1200px` wide unless overridden.
- Disable animations and scroll once to trigger lazy-loaded content before the final capture.

## Troubleshooting

- If the page still shows chat or cookie UI, inspect it with Playwright MCP or DevTools MCP to find better selectors, then rerun the script with `--config`.
- If the page never settles, add `--wait-ms` or custom wait selectors in the override file.
- If the site depends on a specific width breakpoint, change `--browser-width` rather than resizing the final image to fake the layout.

## Script

Primary entrypoint: `./scripts/capture-website-assets.mjs`
