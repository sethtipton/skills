import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const thisFile = fileURLToPath(import.meta.url);
const libDir = path.dirname(thisFile);
const scriptsDir = path.dirname(libDir);

export const JOB_WATCH_ROOT = path.dirname(scriptsDir);
const DEFAULT_STATE_ROOT = '/Users/sethtipton/.codex/job-watch';
const FALLBACK_STATE_ROOT = path.join(JOB_WATCH_ROOT, '.job-watch-state');

function firstExistingAncestor(targetPath: string) {
  let current = path.resolve(targetPath);

  while (true) {
    if (fs.existsSync(current)) {
      return current;
    }

    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

function isWritablePath(targetPath: string) {
  try {
    const existing = firstExistingAncestor(targetPath);
    if (!existing) {
      return false;
    }

    fs.accessSync(existing, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveStateRoot() {
  const override = process.env.JOB_WATCH_STATE_ROOT?.trim();
  if (override) {
    return override;
  }

  if (isWritablePath(DEFAULT_STATE_ROOT)) {
    return DEFAULT_STATE_ROOT;
  }

  return FALLBACK_STATE_ROOT;
}

export const STATE_ROOT = resolveStateRoot();
export const LOCAL_RESUME_PATH =
  '/Users/sethtipton/Documents/Sites/sethtipton.github.io/src/content/resume/seth-tipton.md';
export const RESUME_FALLBACK_URL = 'https://sethtipton.github.io/resume/';

export const CONFIG_PATHS = {
  sources: path.join(JOB_WATCH_ROOT, 'sources.yaml'),
  profiles: path.join(JOB_WATCH_ROOT, 'profiles.yaml'),
  preferences: path.join(JOB_WATCH_ROOT, 'preferences.yaml'),
  candidateOverrides: path.join(JOB_WATCH_ROOT, 'candidate-overrides.yaml'),
  titleTaxonomy: path.join(JOB_WATCH_ROOT, 'title-taxonomy.yaml'),
  skillTaxonomy: path.join(JOB_WATCH_ROOT, 'skill-taxonomy.yaml'),
  scoring: path.join(JOB_WATCH_ROOT, 'scoring.yaml'),
  exclusions: path.join(JOB_WATCH_ROOT, 'exclusions.yaml'),
  companyLists: path.join(JOB_WATCH_ROOT, 'company-lists.yaml'),
};

export const STATE_PATHS = {
  candidateProfile: path.join(STATE_ROOT, 'candidate-profile.json'),
  fetchManifest: path.join(STATE_ROOT, 'fetch-manifest.json'),
  rawJobs: path.join(STATE_ROOT, 'raw-jobs.json'),
  evaluatedJobs: path.join(STATE_ROOT, 'evaluated-jobs.json'),
  seenJobs: path.join(STATE_ROOT, 'seen-jobs.json'),
  verificationCache: path.join(STATE_ROOT, 'verification-cache.json'),
  normalizationCache: path.join(STATE_ROOT, 'normalization-cache.json'),
  sourceHealth: path.join(STATE_ROOT, 'source-health.json'),
  sourceQa: path.join(STATE_ROOT, 'source-qa.json'),
  reportOpenPayload: path.join(STATE_ROOT, 'last-report-open.json'),
  rejectedJobs: path.join(STATE_ROOT, 'rejected-jobs.jsonl'),
  historyJobs: path.join(STATE_ROOT, 'history', 'jobs.jsonl'),
  sourceHistory: path.join(STATE_ROOT, 'history', 'source-runs.jsonl'),
  reportsDir: path.join(STATE_ROOT, 'reports'),
  runsDir: path.join(STATE_ROOT, 'runs'),
  sourceSnapshotsDir: path.join(STATE_ROOT, 'source-snapshots'),
};

export function runIdFromGeneratedAt(generatedAt: string) {
  const date = new Date(generatedAt);
  const normalized = Number.isNaN(date.getTime()) ? generatedAt : date.toISOString();
  return normalized.replace(/:/g, '-').replace(/\.\d{3}Z$/, 'Z');
}

export function runBundleDirForGeneratedAt(generatedAt: string) {
  return path.join(STATE_PATHS.runsDir, runIdFromGeneratedAt(generatedAt));
}

export function runBundlePathForGeneratedAt(generatedAt: string, fileName: string) {
  return path.join(runBundleDirForGeneratedAt(generatedAt), fileName);
}
