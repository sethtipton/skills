import test from 'node:test';
import assert from 'node:assert/strict';

import { mergeRawJobs, normalizeImportedJobRecord } from './import-jobs.js';
import { SourceCatalog, SourceConfig } from './types.js';

const sourceA: SourceConfig = {
  id: 'source_a',
  name: 'Source A',
  enabled: true,
  kind: 'board',
  trust_tier: 'medium',
  official: false,
  fetch_mode: 'http',
  parser: 'custom',
  url: 'https://example.com/jobs',
  dedupe_priority: 1,
  collection_policy: 'public_html',
  automation_policy: 'scheduled_safe',
  risk_tier: 'medium',
};

const sourceB: SourceConfig = {
  ...sourceA,
  id: 'source_b',
  name: 'Source B',
  dedupe_priority: 5,
};

const catalog: SourceCatalog = {
  sources: [sourceA, sourceB],
};

test('normalizeImportedJobRecord fills source metadata and canonical fields', () => {
  const normalized = normalizeImportedJobRecord(
    {
      source_id: 'source_a',
      title: 'Senior Frontend Engineer',
      company: ' Acme ',
      url: 'https://example.com/jobs/123',
      summary: ' Build UI systems ',
    },
    sourceA,
  );

  assert.equal(normalized.source_name, 'Source A');
  assert.equal(normalized.canonical_company, 'Acme');
  assert.equal(normalized.canonical_url, 'https://example.com/jobs/123');
  assert.ok(normalized.canonical_source_key);
});

test('normalizeImportedJobRecord preserves imported verification metadata', () => {
  const normalized = normalizeImportedJobRecord(
    {
      source_id: 'source_a',
      title: 'Senior Frontend Engineer',
      url: 'https://example.com/jobs/123',
      canonical_url: '/apply/123',
      verification: {
        ok: true,
        method: 'web',
        checked_at: '2026-03-26T12:00:00Z',
        final_url: '/apply/123?gh_jid=123',
        note: 'Verified in web tool',
      },
    },
    sourceA,
  );

  assert.equal(normalized.verification_ok, true);
  assert.equal(normalized.verification_method, 'web');
  assert.equal(normalized.verification_checked_at, '2026-03-26T12:00:00Z');
  assert.equal(normalized.verification_final_url, 'https://example.com/apply/123?gh_jid=123');
  assert.equal(normalized.verification_note, 'Verified in web tool');
});

test('mergeRawJobs prefers higher-priority sources for duplicate jobs', () => {
  const existing = [
    normalizeImportedJobRecord(
      {
        source_id: 'source_a',
        title: 'Senior Frontend Engineer',
        company: 'Acme',
        url: 'https://example.com/jobs/123',
        external_job_id: '123',
        summary: 'Short summary',
      },
      sourceA,
    ),
  ];

  const incoming = [
    normalizeImportedJobRecord(
      {
        source_id: 'source_b',
        title: 'Senior Frontend Engineer',
        company: 'Acme',
        url: 'https://example.com/jobs/123',
        external_job_id: '123',
        summary: 'Longer and richer summary with more detail.',
      },
      sourceB,
    ),
  ];

  const merged = mergeRawJobs(existing, incoming, catalog);
  assert.equal(merged.length, 1);
  assert.equal(merged[0]?.source_id, 'source_b');
});

test('mergeRawJobs can replace all jobs for selected sources before import', () => {
  const existing = [
    normalizeImportedJobRecord(
      {
        source_id: 'source_a',
        title: 'Old Frontend Engineer',
        company: 'Acme',
        url: 'https://example.com/jobs/old',
      },
      sourceA,
    ),
    normalizeImportedJobRecord(
      {
        source_id: 'source_b',
        title: 'Keep Me',
        company: 'Beta',
        url: 'https://example.com/jobs/keep',
      },
      sourceB,
    ),
  ];

  const incoming = [
    normalizeImportedJobRecord(
      {
        source_id: 'source_a',
        title: 'New Frontend Engineer',
        company: 'Acme',
        url: 'https://example.com/jobs/new',
      },
      sourceA,
    ),
  ];

  const merged = mergeRawJobs(existing, incoming, catalog, ['source_a']);
  assert.equal(merged.length, 2);
  assert.equal(merged.some((job) => job.title === 'Old Frontend Engineer'), false);
  assert.equal(merged.some((job) => job.title === 'New Frontend Engineer'), true);
  assert.equal(merged.some((job) => job.title === 'Keep Me'), true);
});
