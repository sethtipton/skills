import test from 'node:test';
import assert from 'node:assert/strict';

import { sourceAllowedForExecution } from './sources.js';
import { SourceConfig } from './types.js';

const source: SourceConfig = {
  id: 'manual_browser_source',
  name: 'Manual Browser Source',
  enabled: true,
  kind: 'aggregator',
  trust_tier: 'medium',
  official: false,
  fetch_mode: 'browser',
  parser: 'browser_list',
  url: 'https://example.com/jobs',
  collection_policy: 'manual_browser',
  automation_policy: 'manual_only',
  risk_tier: 'high',
};

test('sourceAllowedForExecution blocks manual-only sources in scheduled-safe mode', () => {
  assert.equal(sourceAllowedForExecution(source, 'scheduled_safe'), false);
  assert.equal(sourceAllowedForExecution(source, 'manual'), true);
});
