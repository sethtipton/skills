import test from 'node:test';
import assert from 'node:assert/strict';

import { applyHardGate, buildCanonicalIdentityKey, scoreJob, verifyJob } from './jobs.js';
import { SkillTaxonomyConfig, TitleTaxonomyConfig } from './types.js';

const titleTaxonomy: TitleTaxonomyConfig = {
  titles: [
    {
      canonical: 'Senior Frontend Engineer',
      role_family: 'frontend_platform',
      seniority: 'senior',
      aliases: ['Frontend Engineer', 'Senior UI Engineer'],
    },
  ],
};

const skillTaxonomy: SkillTaxonomyConfig = {
  skill_clusters: {
    frontend_core: { aliases: ['React', 'TypeScript'] },
    accessibility: { aliases: ['accessibility', 'ARIA'] },
    design_systems: { aliases: ['design systems', 'Storybook'] },
  },
};

const profile = {
  id: 'frontend_platform',
  enabled: true,
  role_family: 'frontend_platform',
  target_titles: ['Senior Frontend Engineer'],
  adjacent_titles: ['Frontend Engineer'],
  minimum_seniority: 'senior',
  allowed_seniority: ['senior', 'staff', 'principal'],
  must_have_skill_clusters: ['frontend_core', 'accessibility'],
  nice_to_have_skill_clusters: ['design_systems'],
};

const weights = {
  title_fit: 18,
  seniority_fit: 12,
  skill_fit: 22,
  domain_fit: 8,
  location_fit: 12,
  compensation_fit: 10,
  source_trust: 8,
  freshness: 5,
  stretch_bonus: 5,
};

test('buildCanonicalIdentityKey prefers canonical source keys and external IDs', () => {
  assert.equal(
    buildCanonicalIdentityKey({
      title: 'Frontend Engineer',
      source_id: 'linkedin_frontend_search',
      source_name: 'LinkedIn',
      url: 'https://www.linkedin.com/jobs/view/123',
      canonical_source_key: 'greenhouse::acme::123',
    }),
    'source_key::greenhouse::acme::123',
  );

  assert.match(
    buildCanonicalIdentityKey({
      title: 'Frontend Engineer',
      company: 'Acme',
      source_id: 'usajobs_federal',
      source_name: 'USAJOBS',
      url: 'https://www.usajobs.gov/job/123',
      canonical_url: 'https://www.usajobs.gov/job/123?utm_source=x',
      external_job_id: 'FED-123',
    }),
    /external::usajobs\.gov::fed-123/,
  );
});

test('scoreJob uses taxonomy aliases and freshness', () => {
  const fresh = scoreJob(
    {
      title: 'Senior UI Engineer',
      company: 'Acme',
      source_id: 'builtin_frontend_remote',
      source_name: 'Built In',
      source_trust_tier: 'medium',
      url: 'https://example.com/jobs/1',
      summary: 'React, TypeScript, accessibility, ARIA, design systems, Storybook',
      posted_at: new Date().toISOString().slice(0, 10),
      compensation: '$160,000',
      location: 'Remote',
    },
    profile,
    weights,
    { titleTaxonomy, skillTaxonomy },
  );

  const stale = scoreJob(
    {
      title: 'Frontend Engineer',
      company: 'Acme',
      source_id: 'builtin_frontend_remote',
      source_name: 'Built In',
      source_trust_tier: 'medium',
      url: 'https://example.com/jobs/2',
      summary: 'React, TypeScript, accessibility',
      posted_at: '2024-01-01',
      location: 'United States',
    },
    profile,
    weights,
    { titleTaxonomy, skillTaxonomy },
  );

  assert.ok(fresh.total > stale.total);
  assert.ok(fresh.componentScores.freshness > stale.componentScores.freshness);
});

test('applyHardGate no longer rejects on seniority mismatch alone', () => {
  const result = applyHardGate(
    {
      title: 'Frontend Engineer',
      company: 'Acme',
      source_id: 'builtin_frontend_remote',
      source_name: 'Built In',
      url: 'https://example.com/jobs/1',
      summary: 'React and accessibility',
    },
    [profile],
    {
      require_company_name_for_report: true,
      remote_policy: 'remote_first',
    },
    {
      title_patterns: [],
      description_patterns: [],
      company_patterns: [],
    },
  );

  assert.deepEqual(result, { eligible: true });
});

test('applyHardGate rejects roles that explicitly exclude an allowed state', () => {
  const result = applyHardGate(
    {
      title: 'Lifecycle Marketing Developer',
      company: 'EZ Texting',
      source_id: 'builtin_frontend_remote',
      source_name: 'Built In',
      url: 'https://example.com/jobs/ez-texting',
      location: 'Remote',
      summary:
        'This role can be performed remotely in the United States, but the company excludes Ohio from its hiring states.',
    },
    [profile],
    {
      require_company_name_for_report: true,
      remote_policy: 'remote_first',
      allowed_states: ['Ohio', 'Remote'],
    },
    {
      title_patterns: [],
      description_patterns: [],
      company_patterns: [],
    },
  );

  assert.equal(result.eligible, false);
  if (result.eligible) {
    assert.fail('Expected explicit Ohio exclusion to reject the role.');
  }

  assert.equal(result.rejection.canonical_job_id, 'canonical_url::https://example.com/jobs/ez-texting');
  assert.equal(result.rejection.title, 'Lifecycle Marketing Developer');
  assert.equal(result.rejection.company, 'EZ Texting');
  assert.equal(result.rejection.source_id, 'builtin_frontend_remote');
  assert.equal(result.rejection.rejected_by, 'eligibility_gate');
  assert.equal(result.rejection.reason, 'Job explicitly excludes allowed state: Ohio');
  assert.ok(result.rejection.evaluated_at);
});

test('verifyJob trusts imported verification metadata before network fetch', async () => {
  const result = await verifyJob({
    title: 'Frontend Engineer',
    company: 'Acme',
    source_id: 'remotive_remote_jobs',
    source_name: 'Remotive',
    url: 'https://example.com/jobs/123',
    canonical_url: 'https://example.com/apply/123',
    verification_ok: true,
    verification_method: 'web',
    verification_checked_at: '2026-03-26T12:00:00Z',
    verification_final_url: 'https://example.com/apply/123',
    verification_note: 'Verified in browser fallback',
  });

  assert.equal(result.ok, true);
  assert.equal(result.method, 'web');
  assert.equal(result.finalUrl, 'https://example.com/apply/123');
  assert.equal(result.note, 'Verified in browser fallback');
});
