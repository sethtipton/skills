import fs from 'node:fs/promises';

import { appendLine, readJsonFile, readYamlFile, writeJsonFile, writeTextFile } from './lib/io.js';
import { applyHardGate, buildCanonicalJobId, calculateConfidence, scoreJob, verifyJob } from './lib/jobs.js';
import { CONFIG_PATHS, STATE_PATHS, runBundleDirForGeneratedAt, runBundlePathForGeneratedAt } from './lib/paths.js';
import { loadTaxonomies, matchTitleTaxonomy } from './lib/taxonomy.js';
import {
  CandidateProfile,
  FetchManifest,
  EvaluatedJob,
  PreferencesConfig,
  ProfilesConfig,
  RawJobRecord,
  RejectedJobRecord,
  SearchProfile,
} from './lib/types.js';

function pickBestProfile(job: RawJobRecord, profiles: SearchProfile[], titleTaxonomy: Awaited<ReturnType<typeof loadTaxonomies>>['titleTaxonomy']) {
  const title = job.title.toLowerCase();
  const titleMatch = matchTitleTaxonomy(job.title, titleTaxonomy);

  const ranked = profiles
    .map((profile) => {
      let score = 0;

      if (profile.target_titles.some((candidate) => title.includes(candidate.toLowerCase()))) {
        score += 4;
      }

      if ((profile.adjacent_titles ?? []).some((candidate) => title.includes(candidate.toLowerCase()))) {
        score += 2;
      }

      if (titleMatch?.roleFamily === profile.role_family) {
        score += 3;
      }

      return { profile, score };
    })
    .sort((left, right) => right.score - left.score);

  return ranked[0]?.profile ?? profiles[0];
}

function bucketForScore(score: number) {
  if (score >= 85) return 'strong_match' as const;
  if (score >= 72) return 'stretch_match' as const;
  return 'quick_look' as const;
}

async function main() {
  const rawJobs = (await readJsonFile<RawJobRecord[]>(STATE_PATHS.rawJobs)) ?? [];
  await writeTextFile(STATE_PATHS.rejectedJobs, '');
  const candidateProfile = await readJsonFile<CandidateProfile>(STATE_PATHS.candidateProfile);
  const manifest = await readJsonFile<FetchManifest>(STATE_PATHS.fetchManifest);
  const profiles = await readYamlFile<ProfilesConfig>(CONFIG_PATHS.profiles);
  const taxonomies = await loadTaxonomies();
  const preferences = await readYamlFile<PreferencesConfig>(CONFIG_PATHS.preferences);
  const exclusions = await readYamlFile<{ hard_negative_rules?: { title_patterns?: string[]; description_patterns?: string[]; company_patterns?: string[] } }>(
    CONFIG_PATHS.exclusions,
  );
  const scoring = await readYamlFile<{ weights: Record<string, number>; thresholds: Record<string, number> }>(
    CONFIG_PATHS.scoring,
  );

  if (!candidateProfile) {
    throw new Error(`Candidate profile missing at ${STATE_PATHS.candidateProfile}. Run profile-build first.`);
  }

  const enabledProfiles = profiles.profiles.filter((profile) => profile.enabled);

  const seenJobs = (await readJsonFile<string[]>(STATE_PATHS.seenJobs)) ?? [];
  const evaluatedJobs: EvaluatedJob[] = [];
  const acceptedIds: string[] = [];

  for (const job of rawJobs) {
    const verification = await verifyJob(job);
    if (!verification.ok) {
      const rejected: RejectedJobRecord = {
        canonical_job_id: buildCanonicalJobId(job),
        title: job.title,
        company: job.company,
        source_id: job.source_id,
        rejected_by: 'authenticity_gate',
        reason: verification.closed ? 'Listing appears to be closed or expired' : 'Live verification failed',
        evaluated_at: new Date().toISOString(),
      };
      await appendLine(STATE_PATHS.rejectedJobs, JSON.stringify(rejected));
      continue;
    }

    const gate = applyHardGate(job, enabledProfiles, preferences.preferences, {
      title_patterns: exclusions.hard_negative_rules?.title_patterns ?? [],
      description_patterns: exclusions.hard_negative_rules?.description_patterns ?? [],
      company_patterns: exclusions.hard_negative_rules?.company_patterns ?? [],
    });
    if (!gate.eligible) {
      await appendLine(STATE_PATHS.rejectedJobs, JSON.stringify(gate.rejection));
      continue;
    }

    const profile = pickBestProfile(job, enabledProfiles, taxonomies.titleTaxonomy);
    const scored = scoreJob(job, profile, scoring.weights, taxonomies);
    const confidence = calculateConfidence(job);
    const canonicalId = buildCanonicalJobId(job);

    if (scored.total < (scoring.thresholds.minimum_total_score ?? 60)) {
      const rejected: RejectedJobRecord = {
        canonical_job_id: canonicalId,
        title: job.title,
        company: job.company,
        source_id: job.source_id,
        rejected_by: 'ranking_threshold',
        reason: `Score ${scored.total} below threshold`,
        evaluated_at: new Date().toISOString(),
      };
      await appendLine(STATE_PATHS.rejectedJobs, JSON.stringify(rejected));
      continue;
    }

    if (confidence < (scoring.thresholds.minimum_confidence ?? 0.6)) {
      const rejected: RejectedJobRecord = {
        canonical_job_id: canonicalId,
        title: job.title,
        company: job.company,
        source_id: job.source_id,
        rejected_by: 'confidence_threshold',
        reason: `Confidence ${confidence.toFixed(2)} below threshold`,
        evaluated_at: new Date().toISOString(),
      };
      await appendLine(STATE_PATHS.rejectedJobs, JSON.stringify(rejected));
      continue;
    }

    acceptedIds.push(canonicalId);
    evaluatedJobs.push({
      canonical_job_id: canonicalId,
      score: scored.total,
      confidence,
      fit_bucket: bucketForScore(scored.total),
      component_scores: scored.componentScores,
      why_it_matched: [
        `Matched profile ${profile.id}`,
        `Resume source: ${candidateProfile.source}`,
        `Verified live URL: ${verification.finalUrl} via ${verification.method}`,
      ],
      why_it_might_not: [
        job.compensation ? '' : 'Compensation missing or unclear',
        seenJobs.includes(canonicalId) ? 'Already seen in a previous run' : '',
      ].filter(Boolean),
      job: {
        ...job,
        verification_ok: verification.ok,
        verification_method: verification.method,
        verification_checked_at: verification.checkedAt ?? new Date().toISOString(),
        verification_final_url: verification.finalUrl,
        verification_closed: verification.closed,
        verification_note: verification.note,
        canonical_url: verification.finalUrl,
      },
    });
  }

  await writeJsonFile(STATE_PATHS.evaluatedJobs, evaluatedJobs);
  await writeJsonFile(STATE_PATHS.seenJobs, [...new Set([...seenJobs, ...acceptedIds])]);
  if (manifest?.generated_at) {
    const runBundleDir = runBundleDirForGeneratedAt(manifest.generated_at);
    await fs.mkdir(runBundleDir, { recursive: true });
    await writeJsonFile(runBundlePathForGeneratedAt(manifest.generated_at, 'evaluated-jobs.json'), evaluatedJobs);
    await writeJsonFile(
      runBundlePathForGeneratedAt(manifest.generated_at, 'seen-jobs.json'),
      [...new Set([...seenJobs, ...acceptedIds])],
    );
    const rejectedRaw = await fs.readFile(STATE_PATHS.rejectedJobs, 'utf8').catch(() => '');
    await fs.writeFile(
      runBundlePathForGeneratedAt(manifest.generated_at, 'rejected-jobs.jsonl'),
      rejectedRaw,
      'utf8',
    );
  }
  console.log(`Wrote ${evaluatedJobs.length} evaluated jobs to ${STATE_PATHS.evaluatedJobs}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
