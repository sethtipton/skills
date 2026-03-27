import fs from 'node:fs/promises';

import { appendLine, readJsonFile, writeJsonFile } from './io.js';
import { STATE_PATHS } from './paths.js';
import {
  CompletenessField,
  CompletenessExpectation,
  ExecutionPolicy,
  RawJobRecord,
  SourceConfig,
  SourceQaMetrics,
  SourceQaSnapshot,
  YieldTrend,
} from './types.js';

const COMPLETENESS_FIELDS: CompletenessField[] = [
  'company',
  'summary',
  'canonical_url',
  'posted_at',
  'external_job_id',
];

type SourceResultLike = {
  jobs: RawJobRecord[];
  warnings: string[];
};

type SourceHistoryEntry = {
  generated_at: string;
  execution_policy: ExecutionPolicy;
  sources: Record<string, SourceQaMetrics>;
};

function fieldCompleteness(jobs: RawJobRecord[], selector: (job: RawJobRecord) => unknown) {
  if (jobs.length === 0) {
    return 0;
  }

  const present = jobs.filter((job) => {
    const value = selector(job);
    if (Array.isArray(value)) {
      return value.length > 0;
    }
    return Boolean(value);
  }).length;

  return Number((present / jobs.length).toFixed(2));
}

export async function readSourceHistory() {
  try {
    const raw = await fs.readFile(STATE_PATHS.sourceHistory, 'utf8');
    return raw
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as SourceHistoryEntry);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

function expectedCompleteness(source: SourceConfig): CompletenessExpectation {
  return source.expected_completeness ?? {};
}

function recentHistoryForSource(
  sourceId: string,
  executionPolicy: ExecutionPolicy,
  history: SourceHistoryEntry[],
) {
  return history.filter((entry) => entry.execution_policy === executionPolicy && entry.sources[sourceId]);
}

function recentYieldMetrics(
  sourceId: string,
  executionPolicy: ExecutionPolicy,
  currentRawCount: number,
  history: SourceHistoryEntry[],
) {
  const recentEntries = recentHistoryForSource(sourceId, executionPolicy, history).slice(-5);
  const recentCounts = recentEntries.map((entry) => entry.sources[sourceId]?.raw_count ?? 0);
  const recentNonzeroRuns = recentCounts.filter((value) => value > 0).length;
  if (recentCounts.length === 0) {
    return {
      recentAverageRawCount: null,
      recentNonzeroRuns,
      yieldTrend: 'insufficient_history' as YieldTrend,
    };
  }

  const recentAverageRawCount = Number(
    (recentCounts.reduce((sum, value) => sum + value, 0) / recentCounts.length).toFixed(1),
  );
  let yieldTrend: YieldTrend = 'insufficient_history';
  if (recentCounts.length >= 3) {
    if (currentRawCount >= recentAverageRawCount * 1.25) {
      yieldTrend = 'up';
    } else if (currentRawCount <= recentAverageRawCount * 0.75) {
      yieldTrend = 'down';
    } else {
      yieldTrend = 'flat';
    }
  }

  return {
    recentAverageRawCount,
    recentNonzeroRuns,
    yieldTrend,
  };
}

function suddenZeroAlert(
  sourceId: string,
  executionPolicy: ExecutionPolicy,
  currentRawCount: number,
  history: SourceHistoryEntry[],
) {
  const recentCounts = history
    .filter((entry) => entry.execution_policy === executionPolicy)
    .map((entry) => entry.sources[sourceId]?.raw_count ?? 0)
    .filter((value) => value > 0)
    .slice(-5);

  if (currentRawCount > 0 || recentCounts.length < 3) {
    return null;
  }

  const average = recentCounts.reduce((sum, value) => sum + value, 0) / recentCounts.length;
  if (average < 3) {
    return null;
  }

  return `Historically productive source dropped to zero raw jobs this run (recent avg ${average.toFixed(1)}).`;
}

export function buildSourceQaSnapshot(args: {
  generatedAt: string;
  executionPolicy: ExecutionPolicy;
  sources: SourceConfig[];
  sourceResults: Record<string, SourceResultLike>;
  history: SourceHistoryEntry[];
}) {
  const snapshot: SourceQaSnapshot = {
    generated_at: args.generatedAt,
    execution_policy: args.executionPolicy,
    sources: {},
  };

  for (const source of args.sources) {
    const result = args.sourceResults[source.id] ?? { jobs: [], warnings: [] };
    const jobs = result.jobs;
    const expectations = expectedCompleteness(source);
    const yieldMetrics = recentYieldMetrics(
      source.id,
      args.executionPolicy,
      jobs.length,
      args.history,
    );
    const completeness = {
      company: fieldCompleteness(jobs, (job) => job.company),
      summary: fieldCompleteness(jobs, (job) => job.summary ?? job.raw_text),
      canonical_url: fieldCompleteness(jobs, (job) => job.canonical_url ?? job.url),
      posted_at: fieldCompleteness(jobs, (job) => job.posted_at),
      external_job_id: fieldCompleteness(jobs, (job) => job.external_job_id),
    };
    const alerts = [
      suddenZeroAlert(source.id, args.executionPolicy, jobs.length, args.history),
      ...COMPLETENESS_FIELDS.map((field) => {
        const threshold = expectations[field];
        const actual = completeness[field] ?? 0;
        if (jobs.length === 0 || threshold === undefined || actual >= threshold) {
          return null;
        }
        const fieldLabel = field.replace(/_/g, ' ');
        return `${fieldLabel[0]?.toUpperCase() ?? ''}${fieldLabel.slice(1)} completeness is ${Math.round(
          actual * 100,
        )}% against expected ${Math.round(threshold * 100)}% for this source.`;
      }),
    ].filter(Boolean) as string[];

    snapshot.sources[source.id] = {
      raw_count: jobs.length,
      completeness,
      expected_completeness: expectations,
      recent_average_raw_count: yieldMetrics.recentAverageRawCount,
      recent_nonzero_runs: yieldMetrics.recentNonzeroRuns,
      yield_trend: yieldMetrics.yieldTrend,
      warnings: result.warnings,
      alerts,
    };
  }

  return snapshot;
}

export async function writeSourceQaSnapshot(args: {
  generatedAt: string;
  executionPolicy: ExecutionPolicy;
  sources: SourceConfig[];
  sourceResults: Record<string, SourceResultLike>;
}) {
  const history = await readSourceHistory();
  const snapshot = buildSourceQaSnapshot({ ...args, history });

  await writeJsonFile(STATE_PATHS.sourceQa, snapshot);
  await appendLine(STATE_PATHS.sourceHistory, JSON.stringify(snapshot));
}

export async function readSourceQaSnapshot() {
  return (await readJsonFile<SourceQaSnapshot>(STATE_PATHS.sourceQa)) ?? null;
}
