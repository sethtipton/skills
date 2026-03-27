import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSourceQaSnapshot } from './source-qa.js';
import { SourceConfig } from './types.js';

const source: SourceConfig = {
  id: 'builtin_frontend_remote',
  name: 'Built In',
  enabled: true,
  kind: 'aggregator',
  trust_tier: 'medium',
  official: false,
  fetch_mode: 'http',
  parser: 'html_list',
  url: 'https://builtin.com/jobs',
  collection_policy: 'public_html',
  automation_policy: 'scheduled_safe',
  risk_tier: 'medium',
  expected_completeness: {
    company: 0.8,
    summary: 0.65,
    canonical_url: 0.9,
    posted_at: 0.4,
    external_job_id: 0.55,
  },
};

test('buildSourceQaSnapshot alerts on sudden zero for historically productive sources', () => {
  const snapshot = buildSourceQaSnapshot({
    generatedAt: '2026-03-25T00:00:00.000Z',
    executionPolicy: 'manual',
    sources: [source],
    sourceResults: {
      builtin_frontend_remote: {
        jobs: [],
        warnings: [],
      },
    },
    history: [
      {
        generated_at: '2026-03-22T00:00:00.000Z',
        execution_policy: 'manual',
        sources: {
          builtin_frontend_remote: {
            raw_count: 5,
            completeness: {},
            expected_completeness: {},
            recent_average_raw_count: 5,
            recent_nonzero_runs: 1,
            yield_trend: 'flat',
            warnings: [],
            alerts: [],
          },
        },
      },
      {
        generated_at: '2026-03-23T00:00:00.000Z',
        execution_policy: 'manual',
        sources: {
          builtin_frontend_remote: {
            raw_count: 4,
            completeness: {},
            expected_completeness: {},
            recent_average_raw_count: 4,
            recent_nonzero_runs: 1,
            yield_trend: 'flat',
            warnings: [],
            alerts: [],
          },
        },
      },
      {
        generated_at: '2026-03-24T00:00:00.000Z',
        execution_policy: 'manual',
        sources: {
          builtin_frontend_remote: {
            raw_count: 6,
            completeness: {},
            expected_completeness: {},
            recent_average_raw_count: 6,
            recent_nonzero_runs: 1,
            yield_trend: 'flat',
            warnings: [],
            alerts: [],
          },
        },
      },
    ],
  });

  assert.equal(snapshot.sources.builtin_frontend_remote.raw_count, 0);
  assert.match(
    snapshot.sources.builtin_frontend_remote.alerts[0] ?? '',
    /Historically productive source dropped to zero raw jobs/,
  );
  assert.equal(snapshot.sources.builtin_frontend_remote.recent_average_raw_count, 5);
  assert.equal(snapshot.sources.builtin_frontend_remote.yield_trend, 'down');
});
