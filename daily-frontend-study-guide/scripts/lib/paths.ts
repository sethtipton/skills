import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const thisFile = fileURLToPath(import.meta.url);
const libDir = path.dirname(thisFile);
const scriptsDir = path.dirname(libDir);

export const DAILY_FRONTEND_STUDY_ROOT = path.dirname(scriptsDir);
const DEFAULT_STATE_ROOT = '/Users/sethtipton/.codex/daily-frontend-study-guide';
const FALLBACK_STATE_ROOT = path.join(
  DAILY_FRONTEND_STUDY_ROOT,
  '.daily-frontend-study-state',
);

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
  const override = process.env.DAILY_FRONTEND_STUDY_STATE_ROOT?.trim();
  if (override) {
    return override;
  }

  if (isWritablePath(DEFAULT_STATE_ROOT)) {
    return DEFAULT_STATE_ROOT;
  }

  return FALLBACK_STATE_ROOT;
}

export const STATE_ROOT = resolveStateRoot();

export const CONFIG_PATHS = {
  sources: path.join(DAILY_FRONTEND_STUDY_ROOT, 'sources.yaml'),
  curriculum: path.join(DAILY_FRONTEND_STUDY_ROOT, 'curriculum-backlog.yaml'),
  preferences: path.join(DAILY_FRONTEND_STUDY_ROOT, 'preferences.yaml'),
  seedTopicsDb: path.join(DAILY_FRONTEND_STUDY_ROOT, 'data', 'topics-db.json'),
  lessonSystemPrompt: path.join(DAILY_FRONTEND_STUDY_ROOT, 'prompts', 'lesson-system.md'),
};

export const STATE_PATHS = {
  fetchManifest: path.join(STATE_ROOT, 'fetch-manifest.json'),
  sourceHealth: path.join(STATE_ROOT, 'source-health.json'),
  dataDir: path.join(STATE_ROOT, 'data'),
  dailyLessonsDir: path.join(STATE_ROOT, 'daily-lessons'),
  reportsDir: path.join(STATE_ROOT, 'reports'),
  reportOpenPayload: path.join(STATE_ROOT, 'last-report-open.json'),
  topicsDb: path.join(STATE_ROOT, 'data', 'topics-db.json'),
  latestSourceNotes: path.join(STATE_ROOT, 'data', 'source-notes-latest.json'),
  latestGenerationBrief: path.join(STATE_ROOT, 'data', 'generation-brief-latest.md'),
  latestGeneratedLessons: path.join(STATE_ROOT, 'data', 'generated-lessons-latest.json'),
};

export function sourceNotesPathForStamp(stamp: string) {
  return path.join(STATE_PATHS.dataDir, `source-notes-${stamp}.json`);
}

export function generatedLessonsPathForStamp(stamp: string) {
  return path.join(STATE_PATHS.dataDir, `generated-lessons-${stamp}.json`);
}

export function generationBriefPathForStamp(stamp: string) {
  return path.join(STATE_PATHS.dataDir, `generation-brief-${stamp}.md`);
}

export function lessonMarkdownPathForStamp(stamp: string) {
  return path.join(STATE_PATHS.dailyLessonsDir, `${stamp}.md`);
}

export function htmlReportPathForStamp(stamp: string) {
  return path.join(STATE_PATHS.reportsDir, `daily-frontend-${stamp}.html`);
}
