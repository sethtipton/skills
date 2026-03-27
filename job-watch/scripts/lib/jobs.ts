import { freshnessRatio, inferSeniority, matchTitleTaxonomy, skillClusterHits } from './taxonomy.js';
import {
  JobVerificationMethod,
  RawJobRecord,
  RejectedJobRecord,
  SearchProfile,
  SkillTaxonomyConfig,
  SourceTrustTier,
  TitleTaxonomyConfig,
} from './types.js';

function normalize(input?: string) {
  return (input ?? '').trim().toLowerCase();
}

function escapeRegex(input: string) {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function preferenceAllowedStates(preferences: Record<string, unknown>) {
  const allowed = preferences.allowed_states;
  if (!Array.isArray(allowed)) {
    return [];
  }

  return allowed
    .map((value) => {
      const label = typeof value === 'string' ? value.trim() : String(value).trim();
      return {
        label,
        normalized: normalize(label),
      };
    })
    .filter((value) => value.normalized && value.normalized !== 'remote');
}

function explicitlyExcludesAllowedState(job: RawJobRecord, preferences: Record<string, unknown>) {
  const allowedStates = preferenceAllowedStates(preferences);
  if (allowedStates.length === 0) {
    return null;
  }

  const combined = [job.location, job.summary, job.raw_text].filter(Boolean).join(' ');
  const normalizedText = normalize(combined);
  if (!normalizedText) {
    return null;
  }

  for (const state of allowedStates) {
    const statePattern = escapeRegex(state.normalized);
    const exclusionPatterns = [
      new RegExp(
        String.raw`\b(?:exclude(?:s|d)?|excluding|except|outside of|not available in|cannot hire in|unable to hire in|not hiring in|ineligible in)\b[^.\n;:]{0,80}\b${statePattern}\b`,
        'i',
      ),
      new RegExp(
        String.raw`\b${statePattern}\b[^.\n;:]{0,48}\b(?:excluded|not eligible|not available|unsupported)\b`,
        'i',
      ),
    ];

    if (exclusionPatterns.some((pattern) => pattern.test(normalizedText))) {
      return state.label;
    }
  }

  return null;
}

function normalizeUrlForIdentity(input?: string) {
  if (!input) {
    return '';
  }

  try {
    const parsed = new URL(input);
    parsed.hash = '';
    const queryKeys = [...parsed.searchParams.keys()].sort();
    for (const key of queryKeys) {
      if (/utm_|ref|tracking|trk|gh_jid|gh_src/i.test(key)) {
        parsed.searchParams.delete(key);
      }
    }
    return parsed.toString().toLowerCase();
  } catch {
    return normalize(input);
  }
}

export function buildCanonicalIdentityKey(job: RawJobRecord) {
  if (job.canonical_source_key) {
    return `source_key::${normalize(job.canonical_source_key)}`;
  }

  if (job.external_job_id) {
    const canonicalUrl = normalizeUrlForIdentity(job.canonical_url ?? job.url);
    let host = 'unknown-host';
    try {
      host = new URL(canonicalUrl || job.url).hostname.replace(/^www\./, '').toLowerCase();
    } catch {
      host = normalize(job.source_id || 'unknown-source');
    }
    return `external::${host}::${normalize(job.external_job_id)}`;
  }

  const normalizedCanonicalUrl = normalizeUrlForIdentity(job.canonical_url ?? job.url);
  if (normalizedCanonicalUrl) {
    return `canonical_url::${normalizedCanonicalUrl}`;
  }

  return [
    normalize(job.company),
    normalize(job.title),
    normalize(job.location),
    normalize(job.employment_type),
    normalize(job.url),
  ]
    .filter(Boolean)
    .join('::');
}

export function buildCanonicalJobId(job: RawJobRecord) {
  return buildCanonicalIdentityKey(job);
}

export async function verifyJobUrl(url: string) {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(15000),
      redirect: 'follow',
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; job-watch/1.0)',
      },
    });
    const html = await response.text();
    const lower = html.toLowerCase();

    const closedByStatus = response.status === 404 || response.status === 410;
    const closed =
      closedByStatus ||
      lower.includes('no longer accepting applications') ||
      lower.includes('job has expired') ||
      lower.includes('position has been filled') ||
      lower.includes('page not found') ||
      lower.includes('job not found') ||
      lower.includes('this job is no longer available') ||
      lower.includes('410 gone');

    return {
      ok: response.ok && !closed,
      status: response.status,
      finalUrl: response.url,
      closed,
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      finalUrl: url,
      closed: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

type JobVerificationResult = {
  ok: boolean;
  status: number | null;
  finalUrl: string;
  closed: boolean;
  error?: string;
  method: JobVerificationMethod;
  checkedAt?: string;
  note?: string;
};

export async function verifyJob(job: RawJobRecord): Promise<JobVerificationResult> {
  if (typeof job.verification_ok === 'boolean') {
    return {
      ok: job.verification_ok,
      status: null,
      finalUrl: job.verification_final_url ?? job.canonical_url ?? job.url,
      closed: job.verification_closed ?? false,
      method: job.verification_method ?? 'imported',
      checkedAt: job.verification_checked_at,
      note: job.verification_note,
    };
  }

  const result = await verifyJobUrl(job.canonical_url ?? job.url);
  return {
    ...result,
    method: 'http',
  };
}

export function applyHardGate(
  job: RawJobRecord,
  profiles: SearchProfile[],
  preferences: Record<string, unknown>,
  exclusionPatterns: {
    title_patterns?: string[];
    description_patterns?: string[];
    company_patterns?: string[];
  },
): { eligible: true } | { eligible: false; rejection: RejectedJobRecord } {
  const lowerTitle = normalize(job.title);
  const lowerSummary = normalize(job.summary ?? job.raw_text);
  for (const pattern of exclusionPatterns.title_patterns ?? []) {
    const regex = new RegExp(pattern, 'i');
    if (regex.test(job.title)) {
      return {
        eligible: false,
        rejection: {
          canonical_job_id: buildCanonicalJobId(job),
          title: job.title,
          company: job.company,
          source_id: job.source_id,
          rejected_by: 'eligibility_gate',
          reason: `Matched hard-negative pattern: ${pattern}`,
          evaluated_at: new Date().toISOString(),
        },
      };
    }
  }

  for (const pattern of exclusionPatterns.description_patterns ?? []) {
    const regex = new RegExp(pattern, 'i');
    if (regex.test(job.summary ?? job.raw_text ?? '')) {
      return {
        eligible: false,
        rejection: {
          canonical_job_id: buildCanonicalJobId(job),
          title: job.title,
          company: job.company,
          source_id: job.source_id,
          rejected_by: 'eligibility_gate',
          reason: `Matched hard-negative pattern: ${pattern}`,
          evaluated_at: new Date().toISOString(),
        },
      };
    }
  }

  for (const pattern of exclusionPatterns.company_patterns ?? []) {
    const regex = new RegExp(pattern, 'i');
    if (regex.test(job.company ?? '')) {
      return {
        eligible: false,
        rejection: {
          canonical_job_id: buildCanonicalJobId(job),
          title: job.title,
          company: job.company,
          source_id: job.source_id,
          rejected_by: 'eligibility_gate',
          reason: `Matched hard-negative pattern: ${pattern}`,
          evaluated_at: new Date().toISOString(),
        },
      };
    }
  }

  if (!job.company && preferences.require_company_name_for_report === true) {
    return {
      eligible: false,
      rejection: {
        canonical_job_id: buildCanonicalJobId(job),
        title: job.title,
        company: job.company,
        source_id: job.source_id,
        rejected_by: 'authenticity_gate',
        reason: 'Missing company name',
        evaluated_at: new Date().toISOString(),
      },
    };
  }

  if (preferences.remote_policy === 'remote_only' && !normalize(job.location).includes('remote')) {
    return {
      eligible: false,
      rejection: {
        canonical_job_id: buildCanonicalJobId(job),
        title: job.title,
        company: job.company,
        source_id: job.source_id,
        rejected_by: 'eligibility_gate',
        reason: 'Remote-only preference not satisfied',
        evaluated_at: new Date().toISOString(),
      },
    };
  }

  const excludedAllowedState = explicitlyExcludesAllowedState(job, preferences);
  if (excludedAllowedState) {
    return {
      eligible: false,
      rejection: {
        canonical_job_id: buildCanonicalJobId(job),
        title: job.title,
        company: job.company,
        source_id: job.source_id,
        rejected_by: 'eligibility_gate',
        reason: `Job explicitly excludes allowed state: ${excludedAllowedState}`,
        evaluated_at: new Date().toISOString(),
      },
    };
  }

  if (lowerTitle === '' && lowerSummary === '') {
    return {
      eligible: false,
      rejection: {
        canonical_job_id: buildCanonicalJobId(job),
        title: job.title,
        company: job.company,
        source_id: job.source_id,
        rejected_by: 'authenticity_gate',
        reason: 'Missing structured title and summary data',
        evaluated_at: new Date().toISOString(),
      },
    };
  }

  return { eligible: true };
}

function scoreTrustTier(tier?: SourceTrustTier) {
  if (tier === 'high') return 1;
  if (tier === 'medium') return 0.65;
  return 0.35;
}

function weightedScore(weight: number, ratio: number) {
  return Math.round(weight * Math.max(0, Math.min(1, ratio)));
}

type ScoreContext = {
  titleTaxonomy: TitleTaxonomyConfig;
  skillTaxonomy: SkillTaxonomyConfig;
};

export function scoreJob(
  job: RawJobRecord,
  profile: SearchProfile,
  weights: Record<string, number>,
  context: ScoreContext,
) {
  const title = normalize(job.title);
  const summary = normalize(job.summary ?? job.raw_text);
  const location = normalize(job.location);
  const compensation = normalize(job.compensation);
  const titleTaxonomyMatch = matchTitleTaxonomy(job.title, context.titleTaxonomy);
  const inferredSeniority = inferSeniority(job.title, context.titleTaxonomy);
  const directTargetMatch = profile.target_titles.some((candidate) => title.includes(normalize(candidate)));
  const adjacentMatch = (profile.adjacent_titles ?? []).some((candidate) => title.includes(normalize(candidate)));
  const roleFamilyMatch = titleTaxonomyMatch?.roleFamily === profile.role_family;
  const matchedClusters = skillClusterHits(summary, context.skillTaxonomy);
  const mustHaveClusters = profile.must_have_skill_clusters ?? [];
  const niceToHaveClusters = profile.nice_to_have_skill_clusters ?? [];
  const mustHits = mustHaveClusters.filter((cluster) => cluster in matchedClusters).length;
  const niceHits = niceToHaveClusters.filter((cluster) => cluster in matchedClusters).length;
  const targetSeniority = new Set((profile.allowed_seniority ?? []).map((value) => normalize(value)));

  const titleFitRatio = directTargetMatch
    ? 1
    : adjacentMatch
      ? 0.82
      : roleFamilyMatch
        ? 0.68
        : titleTaxonomyMatch
          ? 0.45
          : 0.18;

  const seniorityFitRatio =
    targetSeniority.size === 0 || inferredSeniority === 'unknown'
      ? 0.45
      : targetSeniority.has(normalize(inferredSeniority))
        ? 1
        : inferredSeniority === 'entry' || inferredSeniority === 'junior'
          ? 0.05
          : inferredSeniority === 'mid'
            ? 0.2
            : 0.35;

  const mustCoverage = mustHaveClusters.length === 0 ? 1 : mustHits / mustHaveClusters.length;
  const niceCoverage = niceToHaveClusters.length === 0 ? 0.4 : niceHits / niceToHaveClusters.length;
  const skillFitRatio = Math.min(1, mustCoverage * 0.75 + niceCoverage * 0.35);
  const domainFitRatio =
    roleFamilyMatch || mustHits > 0
      ? 1
      : summary.includes('design system') || summary.includes('component')
        ? 0.7
        : 0.3;
  const locationFitRatio = location.includes('remote')
    ? 1
    : location.includes('united states') || /\b[A-Z]{2}\b/.test(job.location ?? '')
      ? 0.65
      : 0.45;
  const compensationFitRatio = compensation.includes('$') ? 1 : 0.35;
  const freshnessFitRatio = freshnessRatio(job.posted_at);
  const stretchRatio =
    !directTargetMatch && (adjacentMatch || roleFamilyMatch || mustHits > 0) ? 1 : 0;

  const componentScores = {
    title_fit: weightedScore(weights.title_fit ?? 0, titleFitRatio),
    seniority_fit: weightedScore(weights.seniority_fit ?? 0, seniorityFitRatio),
    skill_fit: weightedScore(weights.skill_fit ?? 0, skillFitRatio),
    domain_fit: weightedScore(weights.domain_fit ?? 0, domainFitRatio),
    location_fit: weightedScore(weights.location_fit ?? 0, locationFitRatio),
    compensation_fit: weightedScore(weights.compensation_fit ?? 0, compensationFitRatio),
    source_trust: weightedScore(weights.source_trust ?? 0, scoreTrustTier(job.source_trust_tier)),
    freshness: weightedScore(weights.freshness ?? 0, freshnessFitRatio),
    stretch_bonus: weightedScore(weights.stretch_bonus ?? 0, stretchRatio),
  };

  const total = Object.values(componentScores).reduce((sum, value) => sum + value, 0);
  return { total, componentScores };
}

export function calculateConfidence(job: RawJobRecord) {
  let confidence = 0.5;
  if (job.company) confidence += 0.15;
  if (job.title) confidence += 0.1;
  if (job.compensation) confidence += 0.05;
  if (job.external_job_id) confidence += 0.05;
  if (job.canonical_url) confidence += 0.05;
  if (job.posted_at) confidence += 0.05;
  if (job.source_trust_tier === 'high') confidence += 0.15;
  if (job.source_trust_tier === 'medium') confidence += 0.1;
  if (job.summary && job.summary.length > 120) confidence += 0.1;
  return Math.max(0, Math.min(1, confidence));
}
