#!/usr/bin/env node

import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';

const DEFAULT_BLOCK_PATTERNS = [
  'intercom',
  'drift',
  'crisp',
  'tidio',
  'hubspot',
  'zendesk',
  'freshchat',
  'tawk.to',
  'smartsupp',
  'livechat',
  'chatwoot',
];

const DEFAULT_HIDE_SELECTORS = [
  '#intercom-container',
  '#intercom-frame',
  '#hubspot-messages-iframe-container',
  '#hubspot-conversations-inline-parent',
  '#crisp-chatbox',
  '.crisp-client',
  '.intercom-lightweight-app',
  '.intercom-app',
  '.drift-frame-controller',
  '.drift-widget',
  '.zEWidget-launcher',
  '.zEWidget-webWidget',
  '.cookie-banner',
  '.cookie-consent',
  '.cookie-notice',
  '.consent-banner',
  '.consent-modal',
  '#onetrust-banner-sdk',
  '#CybotCookiebotDialog',
  '[data-testid*="cookie"]',
  '[id*="cookie" i]',
  '[class*="cookie" i]',
  '[id*="consent" i]',
  '[class*="consent" i]',
  'iframe[src*="intercom"]',
  'iframe[src*="crisp"]',
  'iframe[src*="drift"]',
  'iframe[src*="tidio"]',
  'iframe[src*="hubspot"]',
  'iframe[src*="zendesk"]',
];

const DEFAULT_CLICK_SELECTORS = [
  '#onetrust-accept-btn-handler',
  '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll',
  'button[aria-label*="close" i]',
  '[role="button"][aria-label*="close" i]',
  'button[title*="close" i]',
  'button:has-text("Accept")',
  'button:has-text("Accept all")',
  'button:has-text("I agree")',
  'button:has-text("Got it")',
  'button:has-text("Dismiss")',
  'button:has-text("Close")',
];

function printUsage() {
  console.error(`Usage:
  node ./scripts/capture-website-assets.mjs <url> [options]

Options:
  --browser-width <px>      Browser viewport width before capture (default: 1440)
  --browser-height <px>     Browser viewport height before capture (default: 1100)
  --theme <mode>            Browser color scheme: light, dark, or auto (default: light)
  --output-dir <path>       Directory for generated files (default: ./screenshots/<slug>)
  --slug <value>            Output slug override
  --top-height <px>         Crop height for the top-section image (default: 1000)
  --output-width <px>       Shared output width for both images (default: 1200)
  --full-output-width <px>  Full-page output width override
  --top-output-width <px>   Top-section output width override
  --quality <0-100>         WebP quality (default: 84)
  --wait-ms <ms>            Extra wait after load and cleanup
  --config <path>           JSON override file for selectors and waits
  --full-name <name>        Full-page file name stem (default: <slug>-full)
  --top-name <name>         Top-section file name stem (default: <slug>-top)`);
}

function parseNumber(value, flagName) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid value for ${flagName}: ${value}`);
  }
  return parsed;
}

function parseTheme(value, flagName) {
  if (value === 'light' || value === 'dark' || value === 'auto') {
    return value;
  }
  throw new Error(`Invalid value for ${flagName}: ${value}`);
}

function slugifyUrl(input) {
  const url = new URL(input);
  const pathname = url.pathname.replace(/\/+$/, '') || 'home';
  const raw = `${url.hostname}${pathname === '/' ? '/home' : pathname}`;
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function resolveCliArgs(argv) {
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    printUsage();
    process.exit(argv.length === 0 ? 1 : 0);
  }

  const options = {
    browserWidth: 1440,
    browserHeight: 1100,
    theme: 'light',
    topHeight: 1000,
    outputWidth: 1200,
    fullOutputWidth: null,
    topOutputWidth: null,
    quality: 84,
    waitMs: 0,
    outputDir: null,
    slug: null,
    configPath: null,
    fullName: null,
    topName: null,
    deprecatedFlags: [],
  };

  let url = null;

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) {
      if (url) {
        throw new Error(`Unexpected argument: ${token}`);
      }
      url = token;
      continue;
    }

    const nextValue = argv[index + 1];
    if (!nextValue || nextValue.startsWith('--')) {
      throw new Error(`Missing value for ${token}`);
    }

    switch (token) {
      case '--browser-width':
        options.browserWidth = parseNumber(nextValue, token);
        break;
      case '--browser-height':
        options.browserHeight = parseNumber(nextValue, token);
        break;
      case '--theme':
        options.theme = parseTheme(nextValue, token);
        break;
      case '--width':
        options.browserWidth = parseNumber(nextValue, token);
        options.deprecatedFlags.push(token);
        break;
      case '--height':
        options.browserHeight = parseNumber(nextValue, token);
        options.deprecatedFlags.push(token);
        break;
      case '--top-height':
        options.topHeight = parseNumber(nextValue, token);
        break;
      case '--output-width':
        options.outputWidth = parseNumber(nextValue, token);
        break;
      case '--full-output-width':
        options.fullOutputWidth = parseNumber(nextValue, token);
        break;
      case '--top-output-width':
        options.topOutputWidth = parseNumber(nextValue, token);
        break;
      case '--quality':
        options.quality = parseNumber(nextValue, token);
        break;
      case '--wait-ms':
        options.waitMs = parseNumber(nextValue, token);
        break;
      case '--output-dir':
        options.outputDir = nextValue;
        break;
      case '--slug':
        options.slug = nextValue;
        break;
      case '--config':
        options.configPath = nextValue;
        break;
      case '--full-name':
        options.fullName = nextValue;
        break;
      case '--top-name':
        options.topName = nextValue;
        break;
      default:
        throw new Error(`Unknown option: ${token}`);
    }

    index += 1;
  }

  if (!url) {
    throw new Error('A URL is required.');
  }

  const validatedUrl = new URL(url).toString();
  const slug = options.slug ?? slugifyUrl(validatedUrl);
  const outputDir =
    options.outputDir
      ? path.resolve(process.cwd(), options.outputDir)
      : path.resolve(process.cwd(), 'screenshots', slug);

  return {
    ...options,
    url: validatedUrl,
    slug,
    outputDir,
    fullOutputWidth: options.fullOutputWidth ?? options.outputWidth,
    topOutputWidth: options.topOutputWidth ?? options.outputWidth,
  };
}

async function readConfig(configPath) {
  if (!configPath) {
    return {
      blockRequestPatterns: [],
      hideSelectors: [],
      clickSelectors: [],
      waitForSelectors: [],
      waitForTimeoutMs: 0,
    };
  }

  const raw = await fs.readFile(path.resolve(process.cwd(), configPath), 'utf8');
  const parsed = JSON.parse(raw);
  return {
    blockRequestPatterns: Array.isArray(parsed.blockRequestPatterns)
      ? parsed.blockRequestPatterns
      : [],
    hideSelectors: Array.isArray(parsed.hideSelectors) ? parsed.hideSelectors : [],
    clickSelectors: Array.isArray(parsed.clickSelectors)
      ? parsed.clickSelectors
      : [],
    waitForSelectors: Array.isArray(parsed.waitForSelectors)
      ? parsed.waitForSelectors
      : [],
    waitForTimeoutMs:
      typeof parsed.waitForTimeoutMs === 'number' && parsed.waitForTimeoutMs > 0
        ? parsed.waitForTimeoutMs
        : 0,
  };
}

async function tryWaitForStablePage(page) {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForLoadState('load').catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 7000 }).catch(() => {});
  await page
    .evaluate(async () => {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }
    })
    .catch(() => {});
}

async function clickVisibleMatches(page, selectors) {
  for (const selector of selectors) {
    const locator = page.locator(selector);
    const count = await locator.count();
    for (let index = 0; index < count; index += 1) {
      const target = locator.nth(index);
      if (await target.isVisible().catch(() => false)) {
        await target.click({ timeout: 1000 }).catch(() => {});
      }
    }
  }
}

async function removeSelectors(page, selectors) {
  await page.evaluate((targets) => {
    for (const selector of targets) {
      for (const element of document.querySelectorAll(selector)) {
        element.remove();
      }
    }
  }, selectors);
}

async function scrollPage(page) {
  await page.evaluate(async () => {
    const step = Math.max(window.innerHeight * 0.8, 400);
    const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
    for (let position = 0; position < document.body.scrollHeight; position += step) {
      window.scrollTo(0, position);
      await delay(120);
    }
    window.scrollTo(0, document.body.scrollHeight);
    await delay(250);
    window.scrollTo(0, 0);
  });
}

async function waitForCustomSelectors(page, selectors) {
  for (const selector of selectors) {
    await page.waitForSelector(selector, { timeout: 5000 }).catch(() => {});
  }
}

async function collectOutputInfo(filePath) {
  const [metadata, stats] = await Promise.all([
    sharp(filePath).metadata(),
    fs.stat(filePath),
  ]);
  return {
    filePath,
    width: metadata.width,
    height: metadata.height,
    bytes: stats.size,
  };
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  return `${(kb / 1024).toFixed(2)} MB`;
}

async function main() {
  const options = resolveCliArgs(process.argv.slice(2));
  const config = await readConfig(options.configPath);

  if (options.deprecatedFlags.length > 0) {
    const deprecatedFlags = [...new Set(options.deprecatedFlags)].join(', ');
    console.warn(
      `Deprecated flag(s) used: ${deprecatedFlags}. Use --browser-width and --browser-height instead.`,
    );
  }

  const blockPatterns = [
    ...DEFAULT_BLOCK_PATTERNS,
    ...config.blockRequestPatterns,
  ].map((value) => value.toLowerCase());
  const hideSelectors = [...DEFAULT_HIDE_SELECTORS, ...config.hideSelectors];
  const clickSelectors = [...DEFAULT_CLICK_SELECTORS, ...config.clickSelectors];

  await fs.mkdir(options.outputDir, { recursive: true });

  const browser = await chromium.launch({
    headless: true,
  });

  const context = await browser.newContext({
    viewport: {
      width: options.browserWidth,
      height: options.browserHeight,
    },
    ...(options.theme === 'auto' ? {} : { colorScheme: options.theme }),
    reducedMotion: 'reduce',
    javaScriptEnabled: true,
    serviceWorkers: 'block',
  });

  await context.route('**/*', async (route) => {
    const requestUrl = route.request().url().toLowerCase();
    if (blockPatterns.some((pattern) => requestUrl.includes(pattern))) {
      await route.abort();
      return;
    }
    await route.continue();
  });

  const page = await context.newPage();
  page.on('dialog', async (dialog) => {
    await dialog.dismiss().catch(() => {});
  });

  try {
    await page.goto(options.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await tryWaitForStablePage(page);
    await clickVisibleMatches(page, clickSelectors);
    await removeSelectors(page, hideSelectors);
    await waitForCustomSelectors(page, config.waitForSelectors);
    await scrollPage(page);
    await tryWaitForStablePage(page);
    await clickVisibleMatches(page, clickSelectors);
    await removeSelectors(page, hideSelectors);

    const combinedWaitMs = options.waitMs + config.waitForTimeoutMs;
    if (combinedWaitMs > 0) {
      await page.waitForTimeout(combinedWaitMs);
    }

    const masterPng = await page.screenshot({
      fullPage: true,
      type: 'png',
      animations: 'disabled',
      caret: 'hide',
    });

    const master = sharp(masterPng);
    const masterMetadata = await master.metadata();
    if (!masterMetadata.width || !masterMetadata.height) {
      throw new Error('Unable to read screenshot dimensions.');
    }

    const fullStem = options.fullName ?? `${options.slug}-full`;
    const topStem = options.topName ?? `${options.slug}-top`;
    const fullPath = path.resolve(options.outputDir, `${fullStem}.webp`);
    const topPath = path.resolve(options.outputDir, `${topStem}.webp`);

    await master
      .clone()
      .resize({ width: options.fullOutputWidth, withoutEnlargement: true })
      .webp({ quality: options.quality, effort: 6 })
      .toFile(fullPath);

    await master
      .clone()
      .extract({
        left: 0,
        top: 0,
        width: masterMetadata.width,
        height: Math.min(options.topHeight, masterMetadata.height),
      })
      .resize({ width: options.topOutputWidth, withoutEnlargement: true })
      .webp({ quality: options.quality, effort: 6 })
      .toFile(topPath);

    const [fullInfo, topInfo] = await Promise.all([
      collectOutputInfo(fullPath),
      collectOutputInfo(topPath),
    ]);

    console.log(`Viewport: ${options.browserWidth}x${options.browserHeight}`);
    console.log(`Theme: ${options.theme}`);
    console.log(`Full: ${fullInfo.filePath} (${fullInfo.width}x${fullInfo.height}, ${formatBytes(fullInfo.bytes)})`);
    console.log(`Top: ${topInfo.filePath} (${topInfo.width}x${topInfo.height}, ${formatBytes(topInfo.bytes)})`);
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
