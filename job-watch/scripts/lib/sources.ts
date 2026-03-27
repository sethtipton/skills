import { readYamlFile } from './io.js';
import { CONFIG_PATHS } from './paths.js';
import {
  AutomationPolicy,
  CompletenessExpectation,
  CollectionPolicy,
  ExecutionPolicy,
  RiskTier,
  SourceCatalog,
  SourceConfig,
} from './types.js';

function inferCollectionPolicy(source: SourceConfig): CollectionPolicy {
  if (source.collection_policy) {
    return source.collection_policy;
  }

  if (source.connector === 'usajobs' || source.connector === 'adzuna') {
    return 'official_api';
  }

  if (/boards\.greenhouse\.io/i.test(source.url)) {
    return 'public_ats_api';
  }

  if (source.fetch_mode === 'browser' || source.fetch_mode === 'browser_login') {
    return 'manual_browser';
  }

  return 'public_html';
}

function inferConnector(source: SourceConfig) {
  if (source.connector) {
    return source.connector;
  }

  if (/greenhouse\.io/i.test(source.url)) {
    return 'greenhouse';
  }

  return undefined;
}

function inferAutomationPolicy(source: SourceConfig, collectionPolicy: CollectionPolicy): AutomationPolicy {
  if (source.automation_policy) {
    return source.automation_policy;
  }

  return collectionPolicy === 'manual_browser' ? 'manual_only' : 'scheduled_safe';
}

function inferRiskTier(source: SourceConfig, collectionPolicy: CollectionPolicy): RiskTier {
  if (source.risk_tier) {
    return source.risk_tier;
  }

  if (source.fetch_mode === 'browser_login') {
    return 'high';
  }

  if (collectionPolicy === 'manual_browser') {
    return 'high';
  }

  if (collectionPolicy === 'official_api' || collectionPolicy === 'public_ats_api') {
    return 'low';
  }

  return 'medium';
}

function inferExpectedCompleteness(
  source: SourceConfig,
  collectionPolicy: CollectionPolicy,
): CompletenessExpectation {
  if (source.expected_completeness) {
    return source.expected_completeness;
  }

  if (collectionPolicy === 'official_api') {
    return {
      company: 0.95,
      summary: 0.85,
      canonical_url: 1,
      posted_at: 0.9,
      external_job_id: 0.9,
    };
  }

  if (collectionPolicy === 'public_ats_api') {
    return {
      company: 0.9,
      summary: 0.8,
      canonical_url: 0.95,
      posted_at: 0.85,
      external_job_id: 0.85,
    };
  }

  if (collectionPolicy === 'manual_browser') {
    return {
      company: 0.75,
      summary: 0.5,
      canonical_url: 0.85,
      posted_at: 0.5,
      external_job_id: 0.75,
    };
  }

  return {
    company: 0.8,
    summary: 0.65,
    canonical_url: 0.9,
    posted_at: 0.4,
    external_job_id: 0.55,
  };
}

function normalizeSource(source: SourceConfig): SourceConfig {
  const connector = inferConnector(source);
  const collectionPolicy = inferCollectionPolicy({ ...source, connector });
  const automationPolicy = inferAutomationPolicy(source, collectionPolicy);
  const riskTier = inferRiskTier(source, collectionPolicy);
  const expectedCompleteness = inferExpectedCompleteness(source, collectionPolicy);

  return {
    ...source,
    connector,
    collection_policy: collectionPolicy,
    automation_policy: automationPolicy,
    risk_tier: riskTier,
    expected_completeness: expectedCompleteness,
  };
}

export async function loadSourceCatalog() {
  const catalog = await readYamlFile<SourceCatalog>(CONFIG_PATHS.sources);
  return {
    ...catalog,
    sources: catalog.sources.map(normalizeSource),
  } satisfies SourceCatalog;
}

export function resolveExecutionPolicy(): ExecutionPolicy {
  if (process.argv.includes('--scheduled-safe')) {
    return 'scheduled_safe';
  }

  if (process.env.JOB_WATCH_EXECUTION_POLICY === 'scheduled_safe') {
    return 'scheduled_safe';
  }

  return 'manual';
}

export function sourceAllowedForExecution(source: SourceConfig, executionPolicy: ExecutionPolicy) {
  if (executionPolicy === 'scheduled_safe') {
    return source.automation_policy === 'scheduled_safe';
  }

  return true;
}
