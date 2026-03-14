# Skills

This repo currently contains `capture-website-assets`, a Codex skill for creating portfolio-ready website screenshots in a **fresh headless Chromium browser**.

It does **not** use your normal browser session, cookies, or logged-in profile.

It also includes a local command builder page at [`index.html`](/Users/sethtipton/Documents/Sites/skills/index.html) that generates the exact `npm run capture -- ...` command from form inputs.

## Repo Layout

```text
skills/
├── capture-website-assets/
│   ├── SKILL.md
│   ├── package.json
│   ├── scripts/
│   │   └── capture-website-assets.mjs
│   └── references/
│       └── capture-config.md
└── README.md
```

## What `capture-website-assets` Does

For a given URL, it will:

- open the page in isolated headless Chromium
- set the browser viewport before capture
- wait for the page to settle
- try to remove common cookie banners, popups, and chat widgets
- scroll once to trigger lazy-loaded content
- save a **full-page** screenshot as optimized WebP
- save a **top-section crop** as optimized WebP
- resize outputs to your target width

## Setup

Install dependencies inside the skill folder:

```bash
cd /Users/sethtipton/Documents/Sites/skills/capture-website-assets
npm install
npx playwright install chromium
```

Optional: expose the skill to Codex directly from this repo with a symlink:

```bash
ln -s /Users/sethtipton/Documents/Sites/skills/capture-website-assets \
  /Users/sethtipton/.codex/skills/capture-website-assets
```

## Basic Usage

Run from the skill directory:

```bash
cd /Users/sethtipton/Documents/Sites/skills/capture-website-assets
npm run capture -- "https://example.com"
```

Default behavior:

- viewport width: `1440`
- viewport height: `1100`
- top crop height: `1000`
- output width for both images: `1200`
- output format: `webp`

Default output folder:

```text
./screenshots/<slug>/
```

Example output names for `https://example.com`:

```text
example-comhome-full.webp
example-comhome-top.webp
```

## Control the Browser Size

Use these flags:

- `--browser-width <px>`: viewport width before capture
- `--browser-height <px>`: viewport height before capture

Example:

```bash
npm run capture -- "https://example.com" \
  --browser-width 1440 \
  --browser-height 1100
```

Use `--browser-width` to control the layout breakpoint. This is the main setting for how the site renders.

Use `--browser-height` to control the initial visible viewport. This can affect sticky headers, lazy-loading, and how some popups appear.

## Control the First Screenshot Height

There are two screenshots:

- the **full-page** image: captures the entire rendered page height automatically
- the **top-section** image: crops the top part of the page using `--top-height`

Use:

- `--top-height <px>`: crop height for the top screenshot before resize

Example for a top `1000px` crop:

```bash
npm run capture -- "https://example.com" \
  --browser-width 1440 \
  --browser-height 1100 \
  --top-height 1000
```

Example for a taller hero crop:

```bash
npm run capture -- "https://example.com" \
  --browser-width 1600 \
  --browser-height 1200 \
  --top-height 1400
```

## Control Final Output Size

Use these flags:

- `--output-width <px>`: set both output images to the same width
- `--full-output-width <px>`: override width for full-page only
- `--top-output-width <px>`: override width for top crop only

Example, both outputs at `1200px` wide:

```bash
npm run capture -- "https://example.com" \
  --browser-width 1440 \
  --top-height 1000 \
  --output-width 1200
```

Example, full-page at `1600px` wide and top crop at `1200px` wide:

```bash
npm run capture -- "https://example.com" \
  --browser-width 1600 \
  --browser-height 1200 \
  --top-height 1000 \
  --full-output-width 1600 \
  --top-output-width 1200
```

## Control File Names and Output Folder

Use these flags:

- `--slug <value>`: folder and default file-name base
- `--output-dir <path>`: custom output folder
- `--full-name <name>`: full-page file name stem
- `--top-name <name>`: top-image file name stem

Example:

```bash
npm run capture -- "https://example.com" \
  --slug example-home \
  --output-dir ./screenshots/example-home \
  --full-name example-home-full \
  --top-name example-home-top
```

This will produce:

```text
./screenshots/example-home/example-home-full.webp
./screenshots/example-home/example-home-top.webp
```

## Example Commands

### Standard desktop capture

```bash
cd /Users/sethtipton/Documents/Sites/skills/capture-website-assets

npm run capture -- "https://example.com" \
  --browser-width 1440 \
  --browser-height 1100 \
  --top-height 1000 \
  --output-width 1200 \
  --slug example-home
```

### Larger desktop capture for more detail

```bash
npm run capture -- "https://example.com" \
  --browser-width 1600 \
  --browser-height 1200 \
  --top-height 1200 \
  --full-output-width 1600 \
  --top-output-width 1200 \
  --slug example-desktop
```

### Case-study asset set with explicit names

```bash
npm run capture -- "https://example.com" \
  --browser-width 1440 \
  --browser-height 1100 \
  --top-height 1000 \
  --output-width 1200 \
  --full-name example-fullpage \
  --top-name example-hero \
  --output-dir ./screenshots/example-case-study
```

## Handle Stubborn Popups or Chat Widgets

The script already removes many common selectors, but some sites need custom rules.

Use:

- `--wait-ms <ms>`: extra wait time after load and cleanup
- `--config <path>`: JSON file with custom selectors and blocked request patterns

Example with extra wait:

```bash
npm run capture -- "https://example.com" \
  --browser-width 1440 \
  --top-height 1000 \
  --wait-ms 1500
```

Example config file:

```json
{
  "blockRequestPatterns": ["intercom", "drift"],
  "hideSelectors": [".newsletter-popup", ".sticky-chat-button"],
  "clickSelectors": [".cookie-accept", ".modal-close"],
  "waitForSelectors": ["main"],
  "waitForTimeoutMs": 1000
}
```

Save that as `site-overrides.json`, then run:

```bash
npm run capture -- "https://example.com" \
  --browser-width 1440 \
  --top-height 1000 \
  --config ./site-overrides.json
```

See also:

- [`capture-config.md`](/Users/sethtipton/Documents/Sites/skills/capture-website-assets/references/capture-config.md)

## Full Flag Reference

```bash
npm run capture -- "<url>" \
  --browser-width <px> \
  --browser-height <px> \
  --top-height <px> \
  --output-width <px> \
  --full-output-width <px> \
  --top-output-width <px> \
  --quality <0-100> \
  --wait-ms <ms> \
  --slug <value> \
  --output-dir <path> \
  --config <path> \
  --full-name <name> \
  --top-name <name>
```

## Use From Codex

Because the skill is linked into `~/.codex/skills`, you can prompt Codex with requests like:

```text
Use capture-website-assets to capture https://example.com at 1440px browser width, 1100px browser height, with a 1000px top crop. Save both outputs at 1200px wide.
```

Or:

```text
Use capture-website-assets to capture https://example.com. If cookie banners or chat widgets remain, create a site override config and rerun.
```

## Recommended First Run

```bash
cd /Users/sethtipton/Documents/Sites/skills/capture-website-assets

npm run capture -- "https://example.com" \
  --browser-width 1440 \
  --browser-height 1100 \
  --top-height 1000 \
  --output-width 1200 \
  --slug example-home
```
