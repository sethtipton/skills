import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import {
  formatDateTimeInTimeZone,
  resolveDateStamp,
} from './lib/date.js';
import { readJsonFile, readYamlFile, writeJsonFile, writeTextFile } from './lib/io.js';
import {
  CONFIG_PATHS,
  STATE_PATHS,
  generatedLessonsPathForStamp,
  htmlReportPathForStamp,
  sourceNotesPathForStamp,
} from './lib/paths.js';
import {
  GeneratedLesson,
  GeneratedLessonsFile,
  PreferencesConfig,
  SourceHealthRecord,
  SourceNotesFile,
} from './lib/types.js';

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInlineMarkdown(value: string) {
  let output = escapeHtml(value);
  output = output.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2">$1</a>',
  );
  output = output.replace(/`([^`]+)`/g, '<code>$1</code>');
  return output;
}

function renderProse(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }

  const lines = trimmed.split('\n').map((line) => line.trim()).filter(Boolean);
  const isList = lines.every((line) => /^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line));

  if (isList) {
    return `<ul>${lines
      .map((line) => line.replace(/^[-*]\s+/, '').replace(/^\d+\.\s+/, ''))
      .map((line) => `<li>${renderInlineMarkdown(line)}</li>`)
      .join('')}</ul>`;
  }

  return trimmed
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${renderInlineMarkdown(paragraph.replace(/\n/g, ' '))}</p>`)
    .join('');
}

function parseCodeBlock(markdown: string) {
  const trimmed = markdown.trim();
  if (trimmed.startsWith('```')) {
    const lines = trimmed.split(/\r?\n/);
    const openingFence = lines.shift() ?? '```txt';
    const language = openingFence.replace(/^```/, '').trim() || 'txt';
    const lastLine = lines.at(-1)?.trim();
    if (lastLine === '```') {
      lines.pop();
    }

    return {
      language,
      code: lines.join('\n').trim(),
    };
  }

  return {
    language: 'txt',
    code: trimmed,
  };
}

function renderField(label: string, value?: string) {
  if (!value) {
    return '';
  }

  return `
    <section class="lesson-field">
      <h4>${escapeHtml(label)}</h4>
      ${renderProse(value)}
    </section>
  `;
}

function renderLessonSources(lesson: GeneratedLesson) {
  if (lesson.source_links.length === 0) {
    return '';
  }

  return `
    <section class="lesson-field">
      <h4>Source links</h4>
      <ul class="source-links">
        ${lesson.source_links
          .map(
            (link) => `
              <li><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></li>
            `,
          )
          .join('')}
      </ul>
    </section>
  `;
}

function renderReportNavigator(args: {
  recentReports: Array<{ stamp: string; htmlPath: string; fileUrl: string }>;
  stamp: string;
}) {
  const { recentReports, stamp } = args;
  if (recentReports.length === 0) {
    return '';
  }

  const currentIndex = recentReports.findIndex((report) => report.stamp === stamp);
  const safeIndex = currentIndex === -1 ? 0 : currentIndex;
  const newerReport = safeIndex > 0 ? recentReports[safeIndex - 1] : undefined;
  const olderReport =
    safeIndex >= 0 && safeIndex < recentReports.length - 1 ? recentReports[safeIndex + 1] : undefined;

  return `
    <section class="report-nav">
      ${
        olderReport
          ? `<a class="report-nav__arrow" href="${escapeHtml(olderReport.fileUrl)}" aria-label="View older report">&#8592;</a>`
          : '<span class="report-nav__arrow report-nav__arrow--disabled" aria-hidden="true">&#8592;</span>'
      }
      <div class="report-nav__center">
        <p class="eyebrow">Viewing report</p>
        <h2>${escapeHtml(stamp)}</h2>
        <div class="report-nav__recent">
          ${recentReports
            .map((report) =>
              report.stamp === stamp
                ? `<span class="report-nav__chip report-nav__chip--current">${escapeHtml(report.stamp)}</span>`
                : `<a class="report-nav__chip" href="${escapeHtml(report.fileUrl)}">${escapeHtml(report.stamp)}</a>`,
            )
            .join('')}
        </div>
      </div>
      ${
        newerReport
          ? `<a class="report-nav__arrow" href="${escapeHtml(newerReport.fileUrl)}" aria-label="View newer report">&#8594;</a>`
          : '<span class="report-nav__arrow report-nav__arrow--disabled" aria-hidden="true">&#8594;</span>'
      }
    </section>
  `;
}

function renderLessonCard(lesson: GeneratedLesson) {
  const code = parseCodeBlock(lesson.code_example);

  return `
    <details class="lesson-card" data-lesson-key="${escapeHtml(lesson.category)}">
      <summary class="lesson-card__summary">
        <div>
          <p class="lesson-card__eyebrow">${escapeHtml(lesson.category)}</p>
          <h2>${escapeHtml(lesson.title)}</h2>
        </div>
        <span class="lesson-card__toggle">Open</span>
      </summary>

      <div class="lesson-card__body">
        ${renderField('Why this matters', lesson.why_this_matters)}
        ${renderField('ELI5', lesson.eli5)}
        ${renderField("When you'd use it", lesson.when_youd_use_it)}

        <section class="lesson-field lesson-field--code">
          <div class="lesson-field__header">
            <h4>Code example</h4>
            <button class="copy-button" type="button" data-copy-code="${escapeHtml(
              lesson.category,
            )}">Copy</button>
          </div>
          <pre><code id="code-${escapeHtml(lesson.category)}" class="language-${escapeHtml(
            code.language,
          )}">${escapeHtml(code.code)}</code></pre>
        </section>

        ${renderField('Common mistake', lesson.common_mistake)}
        ${renderField('Modern best practice', lesson.modern_best_practice)}
        ${lesson.industry_signal ? renderField('Industry signal', lesson.industry_signal) : ''}
        ${renderLessonSources(lesson)}
        ${renderField('Connections', lesson.connections)}
        ${renderField('Practice task', lesson.practice_task)}
        ${renderField('One-sentence takeaway', lesson.takeaway)}
      </div>
    </details>
  `;
}

function renderSourceDigest(sourceNotes: SourceNotesFile, timeZone: string) {
  const curatedCount = sourceNotes.signals.length;
  const rawCount = sourceNotes.raw_signals?.length ?? curatedCount;
  const content =
    curatedCount > 0
      ? sourceNotes.signals
          .map((signal) => {
            const published = signal.published_at
              ? formatDateTimeInTimeZone(timeZone, signal.published_at)
              : 'No publish date';
            const scoreReasons =
              signal.score_reasons && signal.score_reasons.length > 0
                ? `<ul>${signal.score_reasons
                    .map((reason) => `<li>${escapeHtml(reason)}</li>`)
                    .join('')}</ul>`
                : '<p>No ranking notes recorded.</p>';
            const urls = [...new Set([signal.url, ...(signal.merged_urls ?? [])])];

            return `
              <article class="source-card">
                <div class="source-card__status">
                  <p class="eyebrow">${escapeHtml(signal.source_name)}</p>
                  <span class="status-pill status-pill--ingested">Score ${signal.signal_score ?? 0}</span>
                </div>
                <h3><a href="${escapeHtml(signal.url)}">${escapeHtml(signal.title)}</a></h3>
                <p class="source-card__meta">${escapeHtml(published)}</p>
                <p><strong>Primary source:</strong> ${escapeHtml(signal.source_id)}</p>
                <p><strong>Merged coverage:</strong> ${escapeHtml(
                  String(signal.duplicate_count ?? signal.merged_source_ids?.length ?? 1),
                )} item(s)</p>
                ${
                  signal.summary
                    ? `<p>${escapeHtml(signal.summary)}</p>`
                    : '<p>No summary was available for this item.</p>'
                }
                <details>
                  <summary>Why this signal was kept</summary>
                  ${scoreReasons}
                </details>
                <details>
                  <summary>Retrieved links</summary>
                  <ul class="source-links">
                    ${urls
                      .map((url) => `<li><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></li>`)
                      .join('')}
                  </ul>
                </details>
              </article>
            `;
          })
          .join('\n')
      : '<div class="empty-state">No source signals were recorded for this run.</div>';

  return `
    <details class="report-section report-section--collapsible">
      <summary class="section-heading section-heading--summary">
        <span>${curatedCount}</span>
        <h2>Retrieved study signals</h2>
      </summary>
      <p class="section-note">Curated signals: ${curatedCount}. Raw collected items before duplicate collapse: ${rawCount}.</p>
      <div class="source-grid">
        ${content}
      </div>
    </details>
  `;
}

function renderSourceHealth(sourceHealth: Record<string, SourceHealthRecord>) {
  const items = Object.entries(sourceHealth);
  const content =
    items.length > 0
      ? items
          .map(([id, health]) => {
            const tone = health.ok ? 'status-pill status-pill--ingested' : 'status-pill status-pill--fail';
            const detail = health.error ?? health.note ?? health.title ?? 'No additional detail';
            return `
              <article class="source-card">
                <div class="source-card__status">
                  <p class="eyebrow">${escapeHtml(id)}</p>
                  <span class="${tone}">${health.ok ? 'OK' : 'Issue'}</span>
                </div>
                <p>${escapeHtml(detail)}</p>
                <a href="${escapeHtml(health.final_url ?? health.source_url)}">${escapeHtml(
                  health.final_url ?? health.source_url,
                )}</a>
              </article>
            `;
          })
          .join('\n')
      : '<div class="empty-state">No source health records were written for this run.</div>';

  return `
    <details class="report-section report-section--collapsible">
      <summary class="section-heading section-heading--summary">
        <span>${items.length}</span>
        <h2>Source health</h2>
      </summary>
      <div class="source-grid">
        ${content}
      </div>
    </details>
  `;
}

function renderHtmlReport(args: {
  generatedLessons: GeneratedLessonsFile;
  recentReports: Array<{ stamp: string; htmlPath: string; fileUrl: string }>;
  sourceNotes: SourceNotesFile;
  sourceHealth: Record<string, SourceHealthRecord>;
  stamp: string;
  timeZone: string;
}) {
  const { generatedLessons, recentReports, sourceNotes, sourceHealth, timeZone } = args;
  const generatedAt = formatDateTimeInTimeZone(timeZone, generatedLessons.generated_at);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Daily Frontend Study Guide</title>
    <style>
      :root {
        color-scheme: light;
        --bg: #f5efe6;
        --surface: rgba(255, 252, 248, 0.88);
        --surface-strong: #fffaf2;
        --ink: #1f2521;
        --muted: #5d6a63;
        --line: rgba(50, 63, 56, 0.14);
        --accent: #2e6b5b;
        --accent-soft: rgba(46, 107, 91, 0.12);
        --highlight: #b97338;
        --shadow: 0 24px 80px rgba(39, 46, 41, 0.12);
        --radius: 3px;
      }

      * {
        box-sizing: border-box;
      }

      body {
        margin: 0;
        font-family: "Avenir Next", "Segoe UI", sans-serif;
        color: var(--ink);
        background:
          radial-gradient(circle at top left, rgba(185, 115, 56, 0.14), transparent 30%),
          radial-gradient(circle at top right, rgba(46, 107, 91, 0.16), transparent 26%),
          linear-gradient(180deg, #f8f3ec 0%, #efe6d8 100%);
      }

      main {
        width: min(1180px, calc(100% - 32px));
        margin: 32px auto 64px;
        display: grid;
        gap: 12px;
      }

      .hero,
      .report-section,
      .report-nav {
        background: var(--surface);
        border: 1px solid var(--line);
        border-radius: var(--radius);
        box-shadow: var(--shadow);
        backdrop-filter: blur(10px);
      }

      .hero {
        padding: 30px;
        display: grid;
        gap: 18px;
      }

      .hero h1 {
        margin: 0;
        font-size: clamp(2.6rem, 6vw, 4.6rem);
        line-height: 0.94;
        letter-spacing: -0.05em;
      }

      .report-section {
        padding: 22px;
        display: grid;
        gap: 16px;
      }

      .report-nav {
        padding: 18px 22px;
        display: grid;
        grid-template-columns: 56px minmax(0, 1fr) 56px;
        align-items: center;
        gap: 14px;
      }

      .report-nav__center {
        display: grid;
        gap: 10px;
        justify-items: center;
        text-align: center;
      }

      .report-nav__center h2 {
        margin: 0;
        font-size: 1.8rem;
        line-height: 1;
      }

      .report-nav__arrow {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 56px;
        height: 56px;
        border: 1px solid var(--line);
        border-radius: 3px;
        color: var(--ink);
        text-decoration: none;
        font-size: 1.8rem;
        background: rgba(255, 255, 255, 0.72);
      }

      .report-nav__arrow--disabled {
        color: rgba(31, 37, 33, 0.28);
      }

      .report-nav__recent {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 8px;
      }

      .report-nav__chip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 34px;
        padding: 6px 12px;
        border: 1px solid var(--line);
        border-radius: 3px;
        color: var(--ink);
        text-decoration: none;
        background: var(--surface-strong);
      }

      .report-nav__chip--current {
        border-color: rgba(46, 107, 91, 0.28);
        background: var(--accent-soft);
        color: var(--accent);
        font-weight: 700;
      }

      .section-note {
        margin: 0;
        color: var(--muted);
        line-height: 1.55;
      }

      .report-section--collapsible {
        gap: 0;
      }

      .report-section--collapsible[open] {
        gap: 16px;
      }

      .section-heading {
        display: flex;
        align-items: center;
        justify-content: flex-start;
        gap: 16px;
      }

      .section-heading--summary {
        cursor: pointer;
        list-style: none;
        user-select: none;
        position: relative;
        padding-right: 42px;
      }

      .section-heading--summary::-webkit-details-marker,
      .lesson-card__summary::-webkit-details-marker {
        display: none;
      }

      .section-heading--summary::after,
      .lesson-card__summary::after {
        content: "";
        position: absolute;
        right: 16px;
        top: 50%;
        width: 10px;
        height: 10px;
        border-right: 2px solid currentColor;
        border-bottom: 2px solid currentColor;
        transform: translateY(-65%) rotate(45deg);
        transition: transform 180ms ease, opacity 180ms ease;
        opacity: 0.72;
      }

      .report-section--collapsible[open] > .section-heading--summary::after,
      .lesson-card[open] > .lesson-card__summary::after {
        transform: translateY(-35%) rotate(225deg);
        opacity: 1;
      }

      .section-heading h2 {
        margin: 0;
        font-size: 1.3rem;
      }

      .section-heading span {
        min-width: 40px;
        padding: 6px 10px;
        border-radius: 3px;
        background: var(--accent-soft);
        color: var(--accent);
        text-align: center;
        font-weight: 700;
      }

      .lesson-list {
        display: grid;
        gap: 12px;
      }

      .lesson-card,
      .source-card {
        background: var(--surface-strong);
        border: 1px solid var(--line);
        border-radius: 3px;
      }

      .lesson-card {
        overflow: hidden;
      }

      .lesson-card__summary {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        align-items: center;
        position: relative;
        cursor: pointer;
        padding: 18px 48px 18px 18px;
      }

      .lesson-card__summary h2,
      .source-card h3 {
        margin: 6px 0 0;
        font-size: 1.2rem;
        line-height: 1.2;
      }

      .lesson-card__toggle {
        color: var(--muted);
        font-size: 0.88rem;
      }

      .lesson-card__body {
        padding: 18px;
        border-top: 1px solid var(--line);
        display: grid;
        gap: 14px;
      }

      .lesson-field {
        display: grid;
        gap: 8px;
      }

      .lesson-field h4 {
        margin: 0;
        font-size: 0.85rem;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--muted);
      }

      .lesson-field p,
      .lesson-field ul {
        margin: 0;
        line-height: 1.65;
      }

      .lesson-field ul {
        padding-left: 18px;
      }

      .source-links {
        overflow-wrap: anywhere;
      }

      .lesson-field a,
      .source-card a {
        color: var(--accent);
      }

      .lesson-field code {
        background: rgba(32, 37, 33, 0.06);
        padding: 2px 6px;
        border-radius: 3px;
      }

      .lesson-field--code pre {
        margin: 0;
        padding: 14px;
        overflow-x: auto;
        background: #17211d;
        color: #f4f1ea;
        border-radius: 3px;
        border: 1px solid rgba(255, 255, 255, 0.06);
      }

      .lesson-field__header {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        align-items: center;
      }

      .copy-button {
        border: 1px solid var(--line);
        background: rgba(255, 255, 255, 0.72);
        border-radius: 3px;
        padding: 8px 12px;
        font: inherit;
        cursor: pointer;
      }

      .source-grid {
        display: grid;
        gap: 12px;
      }

      .source-card {
        padding: 14px;
        display: grid;
        gap: 8px;
      }

      .source-card__meta,
      .eyebrow {
        margin: 0;
        color: var(--highlight);
        font-size: 0.8rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }

      .source-card__status {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }

      .status-pill {
        display: inline-flex;
        align-items: center;
        border-radius: 3px;
        padding: 6px 10px;
        font-size: 0.82rem;
        font-weight: 800;
      }

      .status-pill--ingested {
        background: rgba(46, 107, 91, 0.1);
        color: var(--accent);
      }

      .status-pill--fail {
        background: rgba(185, 115, 56, 0.12);
        color: var(--highlight);
      }

      .empty-state {
        padding: 22px;
        border: 1px dashed var(--line);
        border-radius: 3px;
        color: var(--muted);
      }

      @media (max-width: 640px) {
        main {
          width: min(100% - 18px, 100%);
          margin: 18px auto 40px;
        }

        .hero,
        .report-section {
          padding: 16px;
        }

        .lesson-card__summary {
          padding: 16px 40px 16px 16px;
        }
      }
    </style>
  </head>
  <body>
    <main>
      <section class="hero">
        <div>
          <p class="eyebrow">Daily Front-End Study Guide</p>
          <h1>Four front-end lessons</h1>
        </div>
      </section>

      ${renderReportNavigator({ recentReports, stamp: args.stamp })}

      <details class="report-section report-section--collapsible">
        <summary class="section-heading section-heading--summary">
          <span>${generatedLessons.lessons.length}</span>
          <h2>Today's lessons</h2>
        </summary>
        <div class="lesson-list">
          ${generatedLessons.lessons.map(renderLessonCard).join('\n')}
        </div>
      </details>

      ${renderSourceDigest(sourceNotes, timeZone)}
      ${renderSourceHealth(sourceHealth)}
    </main>

    <script>
      document.querySelectorAll('[data-copy-code]').forEach((button) => {
        button.addEventListener('click', async () => {
          const key = button.getAttribute('data-copy-code');
          const code = document.getElementById('code-' + key);
          if (!code) {
            return;
          }

          try {
            await navigator.clipboard.writeText(code.textContent || '');
            const original = button.textContent;
            button.textContent = 'Copied';
            setTimeout(() => {
              button.textContent = original;
            }, 1200);
          } catch (error) {
            console.error(error);
          }
        });
      });

      const lessonCards = [...document.querySelectorAll('[data-lesson-key]')];

      lessonCards.forEach((element) => {
        const toggleLabel = () => {
          const label = element.querySelector('.lesson-card__toggle');
          if (label) {
            label.textContent = element.open ? 'Open' : 'Closed';
          }
        };

        toggleLabel();
        element.addEventListener('toggle', toggleLabel);
      });

    </script>
  </body>
</html>`;
}

function shouldOpenInBrowser() {
  return (
    process.argv.includes('--open-in-browser') ||
    process.argv.includes('--open-in-chrome') ||
    process.argv.includes('--open') ||
    process.env.DAILY_FRONTEND_STUDY_OPEN_REPORT === '1'
  );
}

async function openInBrowser(filePath: string) {
  const launch = (command: string, args: string[]) =>
    new Promise<void>((resolve, reject) => {
      const child = spawn(command, args, { stdio: 'ignore' });
      child.on('error', reject);
      child.on('exit', (code) => {
        if (code === 0) {
          resolve();
          return;
        }

        reject(new Error(`${command} exited with code ${code}`));
      });
    });

  const fileUrl = pathToFileURL(filePath).href;
  const attempts: Array<[string, string[]]> =
    process.platform === 'darwin'
      ? [
          ['open', ['-b', 'com.google.Chrome', filePath]],
          ['open', ['-a', 'Google Chrome', filePath]],
          ['open', [filePath]],
          ['open', [fileUrl]],
        ]
      : [
          ['xdg-open', [filePath]],
          ['xdg-open', [fileUrl]],
        ];
  const errors: string[] = [];

  for (const [command, args] of attempts) {
    try {
      await launch(command, args);
      return { opened: true, fileUrl, errors };
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }

  return { opened: false, fileUrl, errors };
}

async function listRecentReports(limit: number) {
  try {
    const entries = await fs.readdir(STATE_PATHS.reportsDir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .map((name) => {
        const match = name.match(/^daily-frontend-(\d{4}-\d{2}-\d{2})\.html$/);
        if (!match) {
          return null;
        }

        const htmlPath = `${STATE_PATHS.reportsDir}/${name}`;
        return {
          stamp: match[1],
          htmlPath,
          fileUrl: pathToFileURL(htmlPath).href,
        };
      })
      .filter((entry): entry is { stamp: string; htmlPath: string; fileUrl: string } => Boolean(entry))
      .sort((left, right) => right.stamp.localeCompare(left.stamp))
      .slice(0, limit);
  } catch {
    return [];
  }
}

async function main() {
  const preferences = await readYamlFile<PreferencesConfig>(CONFIG_PATHS.preferences);
  const stamp = resolveDateStamp(preferences.preferences.timezone);
  const datedGeneratedLessons = await readJsonFile<GeneratedLessonsFile>(
    generatedLessonsPathForStamp(stamp),
  );
  const latestGeneratedLessons = await readJsonFile<GeneratedLessonsFile>(
    STATE_PATHS.latestGeneratedLessons,
  );
  const generatedLessons = datedGeneratedLessons ?? latestGeneratedLessons;
  const datedSourceNotes = await readJsonFile<SourceNotesFile>(sourceNotesPathForStamp(stamp));
  const latestSourceNotes = await readJsonFile<SourceNotesFile>(STATE_PATHS.latestSourceNotes);
  const sourceNotes = datedSourceNotes ?? latestSourceNotes;
  const sourceHealth =
    (await readJsonFile<Record<string, SourceHealthRecord>>(STATE_PATHS.sourceHealth)) ?? {};

  if (!generatedLessons) {
    throw new Error(
      `Generated lessons missing at ${STATE_PATHS.latestGeneratedLessons}. Run study-generate first.`,
    );
  }

  if (!sourceNotes) {
    throw new Error(
      `Source notes missing at ${sourceNotesPathForStamp(stamp)} or ${STATE_PATHS.latestSourceNotes}. Run study-collect first.`,
    );
  }

  const htmlPath = htmlReportPathForStamp(stamp);
  const recentReports = await listRecentReports(7);
  const html = renderHtmlReport({
    generatedLessons,
    recentReports,
    sourceNotes,
    sourceHealth,
    stamp,
    timeZone: preferences.preferences.timezone,
  });

  await writeTextFile(htmlPath, html);
  await writeJsonFile(STATE_PATHS.reportOpenPayload, {
    html_path: htmlPath,
    file_url: pathToFileURL(htmlPath).href,
    data_url: `data:text/html;base64,${Buffer.from(html, 'utf8').toString('base64')}`,
  });

  if (shouldOpenInBrowser()) {
    const openResult = await openInBrowser(htmlPath);
    if (openResult.opened) {
      console.log(`Opened styled report in browser: ${htmlPath}`);
    } else {
      console.warn(`Could not auto-open styled report. Open manually or with browser tools: ${openResult.fileUrl}`);
      if (openResult.errors.length > 0) {
        console.warn(`Browser launch attempts failed: ${openResult.errors.join(' | ')}`);
      }
    }
  }

  console.log(`Report file URL: ${pathToFileURL(htmlPath).href}`);
  console.log(`Report open payload: ${STATE_PATHS.reportOpenPayload}`);
  console.log(`Wrote HTML report to ${htmlPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
