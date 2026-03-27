import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { readJsonFile, readYamlFile, writeJsonFile, writeTextFile } from './lib/io.js';
import { buildCleanedPostingView } from './lib/posting-cleanup.js';
import { CONFIG_PATHS, STATE_PATHS, runBundleDirForGeneratedAt, runBundlePathForGeneratedAt } from './lib/paths.js';
import {
  EvaluatedJob,
  FetchManifest,
  FetchManifestSource,
  RawJobRecord,
  RejectedJobRecord,
  SourceQaSnapshot,
} from './lib/types.js';

function renderJob(job: EvaluatedJob) {
  const compensation = job.job.compensation ? ` | ${job.job.compensation}` : '';
  const employmentType = job.job.employment_type ? ` | ${job.job.employment_type}` : '';
  return [
    `- ${job.job.title} | ${job.job.company ?? 'Unknown company'} | ${job.job.location ?? 'Unknown location'}${compensation}${employmentType}`,
    `  Source: ${job.job.source_name} | Score: ${job.score} | Confidence: ${job.confidence.toFixed(2)}`,
    `  Why it matched: ${job.why_it_matched.join('; ')}`,
    `  Why it might not: ${job.why_it_might_not.length > 0 ? job.why_it_might_not.join('; ') : 'No major concerns recorded'}`,
    `  Apply: ${job.job.canonical_url ?? job.job.url}`,
    `  Canonical job ID: ${job.canonical_job_id}`,
  ].join('\n');
}

function section(title: string, jobs: EvaluatedJob[]) {
  if (jobs.length === 0) {
    return `## ${title}\n\n- None\n`;
  }

  return `## ${title}\n\n${jobs.map(renderJob).join('\n\n')}\n`;
}

function escapeHtml(input: string) {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatGeneratedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/New_York',
    timeZoneName: 'short',
  }).format(date);
}

function dateStampInTimeZone(value: string, timeZone: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value.slice(0, 10);
  }

  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function formatBucketLabel(bucket: EvaluatedJob['fit_bucket']) {
  if (bucket === 'strong_match') return 'Strong match';
  if (bucket === 'stretch_match') return 'Stretch match';
  return 'Quick look';
}

function jobMetaItems(job: EvaluatedJob) {
  return [
    job.job.company ?? 'Unknown company',
    job.job.location ?? 'Unknown location',
    job.job.compensation,
    job.job.employment_type,
  ].filter(Boolean);
}

function formatSourceUrl(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

interface SourceIngestionSummary {
  rawCount: number;
  surfacedCount: number;
}

function summarizeSourceIngestion(rawJobs: RawJobRecord[], evaluatedJobs: EvaluatedJob[]) {
  const summary: Record<string, SourceIngestionSummary> = {};

  for (const job of rawJobs) {
    const current = summary[job.source_id] ?? { rawCount: 0, surfacedCount: 0 };
    current.rawCount += 1;
    summary[job.source_id] = current;
  }

  for (const job of evaluatedJobs) {
    const current = summary[job.job.source_id] ?? { rawCount: 0, surfacedCount: 0 };
    current.surfacedCount += 1;
    summary[job.job.source_id] = current;
  }

  return summary;
}

function formatJobCount(count: number, label: string) {
  return `${count} ${label}${count === 1 ? '' : 's'}`;
}

function formatYieldTrend(
  metrics?: SourceQaSnapshot['sources'][string],
) {
  if (!metrics) {
    return null;
  }

  if (metrics.yield_trend === 'insufficient_history') {
    return 'trend n/a';
  }

  const average = metrics.recent_average_raw_count;
  const averageText = average === null ? 'n/a' : average.toFixed(1);
  return `trend ${metrics.yield_trend} vs ${averageText} avg`;
}

function normalizeJobSummary(value: string) {
  return value
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitCamelBoundaries(value: string) {
  return value
    .replace(/([a-z])([A-Z][a-z])/g, '$1\n$2')
    .replace(/([a-z])([A-Z]{2,})/g, '$1\n$2');
}

function insertHeadingBreaks(value: string) {
  const headings = [
    'About the role',
    'About you',
    'Overview',
    'Responsibilities',
    'What you will do',
    "What you'll do",
    'What you bring',
    'What we look for',
    'Requirements',
    'Required qualifications',
    'Preferred qualifications',
    'Nice to have',
    'Bonus points',
    'Benefits',
    'Compensation',
    'Why join',
    'What we offer',
    'Top skills',
    'About the team',
  ];

  let output = value;
  for (const heading of headings) {
    const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    output = output.replace(new RegExp(`\\s*${escaped}\\s*:?[ \\t]*`, 'gi'), `\n\n${heading}\n`);
  }

  return output;
}

function isHeadingLike(line: string) {
  const trimmed = line.trim().replace(/:$/, '');
  if (!trimmed || trimmed.length > 48) {
    return false;
  }

  return /^[A-Z][A-Za-z0-9/&+,' -]+$/.test(trimmed);
}

function splitSummarySentenceRuns(value: string) {
  return value
    .replace(/([.!?])\s+(?=[A-Z][a-z]{2,}\b)/g, '$1\n')
    .replace(/([a-z0-9)])\s+(?=(?:Responsibilities|Requirements|Benefits|Compensation|About the role|What you|What we|Nice to have|Top skills)\b)/g, '$1\n');
}

function isLikelyBulletLine(line: string) {
  if (/^[-*•]\s+/.test(line)) {
    return true;
  }

  return /^(Build|Design|Develop|Lead|Own|Drive|Partner|Collaborate|Improve|Create|Ship|Mentor|Support|Manage|Ensure|Contribute|Maintain|Work|Experience|Strong|Deep|Proven|Ability|Familiarity|Knowledge|Comfort|Excellent|Bonus|Must|Should|Can)\b/.test(
    line,
  );
}

function formatJobSummary(summary: string) {
  const normalized = splitSummarySentenceRuns(
    insertHeadingBreaks(splitCamelBoundaries(normalizeJobSummary(summary))),
  );

  const lines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return '<p class="job-summary__paragraph">No summary captured for this job.</p>';
  }

  const blocks: string[] = [];
  let paragraphBuffer: string[] = [];
  let bulletBuffer: string[] = [];

  const flushParagraph = () => {
    if (paragraphBuffer.length === 0) {
      return;
    }
    blocks.push(
      `<p class="job-summary__paragraph">${escapeHtml(paragraphBuffer.join(' '))}</p>`,
    );
    paragraphBuffer = [];
  };

  const flushBullets = () => {
    if (bulletBuffer.length === 0) {
      return;
    }
    blocks.push(
      `<ul class="job-summary__list">${bulletBuffer
        .map((item) => `<li>${escapeHtml(item.replace(/^[-*•]\s+/, ''))}</li>`)
        .join('')}</ul>`,
    );
    bulletBuffer = [];
  };

  for (const line of lines) {
    if (isHeadingLike(line)) {
      flushParagraph();
      flushBullets();
      blocks.push(`<h4 class="job-summary__heading">${escapeHtml(line.replace(/:$/, ''))}</h4>`);
      continue;
    }

    if (isLikelyBulletLine(line)) {
      flushParagraph();
      bulletBuffer.push(line);
      continue;
    }

    flushBullets();
    paragraphBuffer.push(line);
  }

  flushParagraph();
  flushBullets();

  return blocks.join('');
}

function renderCleanedPostingText(summary: string) {
  const lines = summary
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return '<p class="job-summary__paragraph">No cleaned posting text available.</p>';
  }

  const blocks: string[] = [];
  let bulletBuffer: string[] = [];

  const flushBullets = () => {
    if (bulletBuffer.length === 0) {
      return;
    }

    blocks.push(
      `<ul class="job-summary__list">${bulletBuffer
        .map((item) => `<li>${escapeHtml(item.replace(/^[-*•]\s+/, ''))}</li>`)
        .join('')}</ul>`,
    );
    bulletBuffer = [];
  };

  for (const line of lines) {
    if (isHeadingLike(line)) {
      flushBullets();
      blocks.push(`<h4 class="job-summary__heading">${escapeHtml(line.replace(/:$/, ''))}</h4>`);
      continue;
    }

    if (/^[-*•]\s+/.test(line)) {
      bulletBuffer.push(line);
      continue;
    }

    flushBullets();
    blocks.push(`<p class="job-summary__paragraph">${escapeHtml(line)}</p>`);
  }

  flushBullets();

  return blocks.join('');
}

function renderJobCard(job: EvaluatedJob) {
  const concerns =
    job.why_it_might_not.length > 0 ? job.why_it_might_not.join('; ') : 'No major concerns recorded';
  const applyUrl = job.job.canonical_url ?? job.job.url;
  const metaItems = jobMetaItems(job);
  const sourceUrl = job.job.url;
  const summary = job.job.summary ?? job.job.raw_text ?? 'No summary captured for this job.';
  const cleaned = buildCleanedPostingView(summary);
  const verificationLines = [
    `method: ${job.job.verification_method ?? 'unknown'}`,
    `checked: ${job.job.verification_checked_at ?? 'unknown'}`,
    `final URL: ${job.job.verification_final_url ?? applyUrl}`,
    job.job.verification_note ? `note: ${job.job.verification_note}` : null,
  ].filter(Boolean);

  return `
    <article class="job-card is-collapsed" data-job-card>
      <div class="job-card__header" data-job-card-header role="button" tabindex="0" aria-expanded="false">
        <div class="job-card__summary">
          <h3>${escapeHtml(job.job.title)}</h3>
          <ul class="meta">
            ${metaItems.map((item) => `<li>${escapeHtml(String(item))}</li>`).join('\n')}
          </ul>
        </div>
        <div class="score-pill">
          <span>${job.score}</span>
          <small>${job.confidence.toFixed(2)} conf</small>
        </div>
        <div class="job-card__action">
          <a class="button button--primary" href="${escapeHtml(applyUrl)}" target="_blank" rel="noreferrer noopener">Open listing</a>
          <a class="job-card__source-link" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noreferrer noopener">${escapeHtml(formatSourceUrl(sourceUrl))}</a>
        </div>
      </div>
      <div class="job-card__body" data-job-card-body>
        <div class="job-summary">
          ${
            cleaned.roleSummary.length > 0
              ? `
                <div class="job-summary__section">
                  <h4 class="job-summary__heading">Role summary</h4>
                  <ul class="job-summary__list">
                    ${cleaned.roleSummary.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
                  </ul>
                </div>
              `
              : `<div class="job-summary__section">${formatJobSummary(summary)}</div>`
          }
          ${
            cleaned.responsibilities.length > 0
              ? `
                <div class="job-summary__section">
                  <h4 class="job-summary__heading">Core responsibilities</h4>
                  <ul class="job-summary__list">
                    ${cleaned.responsibilities.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
                  </ul>
                </div>
              `
              : ''
          }
          ${
            cleaned.requirements.length > 0
              ? `
                <div class="job-summary__section">
                  <h4 class="job-summary__heading">Required qualifications</h4>
                  <ul class="job-summary__list">
                    ${cleaned.requirements.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
                  </ul>
                </div>
              `
              : ''
          }
          ${
            cleaned.niceToHave.length > 0
              ? `
                <div class="job-summary__section">
                  <h4 class="job-summary__heading">Nice to have</h4>
                  <ul class="job-summary__list">
                    ${cleaned.niceToHave.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
                  </ul>
                </div>
              `
              : ''
          }
          ${
            cleaned.topSkills.length > 0 || cleaned.constraints.length > 0 || cleaned.compensation.length > 0
              ? `
                <div class="job-highlight-grid">
                  ${
                    cleaned.topSkills.length > 0
                      ? `
                        <div class="job-highlight-card">
                          <h4 class="job-summary__heading">Top skills</h4>
                          <ul class="job-summary__list">
                            ${cleaned.topSkills.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
                          </ul>
                        </div>
                      `
                      : ''
                  }
                  ${
                    cleaned.constraints.length > 0
                      ? `
                        <div class="job-highlight-card">
                          <h4 class="job-summary__heading">Constraints / warnings</h4>
                          <ul class="job-summary__list">
                            ${cleaned.constraints.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
                          </ul>
                        </div>
                      `
                      : ''
                  }
                  ${
                    cleaned.compensation.length > 0
                      ? `
                        <div class="job-highlight-card">
                          <h4 class="job-summary__heading">Compensation / offer</h4>
                          <ul class="job-summary__list">
                            ${cleaned.compensation.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
                          </ul>
                        </div>
                      `
                      : ''
                  }
                </div>
              `
              : ''
          }
          <details class="job-raw-details">
            <summary class="job-raw-details__summary">Full cleaned posting text</summary>
            <div class="job-summary">${renderCleanedPostingText(cleaned.cleanedText)}</div>
          </details>
        </div>
        <dl class="job-details">
          <div>
            <dt>Why it matched</dt>
            <dd>${escapeHtml(job.why_it_matched.join('; '))}</dd>
          </div>
          <div>
            <dt>Why it might not</dt>
            <dd>${escapeHtml(concerns)}</dd>
          </div>
          <div>
            <dt>Source metadata</dt>
            <dd>${escapeHtml(
              [
                `source_id: ${job.job.source_id}`,
                `canonical_job_id: ${job.canonical_job_id}`,
                job.job.external_job_id ? `external_job_id: ${job.job.external_job_id}` : null,
                job.job.posted_at ? `posted_at: ${job.job.posted_at}` : null,
              ]
                .filter(Boolean)
                .join(' | '),
            )}</dd>
          </div>
          <div>
            <dt>Verification</dt>
            <dd>${escapeHtml(verificationLines.join(' | '))}</dd>
          </div>
        </dl>
      </div>
    </article>
  `;
}

function rejectedJobUrl(job: RejectedJobRecord) {
  const parts = job.canonical_job_id.split('::');
  const candidate = parts[parts.length - 1]?.trim();
  if (candidate && /^https?:\/\//.test(candidate)) {
    return candidate;
  }
  return null;
}

function renderHtmlSection(title: string, jobs: EvaluatedJob[]) {
  const content =
    jobs.length > 0
      ? jobs.map(renderJobCard).join('\n')
      : '<div class="empty-state">No roles landed in this section.</div>';

  return `
    <details class="report-section report-section--collapsible">
      <summary class="section-heading section-heading--summary">
        <span>${jobs.length}</span>
        <h2>${escapeHtml(title)}</h2>
      </summary>
      ${content}
    </details>
  `;
}

async function readRejectedJobs() {
  try {
    const raw = await fs.readFile(STATE_PATHS.rejectedJobs, 'utf8');
    return raw
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as RejectedJobRecord);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

function parseRejectedContext(
  job: RejectedJobRecord,
  thresholds: { minimum_total_score: number; minimum_confidence: number },
) {
  if (job.rejected_by === 'ranking_threshold') {
    const score = job.reason.match(/Score\s+(\d+)/i)?.[1];
    return {
      key: 'ranking_threshold',
      label: `Below minimum match score (${thresholds.minimum_total_score}+ required)`,
      detail: score ? `score ${score} of required ${thresholds.minimum_total_score}` : job.reason,
    };
  }

  if (job.rejected_by === 'confidence_threshold') {
    const confidence = job.reason.match(/Confidence\s+([0-9.]+)/i)?.[1];
    return {
      key: 'confidence_threshold',
      label: `Below minimum confidence (${thresholds.minimum_confidence.toFixed(2)}+ required)`,
      detail: confidence
        ? `confidence ${confidence} of required ${thresholds.minimum_confidence.toFixed(2)}`
        : job.reason,
    };
  }

  if (job.rejected_by === 'authenticity_gate') {
    if (job.reason === 'Listing appears to be closed or expired') {
      return {
        key: 'listing_closed_or_expired',
        label: 'Listing appears closed or expired',
        detail: job.reason,
      };
    }

    if (job.reason === 'Live verification failed') {
      return {
        key: 'live_verification_failed',
        label: 'Live verification failed',
        detail: job.reason,
      };
    }
  }

  if (job.rejected_by === 'eligibility_gate' && job.reason.startsWith('Matched hard-negative pattern:')) {
    return {
      key: 'matched_hard_negative_pattern',
      label: 'Matched exclusion rule',
      detail: job.reason.replace('Matched hard-negative pattern: ', 'rule: '),
    };
  }

  return {
    key: `${job.rejected_by}:${job.reason}`,
    label: job.reason,
    detail: job.reason,
  };
}

function groupRejectedJobs(
  rejectedJobs: RejectedJobRecord[],
  thresholds: { minimum_total_score: number; minimum_confidence: number },
) {
  const grouped = new Map<string, { label: string; jobs: Array<RejectedJobRecord & { display_detail: string }> }>();
  for (const job of rejectedJobs) {
    const context = parseRejectedContext(job, thresholds);
    const existing = grouped.get(context.key) ?? { label: context.label, jobs: [] };
    existing.jobs.push({ ...job, display_detail: context.detail });
    grouped.set(context.key, existing);
  }

  return [...grouped.entries()]
    .sort((left, right) => right[1].jobs.length - left[1].jobs.length)
    .map(([, value]) => value);
}

function renderRejectedSummary(
  rejectedJobs: RejectedJobRecord[],
  thresholds: { minimum_total_score: number; minimum_confidence: number },
) {
  const items = groupRejectedJobs(rejectedJobs, thresholds);
  if (items.length === 0) {
    return '<div class="empty-state">No rejected jobs were recorded for this run.</div>';
  }

  return `
    <div class="rejection-summary">
      ${items
        .map(
          (item) => `
            <details class="rejection-group">
              <summary class="rejection-group__summary">
                <span class="rejection-group__label">${escapeHtml(item.label)}</span>
                <span class="rejection-group__count">${item.jobs.length}</span>
              </summary>
              <div class="rejection-group__content">
                <ul class="rejection-list">
                  ${item.jobs
                    .map(
                      (job) => `
                        <li class="rejection-item">
                          <p class="rejection-item__line">
                            <span class="rejection-item__title">
                              ${
                                rejectedJobUrl(job)
                                  ? `<a href="${escapeHtml(rejectedJobUrl(job) ?? '#')}" target="_blank" rel="noreferrer noopener">${escapeHtml(job.title)}</a>`
                                  : escapeHtml(job.title)
                              }
                            </span>
                            <span class="rejection-item__meta"> | ${escapeHtml(job.company ?? 'Unknown company')} | ${escapeHtml(job.source_id)} | ${escapeHtml(job.display_detail)}</span>
                            ${
                              rejectedJobUrl(job)
                                ? ` <a class="rejection-item__open" href="${escapeHtml(rejectedJobUrl(job) ?? '#')}" target="_blank" rel="noreferrer noopener">Open listing</a>`
                                : ''
                            }
                          </p>
                        </li>
                      `,
                    )
                    .join('\n')}
                </ul>
              </div>
            </details>
          `,
        )
        .join('\n')}
    </div>
  `;
}

function sourceIssueCount(
  sourceHealth: Record<string, Record<string, unknown>>,
  sourceQa: SourceQaSnapshot | null,
) {
  const issueIds = new Set<string>();

  for (const [sourceId, value] of Object.entries(sourceHealth)) {
    if (value.ok !== true) {
      issueIds.add(sourceId);
    }
  }

  for (const [sourceId, metrics] of Object.entries(sourceQa?.sources ?? {})) {
    if (metrics.alerts.length > 0 || metrics.warnings.length > 0) {
      issueIds.add(sourceId);
    }
  }

  return issueIds.size;
}

function renderSourceIssues(
  sourceHealth: Record<string, Record<string, unknown>>,
  sourceQa: SourceQaSnapshot | null,
) {
  const issueIds = [...new Set([
    ...Object.entries(sourceHealth)
      .filter(([, value]) => value.ok !== true)
      .map(([sourceId]) => sourceId),
    ...Object.entries(sourceQa?.sources ?? {})
      .filter(([, metrics]) => metrics.alerts.length > 0 || metrics.warnings.length > 0)
      .map(([sourceId]) => sourceId),
  ])];

  if (issueIds.length === 0) {
    return '<div class="empty-state">No source issues were recorded for this run.</div>';
  }

  return `
    <div class="source-grid">
      ${issueIds
        .map((id) => {
          const value = sourceHealth[id];
          const metrics = sourceQa?.sources[id];
          const title = String(value?.title ?? id);
          const mode = String(value?.mode ?? (metrics ? 'qa' : 'unknown'));
          const finalUrl = String(value?.final_url ?? '#');
          const notes = [
            value && value.ok !== true ? String(value.note ?? value.error ?? 'Source reported an error.') : null,
            value?.ok === true && value.note ? String(value.note) : null,
            ...(metrics?.alerts ?? []),
            ...(metrics?.warnings ?? []),
          ].filter((note, index, all) => Boolean(note) && all.indexOf(note) === index) as string[];
          const trend = formatYieldTrend(metrics);

          return `
            <article class="source-card">
              <p class="eyebrow">${escapeHtml(mode)}</p>
              <h3>${escapeHtml(title)}</h3>
              ${notes.map((note) => `<p>${escapeHtml(note)}</p>`).join('')}
              ${trend ? `<p>${escapeHtml(trend)}</p>` : ''}
              ${value?.final_url ? `<a href="${escapeHtml(finalUrl)}">${escapeHtml(id)}</a>` : `<p>${escapeHtml(id)}</p>`}
            </article>
          `;
        })
        .join('\n')}
    </div>
  `;
}

function sourceStatusFor(
  value: Record<string, unknown> | undefined,
  ingestion: SourceIngestionSummary,
  qaMetrics?: SourceQaSnapshot['sources'][string],
) {
  if (ingestion.rawCount > 0) {
    const details = [
      `${formatJobCount(ingestion.rawCount, 'raw job')} ingested.`,
      `${formatJobCount(ingestion.surfacedCount, 'surfaced job')} after ranking.`,
    ];

    if (!value || Object.keys(value).length === 0) {
      details.push('No browser or HTTP health record was written.');
    } else if (value.ok === true && !value.note) {
      details.push('Health check passed.');
      } else {
        details.push(
          String(value.note ?? value.error ?? value.title ?? 'Health check reported an issue.'),
        );
      }

      if (qaMetrics) {
        const qaNotes = [...qaMetrics.alerts, ...qaMetrics.warnings];
        const trend = formatYieldTrend(qaMetrics);
        if (trend) {
          details.push(trend);
        }
        if (qaNotes.length > 0) {
          details.push(qaNotes.join(' '));
        }
      }

    return {
      key: 'ingested',
      label: 'Ingested',
      className: 'status-pill status-pill--ingested',
      detail: details.join(' '),
    };
  }

  if (!value || Object.keys(value).length === 0) {
    return {
      key: 'unchecked',
      label: 'Unchecked',
      className: 'status-pill status-pill--unchecked',
      detail: 'No source-health record was written for this source.',
    };
  }

  if (value.ok === true && !value.note) {
    return {
      key: 'checked_no_ingestion',
      label: 'Checked, no ingestion',
      className: 'status-pill status-pill--checked-no-ingestion',
      detail: `Checked successfully, but 0 jobs were written to raw-jobs.json.${qaMetrics ? ` ${[formatYieldTrend(qaMetrics), ...qaMetrics.alerts, ...qaMetrics.warnings].filter(Boolean).join(' ')}` : ''}`,
    };
  }

  return {
    key: 'fail',
    label: 'Fail',
    className: 'status-pill status-pill--fail',
    detail: String(value.note ?? value.error ?? value.title ?? 'Source reported an error.'),
  };
}

function renderSourceStatusList(
  sources: FetchManifestSource[],
  sourceHealth: Record<string, Record<string, unknown>>,
  sourceIngestion: Record<string, SourceIngestionSummary>,
  sourceQa: SourceQaSnapshot | null,
) {
  if (sources.length === 0) {
    return '';
  }

  const groups = {
    ingested: [] as string[],
    checked_no_ingestion: [] as string[],
    fail: [] as string[],
    unchecked: [] as string[],
  };

  for (const source of sources) {
    const health = sourceHealth[source.id];
    const ingestion = sourceIngestion[source.id] ?? { rawCount: 0, surfacedCount: 0 };
    const qaMetrics = sourceQa?.sources[source.id];
    const status = sourceStatusFor(health, ingestion, qaMetrics);
    const url = String(health?.final_url ?? source.url ?? '#');
    const mode = String(health?.mode ?? source.fetch_mode ?? 'unknown');
    const trend = formatYieldTrend(qaMetrics);
    const meta = [
      source.id,
      source.collection_policy,
      source.automation_policy,
      mode,
      `${ingestion.rawCount} raw`,
      `${ingestion.surfacedCount} surfaced`,
      trend,
    ]
      .filter(Boolean)
      .join(' • ');

    groups[status.key as keyof typeof groups].push(`
      <li class="source-status__item">
        <div class="source-status__main">
          <div>
            <p class="source-status__name">${escapeHtml(source.name)}</p>
            <p class="source-status__meta">${escapeHtml(meta)}</p>
          </div>
          <span class="${status.className}">${status.label}</span>
        </div>
        <p class="source-status__detail">${escapeHtml(status.detail)}</p>
        <a class="source-status__link" href="${escapeHtml(url)}">${escapeHtml(url)}</a>
      </li>
    `);
  }

  const sections = [
    { key: 'ingested', label: 'Ingested' },
    { key: 'checked_no_ingestion', label: 'Checked, no ingestion' },
    { key: 'fail', label: 'Fail' },
    { key: 'unchecked', label: 'Unchecked' },
  ]
    .map(({ key, label }) => {
      const items = groups[key as keyof typeof groups];
      const count = items.length;
      const content =
        count > 0
          ? `<ul class="source-status__list">${items.join('\n')}</ul>`
          : '<div class="empty-state empty-state--tight">No sources landed in this section.</div>';

      return `
        <details class="source-status-group">
          <summary class="source-status-group__summary">
            <span class="source-status-group__label">${label}</span>
            <span class="source-status-group__count">${count}</span>
          </summary>
          <div class="source-status-group__content">
            ${content}
          </div>
        </details>
      `;
    })
    .join('\n');

  return `
    <div class="source-status">
      <h3 class="source-status__title">Source ingestion status</h3>
      ${sections}
    </div>
  `;
}

function renderHtmlReport(args: {
  generatedAt: string;
  strong: EvaluatedJob[];
  stretch: EvaluatedJob[];
  quickLook: EvaluatedJob[];
  rejectedJobs: RejectedJobRecord[];
  rejectionThresholds: { minimum_total_score: number; minimum_confidence: number };
  sourceHealth: Record<string, Record<string, unknown>>;
  sources: FetchManifestSource[];
  sourceIngestion: Record<string, SourceIngestionSummary>;
  sourceQa: SourceQaSnapshot | null;
  markdownPath: string;
}) {
  const {
    generatedAt,
    strong,
    stretch,
    quickLook,
    rejectedJobs,
    rejectionThresholds,
    sourceHealth,
    sources,
    sourceIngestion,
    sourceQa,
    markdownPath,
  } = args;
  const totalMatches = strong.length + stretch.length + quickLook.length;
  const generatedLabel = formatGeneratedAt(generatedAt);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Job Watch Report</title>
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
      .report-section {
        background: var(--surface);
        border: 1px solid var(--line);
        border-radius: var(--radius);
        box-shadow: var(--shadow);
        backdrop-filter: blur(10px);
      }

      .hero {
        padding: 30px;
        display: grid;
        gap: 0;
      }

      .hero h1 {
        margin: 0;
        font-size: clamp(2.4rem, 5vw, 4.4rem);
        line-height: 0.96;
        letter-spacing: -0.05em;
      }

      .hero p {
        margin: 0;
        max-width: 70ch;
        color: var(--muted);
        line-height: 1.6;
      }

      .hero-guide {
        background: rgba(255, 255, 255, 0.48);
        border: 1px solid var(--line);
        border-radius: 3px;
        overflow: hidden;
      }

      .hero-guide__summary {
        cursor: pointer;
        list-style: none;
        user-select: none;
        position: relative;
        padding: 14px 44px 14px 16px;
        font-weight: 700;
      }

      .hero-guide__summary::-webkit-details-marker {
        display: none;
      }

      .hero-guide__summary::after {
        content: "";
        position: absolute;
        right: 18px;
        top: 50%;
        width: 10px;
        height: 10px;
        border-right: 2px solid currentColor;
        border-bottom: 2px solid currentColor;
        transform: translateY(-65%) rotate(45deg);
        transition: transform 180ms ease, opacity 180ms ease;
        opacity: 0.72;
      }

      .hero-guide[open] .hero-guide__summary::after {
        transform: translateY(-35%) rotate(225deg);
        opacity: 1;
      }

      .hero-guide[open] .hero-guide__summary {
        border-bottom: 1px solid var(--line);
        background: rgba(46, 107, 91, 0.06);
      }

      .hero-guide__content {
        padding: 16px;
        display: grid;
        gap: 12px;
      }

      .hero-guide__content p,
      .hero-guide__content ul {
        margin: 0;
      }

      .hero-guide__content ul {
        padding-left: 18px;
        color: var(--muted);
        line-height: 1.6;
        li code {display:block;}
      }

      .hero-guide__content li + li {
        margin-top: 6px;
      }

      .button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 3px;
        padding: 11px 16px;
        text-decoration: none;
        font-weight: 700;
        border: 1px solid transparent;
      }

      .button--primary {
        color: #f8f6f1;
        background: var(--accent);
      }

      .button--secondary {
        color: var(--ink);
        background: rgba(255, 255, 255, 0.72);
        border-color: var(--line);
      }

      .report-section {
        padding: 22px;
        display: grid;
        gap: 16px;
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
        justify-content: space-between;
        gap: 16px;
      }

      .section-heading--summary {
        cursor: pointer;
        list-style: none;
        user-select: none;
        position: relative;
        padding-right: 42px;
        justify-content: flex-start;
      }

      .section-heading--summary::-webkit-details-marker {
        display: none;
      }

      .section-heading--summary::after,
      .rejection-group__summary::after,
      .source-status-group__summary::after {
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
      .rejection-group[open] > .rejection-group__summary::after,
      .source-status-group[open] > .source-status-group__summary::after {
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

      .job-card,
      .source-card {
        background: var(--surface-strong);
        border: 1px solid var(--line);
        border-radius: 3px;
        padding: 12px;
      }

      .job-card {
        display: grid;
        gap: 16px;
      }

      .job-card__header {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto auto;
        align-items: start;
        gap: 16px;
        cursor: pointer;
        position: relative;
        padding-right: 32px;
      }

      .job-card__header::after {
        content: '';
        position: absolute;
        top: 20px;
        right: 6px;
        width: 10px;
        height: 10px;
        border-right: 2px solid currentColor;
        border-bottom: 2px solid currentColor;
        transform: rotate(45deg);
        transition: transform 180ms ease, opacity 180ms ease;
        opacity: 0.72;
      }

      .job-card.is-collapsed .job-card__header::after {
        transform: rotate(-45deg);
        opacity: 1;
      }

      .job-card__summary {
        min-width: 0;
      }

      .job-card h3,
      .source-card h3 {
        margin: 4px 0 0;
        font-size: 1.15rem;
        line-height: 1.2;
      }

      .eyebrow {
        margin: 0;
        color: var(--highlight);
        font-size: 0.8rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }

      .meta {
        list-style: none;
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        padding: 0;
        margin: 10px 0 0;
        color: var(--muted);
        line-height: 1.5;
      }

      .meta li {
        margin: 0;
        padding: 4px 10px;
        border-radius: 3px;
        background: rgba(32, 37, 33, 0.05);
        border: 1px solid rgba(50, 63, 56, 0.08);
      }

      .score-pill {
        min-width: 88px;
        align-self: start;
        padding: 10px 12px;
        border-radius: 3px;
        background: rgba(46, 107, 91, 0.08);
        text-align: right;
      }

      .score-pill span {
        display: block;
        font-size: 1.4rem;
        font-weight: 800;
        color: var(--accent);
      }

      .score-pill small {
        color: var(--muted);
      }

      .job-card__action {
        align-self: start;
        display: grid;
        justify-items: center;
        gap: 8px;
        position: relative;
        z-index: 1;
      }

      .job-card__source-link {
        color: var(--ink);
        font-size: 0.82rem;
        text-decoration: none;
        max-width: 220px;
        text-align: center;
        overflow-wrap: anywhere;
      }

      .job-card__body {
        display: grid;
        gap: 16px;
      }

      .job-card.is-collapsed .job-card__body {
        display: none;
      }

      .job-summary {
        display: grid;
        gap: 10px;
      }

      .job-summary__section {
        display: grid;
        gap: 8px;
        padding: 14px 16px;
        background: rgba(255, 255, 255, 0.55);
        border: 1px solid var(--line);
        border-radius: 3px;
      }

      .job-summary__heading,
      .job-summary__paragraph,
      .job-summary__list {
        margin: 0;
      }

      .job-summary__heading {
        font-size: 0.88rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--muted);
      }

      .job-summary__paragraph,
      .job-summary__list {
        line-height: 1.6;
      }

      .job-summary__list {
        padding-left: 20px;
        display: grid;
        gap: 6px;
      }

      .job-highlight-grid {
        display: grid;
        gap: 12px;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      }

      .job-highlight-card {
        display: grid;
        gap: 8px;
        padding: 14px 16px;
        background: rgba(255, 255, 255, 0.42);
        border: 1px solid var(--line);
        border-radius: 3px;
      }

      .job-raw-details {
        background: rgba(255, 255, 255, 0.42);
        border: 1px solid var(--line);
        border-radius: 3px;
        overflow: hidden;
      }

      .job-raw-details__summary {
        cursor: pointer;
        list-style: none;
        padding: 14px 16px;
        font-size: 0.82rem;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--muted);
      }

      .job-raw-details__summary::-webkit-details-marker {
        display: none;
      }

      .job-raw-details > .job-summary {
        padding: 0 16px 16px;
      }

      .job-details {
        display: grid;
        gap: 12px;
        margin: 0;
      }

      .job-details dt {
        font-size: 0.78rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--muted);
      }

      .job-details dd {
        margin: 6px 0 0;
        line-height: 1.55;
      }

      .rejection-summary {
        display: grid;
        gap: 12px;
      }

      .rejection-group {
        background: rgba(255, 255, 255, 0.45);
        border: 1px solid var(--line);
        border-radius: 3px;
        overflow: hidden;
      }

      .rejection-group__summary {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 14px 16px;
        cursor: pointer;
        list-style: none;
        font-weight: 700;
        user-select: none;
        position: relative;
        padding-right: 42px;
      }

      .rejection-group__summary::-webkit-details-marker {
        display: none;
      }

      .rejection-group[open] .rejection-group__summary {
        border-bottom: 1px solid var(--line);
        background: rgba(46, 107, 91, 0.06);
      }

      .rejection-group__label {
        font-size: 1rem;
      }

      .rejection-group__count {
        min-width: 42px;
        padding: 6px 10px;
        border-radius: 3px;
        background: var(--accent-soft);
        color: var(--accent);
        text-align: center;
        font-size: 0.82rem;
        font-weight: 800;
      }

      .rejection-group__content {
        padding: 14px;
      }

      .rejection-list {
        list-style: none;
        padding: 0;
        margin: 0;
        display: grid;
        gap: 12px;
      }

      .rejection-item {
        background: var(--surface-strong);
        border: 1px solid var(--line);
        border-radius: 3px;
        padding: 14px 16px;
      }

      .rejection-item__line,
      .rejection-item__title,
      .rejection-item__meta {
        margin: 0;
      }

      .rejection-item__line {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 6px;
        line-height: 1.6;
      }

      .rejection-item__title {
        font-weight: 700;
      }

      .rejection-item__title a {
        color: var(--ink);
        text-decoration: none;
      }

      .rejection-item__meta {
        color: var(--muted);
        font-size: 0.9rem;
      }

      .rejection-item__open {
        margin-left: auto;
        color: var(--accent);
        text-decoration: none;
        font-weight: 700;
      }

      .source-grid {
        display: grid;
        gap: 16px;
        grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      }

      .source-card p {
        margin: 10px 0;
        color: var(--muted);
        line-height: 1.55;
      }

      .source-card a,
      .job-card a { 
        color: var(--accent);
        text-decoration: none;
      }

      .source-status {
        display: grid;
        gap: 14px;
        margin-top: 8px;
      }

      .source-status__title {
        margin: 0;
        font-size: 1rem;
      }

      .source-status-group {
        background: rgba(255, 255, 255, 0.45);
        border: 1px solid var(--line);
        border-radius: 3px;
        overflow: hidden;
      }

      .source-status-group__summary {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 14px 16px;
        cursor: pointer;
        list-style: none;
        font-weight: 700;
        user-select: none;
        position: relative;
        padding-right: 42px;
      }

      .source-status-group__summary::-webkit-details-marker {
        display: none;
      }

      .source-status-group[open] .source-status-group__summary {
        border-bottom: 1px solid var(--line);
        background: rgba(46, 107, 91, 0.06);
      }

      .source-status-group__label {
        font-size: 1rem;
      }

      .source-status-group__count {
        min-width: 42px;
        padding: 6px 10px;
        border-radius: 3px;
        background: var(--accent-soft);
        color: var(--accent);
        text-align: center;
        font-size: 0.82rem;
        font-weight: 800;
      }

      .source-status-group__content {
        padding: 14px;
      }

      .source-status__list {
        list-style: none;
        padding: 0;
        margin: 0;
        display: grid;
        gap: 12px;
      }

      .source-status__item {
        background: var(--surface-strong);
        border: 1px solid var(--line);
        border-radius: 3px;
        padding: 14px 16px;
        display: grid;
        gap: 8px;
      }

      .source-status__main {
        display: flex;
        align-items: start;
        justify-content: space-between;
        gap: 12px;
      }

      .source-status__name,
      .source-status__meta,
      .source-status__detail {
        margin: 0;
      }

      .source-status__name {
        font-weight: 700;
      }

      .source-status__meta,
      .source-status__detail {
        color: var(--muted);
        line-height: 1.5;
      }

      .source-status__meta {
        margin-top: 4px;
        font-size: 0.9rem;
      }

      .source-status__detail {
        font-size: 0.95rem;
      }

      .source-status__link {
        overflow-wrap: anywhere;
      }

      .empty-state--tight {
        padding: 14px 16px;
      }

      .status-pill {
        min-width: 84px;
        padding: 6px 10px;
        border-radius: 3px;
        text-align: center;
        font-size: 0.82rem;
        font-weight: 800;
        border: 1px solid transparent;
      }

      .status-pill--ingested {
        background: rgba(46, 107, 91, 0.12);
        color: var(--accent);
        border-color: rgba(46, 107, 91, 0.18);
      }

      .status-pill--checked-no-ingestion {
        background: rgba(31, 37, 33, 0.06);
        color: var(--ink);
        border-color: rgba(50, 63, 56, 0.12);
      }

      .status-pill--fail {
        background: rgba(185, 115, 56, 0.12);
        color: var(--highlight);
        border-color: rgba(185, 115, 56, 0.18);
      }

      .status-pill--unchecked {
        background: rgba(93, 106, 99, 0.1);
        color: var(--muted);
        border-color: rgba(93, 106, 99, 0.18);
      }

      .job-card a {
        color: #f8f6f1;
      }

      .job-card__action .job-card__source-link {
        color: var(--ink);
      }

      .empty-state {
        padding: 18px;
        border-radius: 3px;
        background: rgba(255, 255, 255, 0.6);
        border: 1px dashed var(--line);
        color: var(--muted);
      }

      @media (max-width: 860px) {
        .job-card__header {
          grid-template-columns: 1fr;
        }

        .score-pill {
          text-align: left;
        }

        .job-card__action {
          justify-items: center;
        }

        .job-card__source-link {
          text-align: center;
          max-width: none;
        }
      }

      @media (max-width: 560px) {
        main {
          width: min(100%, calc(100% - 20px));
          margin: 20px auto 40px;
        }
      }
    </style>
  </head>
  <body>
    <main>
      <section class="hero">
        <div>
          <p class="eyebrow">Job Watch</p>
          <h1>Job Watch Dashboard</h1>
        </div>
        <p>Generated ${escapeHtml(generatedLabel)}</p>
        <details class="hero-guide">
          <summary class="hero-guide__summary">About this project</summary>
          <div class="hero-guide__content">
            <p>Job Watch collects roles from configured sources, filters and scores them against your frontend-focused profile, then writes a report and supporting state files under <code>/Users/sethtipton/.codex/job-watch/</code>.</p>
            <p>If you need to tune what it searches or how it ranks roles, these are the main files to edit in <code>/Users/sethtipton/Documents/Sites/skills/job-watch/</code>:</p>
            <ul>
              <li><code>sources.yaml</code>: add, remove, enable, disable, or retune job-board sources.</li>
              <li><code>profiles.yaml</code>: target role families, titles, and search terms.</li>
              <li><code>preferences.yaml</code>, <code>scoring.yaml</code>, <code>exclusions.yaml</code>, <code>company-lists.yaml</code>: hard rules, scoring thresholds, negative filters, and company preferences.</li>
              <li><code>prompts/deep.md</code>: app-run instructions for both the manual run and the scheduled automation.</li>
            </ul>
          </div>
        </details>
      </section>

      ${renderHtmlSection('Strong matches', strong)}
      ${renderHtmlSection('Good matches', stretch)}
      ${renderHtmlSection('Weak matches', quickLook)}

      <details class="report-section report-section--collapsible">
        <summary class="section-heading section-heading--summary">
          <span>${rejectedJobs.length}</span>
          <h2>Rejected</h2>
        </summary>
        ${renderRejectedSummary(rejectedJobs, rejectionThresholds)}
      </details>

      <details class="report-section report-section--collapsible">
        <summary class="section-heading section-heading--summary">
          <span>${sourceIssueCount(sourceHealth, sourceQa)}</span>
          <h2>Source issues</h2>
        </summary>
        ${renderSourceIssues(sourceHealth, sourceQa)}
        ${renderSourceStatusList(sources, sourceHealth, sourceIngestion, sourceQa)}
      </details>
    </main>
    <script>
      document.querySelectorAll('[data-job-card]').forEach((card) => {
        const header = card.querySelector('[data-job-card-header]');
        const body = card.querySelector('[data-job-card-body]');
        if (!header || !body) {
          return;
        }

        const syncState = () => {
          const expanded = !card.classList.contains('is-collapsed');
          header.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        };

        const toggleCard = () => {
          card.classList.toggle('is-collapsed');
          syncState();
        };

        header.addEventListener('click', (event) => {
          const target = event.target;
          if (target instanceof Element && target.closest('a, button')) {
            return;
          }
          toggleCard();
        });

        header.addEventListener('keydown', (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') {
            return;
          }

          const target = event.target;
          if (target instanceof Element && target.closest('a, button')) {
            return;
          }

          event.preventDefault();
          toggleCard();
        });

        syncState();
      });
    </script>
  </body>
</html>
`;
}

function shouldOpenInBrowser() {
  return (
    process.argv.includes('--open-in-browser') ||
    process.argv.includes('--open-in-chrome') ||
    process.argv.includes('--open') ||
    process.env.JOB_WATCH_OPEN_REPORT === '1'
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

async function main() {
  const rawJobs = (await readJsonFile<RawJobRecord[]>(STATE_PATHS.rawJobs)) ?? [];
  const jobs = (await readJsonFile<EvaluatedJob[]>(STATE_PATHS.evaluatedJobs)) ?? [];
  const manifest = await readJsonFile<FetchManifest>(STATE_PATHS.fetchManifest);
  const rejectedJobs = await readRejectedJobs();
  const scoring = await readYamlFile<{
    thresholds?: { minimum_total_score?: number; minimum_confidence?: number };
  }>(CONFIG_PATHS.scoring);
  const sourceHealth =
    (await readJsonFile<Record<string, Record<string, unknown>>>(STATE_PATHS.sourceHealth)) ?? {};
  const sourceQa = (await readJsonFile<SourceQaSnapshot>(STATE_PATHS.sourceQa)) ?? null;
  const sources = manifest?.sources ?? [];
  const rejectionThresholds = {
    minimum_total_score: scoring.thresholds?.minimum_total_score ?? 60,
    minimum_confidence: scoring.thresholds?.minimum_confidence ?? 0.6,
  };
  const sourceIngestion = summarizeSourceIngestion(rawJobs, jobs);

  const strong = jobs.filter((job) => job.fit_bucket === 'strong_match');
  const stretch = jobs.filter((job) => job.fit_bucket === 'stretch_match');
  const quickLook = jobs.filter((job) => job.fit_bucket === 'quick_look');
  const generatedAt = manifest?.generated_at ?? new Date().toISOString();
  const stamp = dateStampInTimeZone(generatedAt, 'America/New_York');
  const markdownPath = path.join(STATE_PATHS.reportsDir, `${stamp}.md`);
  const htmlPath = path.join(STATE_PATHS.reportsDir, `${stamp}.html`);
  const runBundleDir = runBundleDirForGeneratedAt(generatedAt);

  const report = [
    `# Job Watch Report`,
    ``,
    `Generated: ${generatedAt}`,
    ``,
    section('Strong matches', strong),
    section('Good matches', stretch),
    section('Weak matches', quickLook),
    `## Rejected`,
    ``,
    `- See ${STATE_PATHS.rejectedJobs}`,
    ``,
    `## Source issues`,
    ``,
    `- See ${STATE_PATHS.sourceHealth}`,
    ``,
  ].join('\n');

  const htmlReport = renderHtmlReport({
    generatedAt,
    strong,
    stretch,
    quickLook,
    rejectedJobs,
    rejectionThresholds,
    sourceHealth,
    sources,
    sourceIngestion,
    sourceQa,
    markdownPath,
  });

  await writeTextFile(markdownPath, report);
  await writeTextFile(htmlPath, htmlReport);
  await fs.mkdir(runBundleDir, { recursive: true });
  await writeTextFile(runBundlePathForGeneratedAt(generatedAt, `${stamp}.md`), report);
  await writeTextFile(runBundlePathForGeneratedAt(generatedAt, `${stamp}.html`), htmlReport);
  await writeJsonFile(STATE_PATHS.reportOpenPayload, {
    html_path: htmlPath,
    file_url: pathToFileURL(htmlPath).href,
    data_url: `data:text/html;base64,${Buffer.from(htmlReport, 'utf8').toString('base64')}`,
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
  console.log(`Wrote markdown report to ${markdownPath}`);
  console.log(`Wrote HTML report to ${htmlPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
