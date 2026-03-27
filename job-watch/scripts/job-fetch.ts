import fs from 'node:fs/promises';
import path from 'node:path';
import { load } from 'cheerio';

import { readJsonFile, readYamlFile, writeJsonFile, writeTextFile } from './lib/io.js';
import { collectJobsForSources, supportsDeterministicCollection } from './lib/collect.js';
import { CONFIG_PATHS, STATE_PATHS, runBundleDirForGeneratedAt, runBundlePathForGeneratedAt } from './lib/paths.js';
import { writeSourceQaSnapshot } from './lib/source-qa.js';
import { loadSourceCatalog, resolveExecutionPolicy, sourceAllowedForExecution } from './lib/sources.js';
import {
  CandidateProfile,
  FetchManifest,
  ProfilesConfig,
} from './lib/types.js';

function unique(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function resolveMode() {
  const modeEqualsArg = process.argv.find((arg) => arg.startsWith('--mode='));
  if (modeEqualsArg) {
    return 'deep';
  }

  const modeIndex = process.argv.indexOf('--mode');
  if (modeIndex !== -1) {
    return 'deep';
  }

  return 'deep';
}

const SHELL_NETWORK_DISABLED = process.env.CODEX_SANDBOX_NETWORK_DISABLED === '1';

async function fetchHttpSnapshot(url: string) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(15000),
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; job-watch/1.0)',
    },
  });

  const html = await response.text();
  const $ = load(html);
  const title = $('title').first().text().trim() || null;

  return {
    status: response.status,
    ok: response.ok,
    title,
    html,
    finalUrl: response.url,
  };
}

async function main() {
  const sources = await loadSourceCatalog();
  const profiles = await readYamlFile<ProfilesConfig>(CONFIG_PATHS.profiles);
  const candidateProfile = await readJsonFile<CandidateProfile>(STATE_PATHS.candidateProfile);
  const mode = resolveMode();
  const executionPolicy = resolveExecutionPolicy();

  const enabledProfiles = profiles.profiles.filter((profile) => profile.enabled);
  const selectedSources = sources.sources.filter((source) => {
    if (!source.enabled) {
      return false;
    }

    if (!sourceAllowedForExecution(source, executionPolicy)) {
      return false;
    }

    if (executionPolicy === 'scheduled_safe' && !supportsDeterministicCollection(source)) {
      return false;
    }

    if (!source.run_modes || source.run_modes.length === 0) {
      return true;
    }

    return source.run_modes.includes(mode);
  });
  const manifest: FetchManifest = {
    generated_at: new Date().toISOString(),
    resume_source: candidateProfile?.source ?? 'unknown',
    execution_policy: executionPolicy,
    enabled_profiles: enabledProfiles.map((profile) => profile.id),
    search_terms: unique(enabledProfiles.flatMap((profile) => profile.search_terms ?? [])),
    sources: selectedSources.map((source) => ({
      id: source.id,
      name: source.name,
      fetch_mode: source.fetch_mode,
      url: source.url,
      trust_tier: source.trust_tier,
      collection_policy: source.collection_policy!,
      automation_policy: source.automation_policy!,
      risk_tier: source.risk_tier!,
      notes: source.notes,
      enabled: source.enabled,
    })),
  };

  await writeJsonFile(STATE_PATHS.fetchManifest, manifest);
  const runBundleDir = runBundleDirForGeneratedAt(manifest.generated_at);
  await fs.mkdir(runBundleDir, { recursive: true });
  const existingSourceHealth =
    (await readJsonFile<Record<string, Record<string, unknown>>>(STATE_PATHS.sourceHealth)) ?? {};
  const sourceHealth = Object.fromEntries(
    selectedSources.flatMap((source) => {
      const existingEntry = existingSourceHealth[source.id];
      if (!existingEntry || Object.keys(existingEntry).length === 0) {
        return [];
      }

      const sourceUrl =
        typeof existingEntry.source_url === 'string' ? existingEntry.source_url : undefined;
      const finalUrl =
        typeof existingEntry.final_url === 'string' ? existingEntry.final_url : undefined;
      const mode = typeof existingEntry.mode === 'string' ? existingEntry.mode : undefined;
      const expectedMode = source.fetch_mode;
      const staleUrl =
        sourceUrl !== undefined
          ? sourceUrl !== source.url
          : mode === 'http' && finalUrl !== undefined && finalUrl !== source.url;

      if (staleUrl || (mode && mode !== expectedMode)) {
        return [];
      }

      return [[source.id, existingEntry]];
    }),
  ) as Record<string, Record<string, unknown>>;

  for (const source of selectedSources) {
    if (source.fetch_mode !== 'http') {
      continue;
    }

    if (SHELL_NETWORK_DISABLED) {
      sourceHealth[source.id] = {
        last_checked_at: new Date().toISOString(),
        ok: false,
        source_url: source.url,
        mode: 'http',
        note: 'Shell network access is disabled in this Codex runtime. Use browser tools and job-import for collection.',
      };
      continue;
    }

    try {
      const snapshot = await fetchHttpSnapshot(source.url);
      const outputPath = path.join(STATE_PATHS.sourceSnapshotsDir, `${source.id}.html`);
      await writeTextFile(outputPath, snapshot.html);

      sourceHealth[source.id] = {
        last_checked_at: new Date().toISOString(),
        status: snapshot.status,
        ok: snapshot.ok,
        title: snapshot.title,
        source_url: source.url,
        final_url: snapshot.finalUrl,
        mode: 'http',
      };
    } catch (error) {
      sourceHealth[source.id] = {
        last_checked_at: new Date().toISOString(),
        ok: false,
        source_url: source.url,
        mode: 'http',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  await writeJsonFile(STATE_PATHS.sourceHealth, sourceHealth);

  const collected = await collectJobsForSources(selectedSources, {
    profiles: enabledProfiles,
    sourceCatalog: sources,
  });
  await writeJsonFile(STATE_PATHS.rawJobs, collected.jobs);
  await writeSourceQaSnapshot({
    generatedAt: manifest.generated_at,
    executionPolicy,
    sources: selectedSources,
    sourceResults: collected.sourceResults,
  });
  const sourceQa = await readJsonFile<Record<string, unknown>>(STATE_PATHS.sourceQa);
  await writeJsonFile(runBundlePathForGeneratedAt(manifest.generated_at, 'fetch-manifest.json'), manifest);
  await writeJsonFile(runBundlePathForGeneratedAt(manifest.generated_at, 'source-health.json'), sourceHealth);
  await writeJsonFile(runBundlePathForGeneratedAt(manifest.generated_at, 'raw-jobs.json'), collected.jobs);
  if (sourceQa) {
    await writeJsonFile(runBundlePathForGeneratedAt(manifest.generated_at, 'source-qa.json'), sourceQa);
  }

  await fs.mkdir(path.dirname(STATE_PATHS.rawJobs), { recursive: true });
  console.log(`Wrote fetch manifest to ${STATE_PATHS.fetchManifest}`);
  console.log(`Run mode: ${mode}`);
  console.log(`HTTP source snapshots stored under ${STATE_PATHS.sourceSnapshotsDir}`);
  console.log(`Wrote ${collected.jobs.length} raw jobs to ${STATE_PATHS.rawJobs}`);
  for (const source of selectedSources) {
    const result = collected.sourceResults[source.id];
    const warningSuffix =
      result && result.warnings.length > 0 ? ` (${result.warnings.join('; ')})` : '';
    console.log(`- ${source.id}: ${result?.jobs.length ?? 0} collected${warningSuffix}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
