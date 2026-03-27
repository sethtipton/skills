import { buildCanonicalIdentityKey } from './jobs.js';
import { JobVerificationMethod, RawJobRecord, SourceCatalog, SourceConfig } from './types.js';

type ImportedVerificationInput = {
  ok: boolean;
  method?: JobVerificationMethod;
  checked_at?: string;
  final_url?: string;
  closed?: boolean;
  note?: string;
};

export type ImportedRawJobInput = Partial<RawJobRecord> & {
  source_id: string;
  title: string;
  url: string;
  verification?: ImportedVerificationInput;
};

function cleanText(input?: string) {
  return (input ?? '').replace(/\s+/g, ' ').trim();
}

function absoluteUrl(baseUrl: string, maybeRelative?: string | null) {
  if (!maybeRelative) {
    return baseUrl;
  }

  try {
    return new URL(maybeRelative, baseUrl).toString();
  } catch {
    return maybeRelative;
  }
}

function normalizeVerification(
  input: ImportedRawJobInput,
  sourceUrl: string,
  canonicalUrl: string,
) {
  const verification = input.verification;
  const hasVerification =
    verification !== undefined || typeof input.verification_ok === 'boolean' || Boolean(input.verification_method);
  const method =
    verification?.method ??
    input.verification_method ??
    (hasVerification ? 'imported' : undefined);
  const finalUrl = absoluteUrl(
    canonicalUrl || sourceUrl,
    verification?.final_url ?? input.verification_final_url ?? canonicalUrl,
  );

  return {
    verification_ok:
      verification?.ok ?? (typeof input.verification_ok === 'boolean' ? input.verification_ok : undefined),
    verification_method: method,
    verification_checked_at: cleanText(verification?.checked_at ?? input.verification_checked_at ?? '') || undefined,
    verification_final_url: hasVerification ? finalUrl || undefined : undefined,
    verification_closed:
      verification?.closed ?? (typeof input.verification_closed === 'boolean' ? input.verification_closed : undefined),
    verification_note: cleanText(verification?.note ?? input.verification_note ?? '') || undefined,
  };
}

function sourcePriorityMap(sourceCatalog: SourceCatalog) {
  return Object.fromEntries(
    sourceCatalog.sources.map((source) => [source.id, source.dedupe_priority ?? 0]),
  ) as Record<string, number>;
}

function rawJobRichness(job: RawJobRecord) {
  return (
    (job.summary?.length ?? 0) +
    (job.raw_text?.length ?? 0) +
    (job.compensation ? 80 : 0) +
    (job.employment_type ? 40 : 0) +
    (job.location ? 30 : 0)
  );
}

export function normalizeImportedJobRecord(
  input: ImportedRawJobInput,
  source: SourceConfig,
): RawJobRecord {
  const sourceUrl = cleanText(input.url);
  const canonicalUrl = input.canonical_url
    ? absoluteUrl(sourceUrl, cleanText(input.canonical_url))
    : sourceUrl;
  const rawText = cleanText(input.raw_text ?? input.summary ?? '');
  const verification = normalizeVerification(input, sourceUrl, canonicalUrl);

  const normalized: RawJobRecord = {
    title: cleanText(input.title),
    company: cleanText(input.company ?? '') || undefined,
    canonical_company: cleanText(input.canonical_company ?? input.company ?? '') || undefined,
    location: cleanText(input.location ?? '') || undefined,
    employment_type: cleanText(input.employment_type ?? '') || undefined,
    compensation: cleanText(input.compensation ?? '') || undefined,
    source_id: source.id,
    source_name: source.name,
    source_kind: source.kind,
    source_trust_tier: source.trust_tier,
    source_collection_policy: source.collection_policy,
    source_automation_policy: source.automation_policy,
    source_risk_tier: source.risk_tier,
    url: sourceUrl,
    canonical_url: canonicalUrl,
    canonical_source_key: cleanText(input.canonical_source_key ?? '') || undefined,
    external_job_id: cleanText(input.external_job_id ?? '') || undefined,
    summary: cleanText(input.summary ?? '') || undefined,
    posted_at: cleanText(input.posted_at ?? '') || undefined,
    remote_policy: cleanText(input.remote_policy ?? '') || undefined,
    role_family: cleanText(input.role_family ?? '') || undefined,
    canonical_title: cleanText(input.canonical_title ?? '') || undefined,
    matched_skill_clusters: input.matched_skill_clusters?.filter(Boolean),
    raw_text: rawText || undefined,
    ...verification,
  };

  if (!normalized.canonical_source_key) {
    normalized.canonical_source_key = buildCanonicalIdentityKey(normalized);
  }

  return normalized;
}

export function mergeRawJobs(
  existingJobs: RawJobRecord[],
  incomingJobs: RawJobRecord[],
  sourceCatalog: SourceCatalog,
  replaceSourceIds: string[] = [],
) {
  const priorityBySource = sourcePriorityMap(sourceCatalog);
  const replaceSet = new Set(replaceSourceIds);
  const deduped = new Map<string, RawJobRecord>();
  const seedJobs = replaceSet.size > 0
    ? existingJobs.filter((job) => !replaceSet.has(job.source_id))
    : existingJobs;

  for (const job of [...seedJobs, ...incomingJobs]) {
    const key = buildCanonicalIdentityKey(job);
    const existing = deduped.get(key);
    if (!existing) {
      deduped.set(key, job);
      continue;
    }

    const existingPriority = priorityBySource[existing.source_id] ?? 0;
    const candidatePriority = priorityBySource[job.source_id] ?? 0;
    const candidateWins =
      candidatePriority > existingPriority ||
      (candidatePriority === existingPriority && rawJobRichness(job) > rawJobRichness(existing));

    if (candidateWins) {
      deduped.set(key, job);
    }
  }

  return [...deduped.values()];
}
