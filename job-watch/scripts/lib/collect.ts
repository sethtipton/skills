import { load } from 'cheerio';

import { buildCanonicalIdentityKey } from './jobs.js';
import { gatherTitlePhrases, loadTaxonomies, matchTitleTaxonomy, skillClusterHits } from './taxonomy.js';
import {
  RawJobRecord,
  SearchProfile,
  SkillTaxonomyConfig,
  SourceCatalog,
  SourceConfig,
  TitleTaxonomyConfig,
} from './types.js';

const REQUEST_HEADERS = {
  'user-agent': 'Mozilla/5.0 (compatible; job-watch/1.0)',
};

const DEFAULT_TIMEOUT_MS = 15000;
const DETAIL_CONCURRENCY = 4;
const MAX_JOBS_PER_SOURCE = positiveIntFromEnv('JOB_WATCH_MAX_JOBS_PER_SOURCE', 250);
const MAX_PAGES_PER_SOURCE = positiveIntFromEnv('JOB_WATCH_MAX_PAGES_PER_SOURCE', 12);
const MAX_RETRIES = 2;
const SHELL_NETWORK_DISABLED = process.env.CODEX_SANDBOX_NETWORK_DISABLED === '1';

type SourceCollectionResult = {
  jobs: RawJobRecord[];
  warnings: string[];
};

type Matcher = {
  phrases: string[];
  strongTitlePatterns: RegExp[];
};

type CollectorContext = {
  profiles: SearchProfile[];
  sourceCatalog: SourceCatalog;
};

type LoadedCollectorContext = CollectorContext & {
  titleTaxonomy: TitleTaxonomyConfig;
  skillTaxonomy: SkillTaxonomyConfig;
};

function positiveIntFromEnv(name: string, fallback: number) {
  const raw = process.env[name];
  if (!raw) {
    return fallback;
  }

  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function normalize(input?: string) {
  return (input ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function cleanText(input?: string) {
  return (input ?? '').replace(/\s+/g, ' ').trim();
}

function decodeHtmlEntities(input: string) {
  return input
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function stripHtml(input?: string) {
  if (!input) {
    return '';
  }

  const $ = load(input);
  return cleanText($.text());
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

function trimJobs(jobs: RawJobRecord[]) {
  return jobs.slice(0, MAX_JOBS_PER_SOURCE);
}

function mergeUniqueJobs(existing: RawJobRecord[], incoming: RawJobRecord[]) {
  const seen = new Set(existing.map((job) => buildCanonicalIdentityKey(job)));
  for (const job of incoming) {
    const key = buildCanonicalIdentityKey(job);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    existing.push(job);
  }
}

function nextPageUrl(currentUrl: string, html: string) {
  const $ = load(html);
  const candidates = [
    $('a[rel="next"]').first().attr('href'),
    $('a[aria-label="Next"]').first().attr('href'),
    $('a[title="Next"]').first().attr('href'),
    $('a')
      .toArray()
      .map((element) => $(element))
      .find((element) => /^(next|next page)$/i.test(cleanText(element.text())))
      ?.attr('href'),
  ].filter(Boolean);

  const nextHref = candidates[0];
  if (!nextHref) {
    return null;
  }

  const nextUrl = absoluteUrl(currentUrl, nextHref);
  return nextUrl === currentUrl ? null : nextUrl;
}

async function collectPaginatedHtmlJobs(args: {
  initialUrl: string;
  parsePage: (html: string) => RawJobRecord[];
}) {
  const jobs: RawJobRecord[] = [];
  const visited = new Set<string>();
  let currentUrl: string | null = args.initialUrl;
  let pageCount = 0;

  while (currentUrl && !visited.has(currentUrl) && pageCount < MAX_PAGES_PER_SOURCE) {
    visited.add(currentUrl);
    const html = await fetchText(currentUrl);
    const pageJobs = args.parsePage(html);
    mergeUniqueJobs(jobs, pageJobs);
    pageCount += 1;

    if (pageJobs.length === 0 || jobs.length >= MAX_JOBS_PER_SOURCE) {
      break;
    }

    currentUrl = nextPageUrl(currentUrl, html);
  }

  return trimJobs(jobs);
}

export function buildRoleMatcher(
  profiles: SearchProfile[],
  titleTaxonomy: TitleTaxonomyConfig,
): Matcher {
  const phrases = [...new Set(
    profiles
      .flatMap((profile) => [
        ...profile.target_titles,
        ...(profile.adjacent_titles ?? []),
        ...(profile.search_terms ?? []),
        ...gatherTitlePhrases(titleTaxonomy),
      ])
      .map((value) => normalize(value))
      .filter((value) => value.length >= 4),
  )];

  return {
    phrases,
    strongTitlePatterns: [
      /front\s*end/i,
      /frontend/i,
      /\bui engineer\b/i,
      /\bui developer\b/i,
      /design system/i,
      /product ui/i,
      /web ui/i,
      /frontend platform/i,
    ],
  };
}

function looksRelevant(title: string, summary: string, matcher: Matcher) {
  const normalizedTitle = normalize(title);
  const normalizedSummary = normalize(summary);
  const combined = `${normalizedTitle} ${normalizedSummary}`.trim();

  if (matcher.strongTitlePatterns.some((pattern) => pattern.test(title))) {
    return true;
  }

  if (
    matcher.phrases.some((phrase) => combined.includes(phrase)) &&
    /(engineer|developer|frontend|front end|ui|react|web)/i.test(title)
  ) {
    return true;
  }

  return false;
}

function isCompensationText(value: string) {
  return /(\$|usd|eur|gbp|depends on experience|annually|per year|per hour)/i.test(value);
}

function isEmploymentTypeText(value: string) {
  return /(full[- ]?time|part[- ]?time|contract|temporary|internship|intern|freelance)/i.test(value);
}

function format4DayWeekCompensation(item: Record<string, unknown>) {
  const lower = Number(item.salary_lower ?? 0);
  const upper = Number(item.salary_upper ?? 0);
  const currency = String(item.salary_currency ?? '').trim();
  const period = cleanText(String(item.salary_period ?? ''));

  if (!lower && !upper) {
    return undefined;
  }

  const parts = [];
  if (lower) {
    parts.push(`${currency}${lower.toLocaleString('en-US')}`);
  }
  if (upper) {
    parts.push(`${currency}${upper.toLocaleString('en-US')}`);
  }

  const range = parts.length === 2 ? `${parts[0]}-${parts[1]}` : parts[0];
  return period ? `${range} ${period}` : range;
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

function dedupeJobs(jobs: RawJobRecord[], sourceCatalog: SourceCatalog) {
  const priorityBySource = sourcePriorityMap(sourceCatalog);
  const deduped = new Map<string, RawJobRecord>();

  for (const job of jobs) {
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

async function fetchText(url: string) {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
      redirect: 'follow',
      headers: REQUEST_HEADERS,
    });

    if (response.ok) {
      return response.text();
    }

    if (response.status === 429 && attempt < MAX_RETRIES) {
      const retryAfterHeader = response.headers.get('retry-after');
      const retryAfterSeconds = Number.parseInt(retryAfterHeader ?? '', 10);
      const waitMs = Number.isNaN(retryAfterSeconds)
        ? 1500 * (attempt + 1)
        : retryAfterSeconds * 1000;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      continue;
    }

    throw new Error(`Request failed with status ${response.status} for ${url}`);
  }

  throw new Error(`Request failed for ${url}`);
}

async function fetchJson<T>(url: string, init?: RequestInit) {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
      redirect: 'follow',
      ...init,
      headers: {
        ...REQUEST_HEADERS,
        ...(init?.headers ?? {}),
      },
    });

    if (response.ok) {
      return response.json() as Promise<T>;
    }

    if (response.status === 429 && attempt < MAX_RETRIES) {
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
      continue;
    }

    throw new Error(`Request failed with status ${response.status} for ${url}`);
  }

  throw new Error(`Request failed for ${url}`);
}

async function mapLimit<T, R>(
  values: T[],
  limit: number,
  mapper: (value: T) => Promise<R>,
) {
  const results: R[] = [];
  let index = 0;

  async function worker() {
    while (index < values.length) {
      const currentIndex = index;
      index += 1;
      results[currentIndex] = await mapper(values[currentIndex]);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, values.length) }, () => worker()),
  );

  return results;
}

function normalizeJobRecord(job: RawJobRecord, source: SourceConfig) {
  return {
    ...job,
    canonical_company: cleanText(job.company ?? '') || undefined,
    canonical_url: job.canonical_url ? absoluteUrl(job.url, job.canonical_url) : job.canonical_url,
    canonical_source_key: job.canonical_source_key ?? buildCanonicalIdentityKey(job),
    source_collection_policy: source.collection_policy,
    source_automation_policy: source.automation_policy,
    source_risk_tier: source.risk_tier,
  } satisfies RawJobRecord;
}

function canonicalHostKey(url: string) {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace(/^www\./, '').toLowerCase()}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return url;
  }
}

function parseLinkedInExternalId(url: string) {
  const match = url.match(/\/view\/(\d+)/);
  return match?.[1];
}

function parseDiceExternalId(url: string) {
  const match = url.match(/\/detail\/([^/?]+)/i);
  return match?.[1];
}

function parseBuiltInExternalId(url: string) {
  const match = url.match(/\/(\d+)$/);
  return match?.[1];
}

function parseGreenhouseJobBoardUrl(url: string) {
  try {
    const parsed = new URL(url);
    if (!/boards\.greenhouse\.io$/i.test(parsed.hostname)) {
      return null;
    }

    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length >= 3 && parts[1] === 'jobs') {
      return {
        boardToken: parts[0],
        jobId: parts[2] ?? parts[1],
      };
    }

    if (parts.length >= 2 && parts[1] === 'jobs') {
      return {
        boardToken: parts[0],
        jobId: parts[2],
      };
    }

    return null;
  } catch {
    return null;
  }
}

type GreenhouseJobPayload = {
  id?: number;
  internal_job_id?: number;
  title?: string;
  absolute_url?: string;
  location?: { name?: string };
  updated_at?: string;
  content?: string;
  metadata?: Array<{ name?: string; value?: string }>;
};

type GreenhouseBoardJobsPayload = {
  jobs?: GreenhouseJobPayload[];
};

type TaleoSearchPayload = {
  requisitionList?: Array<{
    jobId?: string;
    contestNo?: string;
    column?: string[];
    linkedColumn?: number;
    locationsColumns?: number[];
  }>;
  pagingData?: {
    currentPageNo?: number;
    pageSize?: number;
    totalCount?: number;
  };
};

type RemoteFrontendJobPayload = {
  id?: string;
  board?: string;
  author?: string;
  categories?: string | null;
  company?: {
    name?: string;
  };
  createdAt?: string;
  location?: string | null;
  salary?: string | number | null;
  title?: string;
  link?: string;
};

type RemoteFrontendPagePayload = {
  props?: {
    pageProps?: {
      jobs?: RemoteFrontendJobPayload[];
    };
  };
};

type YcLandingPayload = {
  component?: string;
  props?: {
    jobPostings?: Array<{
      id?: number;
      title?: string;
      url?: string;
      applyUrl?: string;
      location?: string;
      type?: string;
      role?: string;
      roleSpecificType?: string;
      prettyRole?: string;
      salaryRange?: string;
      equityRange?: string;
      minExperience?: string;
      visa?: string;
      skills?: string[];
      isIncomplete?: boolean;
      companyName?: string;
      companyBatchName?: string;
      companyOneLiner?: string;
      createdAt?: string;
      lastActive?: string;
    }>;
  };
};

type YcDetailPayload = {
  component?: string;
  props?: {
    job?: {
      description?: string;
      skills?: string[];
      salaryRange?: string;
      equityRange?: string;
      minExperience?: string;
      visa?: string;
    };
  };
};

type RssItem = {
  title?: string;
  link?: string;
  description?: string;
  categories: string[];
  pubDate?: string;
  extras: Record<string, string[]>;
};

type RemoteOkJobPayload = {
  id?: number | string;
  company?: string;
  position?: string;
  location?: string;
  salary_min?: number;
  salary_max?: number;
  tags?: string[];
  url?: string;
  apply_url?: string;
  description?: string;
  date?: string;
};

function parseGreenhouseBoardToken(url: string) {
  try {
    const parsed = new URL(url);
    if (!/greenhouse\.io$/i.test(parsed.hostname)) {
      return null;
    }

    const parts = parsed.pathname.split('/').filter(Boolean);
    return parts[0] ?? null;
  } catch {
    return null;
  }
}

function parseEmbeddedJsonAttribute<T>(html: string, selector: string) {
  const $ = load(html);
  const raw = $(selector).attr('data-page') ?? $(selector).html();
  if (!raw) {
    return null;
  }

  return JSON.parse(decodeHtmlEntities(raw)) as T;
}

function decodeXmlText(input?: string) {
  if (!input) {
    return '';
  }

  return decodeHtmlEntities(input)
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1')
    .replace(/^\s+|\s+$/g, '');
}

function parseRssItems(xml: string) {
  const items: RssItem[] = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];

  for (const rawItem of itemMatches) {
    const extras: Record<string, string[]> = {};
    const getFirst = (tagName: string) => {
      const match = rawItem.match(new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i'));
      return decodeXmlText(match?.[1]);
    };
    const getAll = (tagName: string) =>
      [...rawItem.matchAll(new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'gi'))]
        .map((match) => decodeXmlText(match[1]))
        .filter(Boolean);

    for (const namespacedTag of [
      'skills',
      'region',
      'country',
      'state',
      'type',
      'himalayasJobs:companyName',
      'himalayasJobs:locationRestriction',
      'content:encoded',
    ]) {
      const values = getAll(namespacedTag);
      if (values.length > 0) {
        extras[namespacedTag] = values;
      }
    }

    items.push({
      title: getFirst('title') || undefined,
      link: getFirst('link') || undefined,
      description: getFirst('description') || undefined,
      categories: getAll('category'),
      pubDate: getFirst('pubDate') || undefined,
      extras,
    });
  }

  return items;
}

function parseRemoteFrontendPagePayload(html: string) {
  const $ = load(html);
  const raw = $('script#__NEXT_DATA__').html();
  if (!raw) {
    return null;
  }

  return JSON.parse(raw) as RemoteFrontendPagePayload;
}

function taleoJobDetailUrl(source: SourceConfig, jobId: string) {
  const parsed = new URL(source.url);
  return `${parsed.origin}/careersection/oh_ext/jobdetail.ftl?job=${encodeURIComponent(jobId)}&lang=en`;
}

function wwrFeedUrl(source: SourceConfig) {
  return source.url.endsWith('.rss') ? source.url : `${source.url}.rss`;
}

function remoteOkApiUrl(source: SourceConfig) {
  const parsed = new URL(source.url);
  return `${parsed.origin}/api`;
}

function himalayasFeedUrl(source: SourceConfig) {
  const parsed = new URL(source.url);
  return `${parsed.origin}/jobs/rss`;
}

function parsePubDate(value?: string) {
  if (!value) {
    return undefined;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }

  return date.toISOString().slice(0, 10);
}

function parseCompensationFromText(text: string) {
  const match = text.match(/\$\s?\d[\d,]*(?:\s?-\s?\$?\d[\d,]*)?(?:\s*(?:USD|usd|annually|per year|\/year|\/hr|hour))?/);
  return match ? cleanText(match[0]) : undefined;
}

function parseEmploymentTypeFromText(text: string) {
  if (/full[- ]?time/i.test(text)) return 'full_time';
  if (/part[- ]?time/i.test(text)) return 'part_time';
  if (/contract/i.test(text)) return 'contract';
  if (/intern/i.test(text)) return 'internship';
  return undefined;
}

function titleLooksFrontendFocused(title: string) {
  return /front\s*end|frontend|\bui engineer\b|\bui developer\b|design system|react/i.test(title);
}

function summaryLooksFrontendFocused(summary: string) {
  return /front\s*end|frontend|\breact\b|\btypescript\b|\bui\b|design system|component library|accessibility/i.test(summary);
}

function looksRelevantRemoteOk(item: RemoteOkJobPayload, matcher: Matcher) {
  const title = cleanText(item.position ?? '');
  const description = stripHtml(item.description ?? '');
  const tags = (item.tags ?? []).map((tag) => normalize(tag));
  const titleLower = normalize(title);
  const titleHasNegative = /\b(accountant|marketing|sales|hr|human resources|recruiter|customer support|designer|interior|backend|back-end)\b/.test(
    titleLower,
  );

  if (titleHasNegative) {
    return false;
  }

  if (titleLooksFrontendFocused(title)) {
    return true;
  }

  const hasStrongFrontendTag = tags.some((tag) =>
    ['frontend', 'front-end', 'react', 'typescript', 'ui', 'angular', 'vue', 'accessibility', 'design'].includes(tag),
  );
  const titleIsBuildRole = /\b(engineer|developer|architect|lead)\b/i.test(title);
  if (hasStrongFrontendTag && titleIsBuildRole && summaryLooksFrontendFocused(description)) {
    return true;
  }

  return looksRelevant(title, `${description} ${(item.tags ?? []).join(' ')}`, matcher) && summaryLooksFrontendFocused(description);
}

function parseTaleoLocation(raw?: string) {
  const cleaned = cleanText(raw ?? '');
  if (!cleaned) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(cleaned) as string[];
    return cleanText(parsed.join(', ')) || undefined;
  } catch {
    return cleaned;
  }
}

function combineTextParts(parts: Array<string | undefined>) {
  return cleanText(parts.filter(Boolean).join(' '));
}

function inferGreenhouseCompany(source: SourceConfig, boardToken: string) {
  const cleanedName = cleanText(source.name)
    .replace(/\bgreenhouse\b/gi, '')
    .replace(/\b(job board|jobs|careers|board)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleanedName) {
    return cleanedName;
  }

  return boardToken.replace(/[-_]+/g, ' ');
}

export function parseGreenhouseJobsFromPayload(
  source: SourceConfig,
  matcher: Matcher,
  boardToken: string,
  payload: GreenhouseBoardJobsPayload,
) {
  const inferredCompany = inferGreenhouseCompany(source, boardToken);

  return (payload.jobs ?? [])
    .map((item) => {
      const canonicalUrl = cleanText(item.absolute_url ?? source.url) || source.url;
      const externalJobId = String(item.internal_job_id ?? item.id ?? '').trim() || undefined;
      const summary = stripHtml(item.content ?? '');
      const title = cleanText(item.title ?? '');

      return normalizeJobRecord(
        {
          title,
          company: inferredCompany || undefined,
          location: cleanText(item.location?.name ?? '') || undefined,
          source_id: source.id,
          source_name: source.name,
          source_kind: source.kind,
          source_trust_tier: source.trust_tier,
          url: canonicalUrl,
          canonical_url: canonicalUrl,
          external_job_id: externalJobId,
          canonical_source_key: externalJobId
            ? `greenhouse::${boardToken}::${externalJobId}`
            : `greenhouse::${boardToken}::${canonicalHostKey(canonicalUrl)}`,
          summary,
          posted_at: cleanText(item.updated_at ?? '').slice(0, 10) || undefined,
          raw_text: summary,
        },
        source,
      );
    })
    .filter((job) => looksRelevant(job.title, `${job.summary ?? ''} ${job.raw_text ?? ''}`, matcher))
    .slice(0, MAX_JOBS_PER_SOURCE);
}

async function fetchGreenhouseJob(url: string) {
  const parsed = parseGreenhouseJobBoardUrl(url);
  if (!parsed) {
    return null;
  }

  const payload = await fetchJson<GreenhouseJobPayload>(
    `https://boards-api.greenhouse.io/v1/boards/${parsed.boardToken}/jobs/${parsed.jobId}?content=true`,
  );

  return {
    external_job_id: String(payload.internal_job_id ?? payload.id ?? parsed.jobId),
    canonical_url: cleanText(payload.absolute_url ?? url),
    location: cleanText(payload.location?.name ?? '') || undefined,
    posted_at: cleanText(payload.updated_at ?? '').slice(0, 10) || undefined,
    summary: stripHtml(payload.content ?? ''),
  };
}

async function enrichJobDescription(url: string, markers: string[]) {
  const greenhouse = await fetchGreenhouseJob(url).catch(() => null);
  if (greenhouse?.summary) {
    return greenhouse;
  }

  const html = await fetchText(url);
  return {
    summary: extractWindow(extractMainText(html), markers),
  };
}

async function collectGreenhouseJobs(
  source: SourceConfig,
  matcher: Matcher,
) {
  const boardToken = parseGreenhouseBoardToken(source.url);
  if (!boardToken) {
    throw new Error('Greenhouse source URL must point at a public Greenhouse board.');
  }

  const payload = await fetchJson<GreenhouseBoardJobsPayload>(
    `https://boards-api.greenhouse.io/v1/boards/${boardToken}/jobs?content=true`,
  );

  return parseGreenhouseJobsFromPayload(source, matcher, boardToken, payload);
}

type UsaJobsResponse = {
  SearchResult?: {
    SearchResultItems?: Array<{
      MatchedObjectId?: string;
      MatchedObjectDescriptor?: {
        PositionID?: string;
        PositionTitle?: string;
        PositionURI?: string;
        ApplyURI?: string[];
        OrganizationName?: string;
        PositionLocationDisplay?: string;
        PositionSchedule?: Array<{ Name?: string }>;
        UserArea?: {
          Details?: {
            JobSummary?: string;
            MajorDuties?: string[];
            PublicationStartDate?: string;
            PositionRemuneration?: Array<{
              MinimumRange?: string;
              MaximumRange?: string;
              RateIntervalCode?: string;
            }>;
          };
        };
      };
    }>;
  };
};

function formatUsaJobsCompensation(
  remuneration?: Array<{ MinimumRange?: string; MaximumRange?: string; RateIntervalCode?: string }>,
) {
  const first = remuneration?.[0];
  if (!first) {
    return undefined;
  }

  const min = cleanText(first.MinimumRange ?? '');
  const max = cleanText(first.MaximumRange ?? '');
  const interval = cleanText(first.RateIntervalCode ?? '');
  if (!min && !max) {
    return undefined;
  }

  return [min && `$${min}`, max && `$${max}`].filter(Boolean).join(' - ') + (interval ? ` ${interval}` : '');
}

export function parseUsaJobsPayload(source: SourceConfig, matcher: Matcher, payload: UsaJobsResponse) {
  return (payload.SearchResult?.SearchResultItems ?? [])
    .map((item) => {
      const descriptor = item.MatchedObjectDescriptor ?? {};
      const details = descriptor.UserArea?.Details;
      const positionUrl = cleanText(descriptor.PositionURI ?? '');
      const summary = cleanText(
        [details?.JobSummary ?? '', ...(details?.MajorDuties ?? [])].filter(Boolean).join(' '),
      );

      return normalizeJobRecord(
        {
          title: cleanText(descriptor.PositionTitle ?? ''),
          company: cleanText(descriptor.OrganizationName ?? '') || undefined,
          location: cleanText(descriptor.PositionLocationDisplay ?? '') || undefined,
          employment_type:
            cleanText(descriptor.PositionSchedule?.map((entry) => entry.Name).filter(Boolean).join(', ') ?? '')
              .toLowerCase()
              .replace(/\s+/g, '_') || undefined,
          compensation: formatUsaJobsCompensation(details?.PositionRemuneration),
          source_id: source.id,
          source_name: source.name,
          source_kind: source.kind,
          source_trust_tier: source.trust_tier,
          url: positionUrl || source.url,
          canonical_url: positionUrl || source.url,
          external_job_id: cleanText(descriptor.PositionID ?? item.MatchedObjectId ?? '') || undefined,
          posted_at: cleanText(details?.PublicationStartDate ?? '').slice(0, 10) || undefined,
          summary,
          raw_text: summary,
        },
        source,
      );
    })
    .filter((job) => job.title && looksRelevant(job.title, `${job.summary ?? ''} ${job.raw_text ?? ''}`, matcher))
    .slice(0, MAX_JOBS_PER_SOURCE);
}

type AdzunaPayload = {
  results?: Array<{
    id?: string;
    title?: string;
    description?: string;
    redirect_url?: string;
    created?: string;
    contract_time?: string;
    contract_type?: string;
    salary_min?: number;
    salary_max?: number;
    company?: { display_name?: string };
    location?: { display_name?: string };
  }>;
};

function formatAdzunaCompensation(item: NonNullable<AdzunaPayload['results']>[number]) {
  if (!item.salary_min && !item.salary_max) {
    return undefined;
  }

  const values = [item.salary_min, item.salary_max]
    .filter((value): value is number => typeof value === 'number' && value > 0)
    .map((value) => `$${Math.round(value).toLocaleString('en-US')}`);

  return values.length > 1 ? `${values[0]} - ${values[1]}` : values[0];
}

export function parseAdzunaPayload(source: SourceConfig, matcher: Matcher, payload: AdzunaPayload) {
  return (payload.results ?? [])
    .map((item) =>
      normalizeJobRecord(
        {
          title: cleanText(item.title ?? ''),
          company: cleanText(item.company?.display_name ?? '') || undefined,
          location: cleanText(item.location?.display_name ?? '') || undefined,
          employment_type: cleanText([item.contract_time, item.contract_type].filter(Boolean).join(' '))
            .toLowerCase()
            .replace(/\s+/g, '_') || undefined,
          compensation: formatAdzunaCompensation(item),
          source_id: source.id,
          source_name: source.name,
          source_kind: source.kind,
          source_trust_tier: source.trust_tier,
          url: cleanText(item.redirect_url ?? source.url),
          canonical_url: cleanText(item.redirect_url ?? source.url),
          external_job_id: cleanText(item.id ?? '') || undefined,
          posted_at: cleanText(item.created ?? '').slice(0, 10) || undefined,
          summary: stripHtml(item.description ?? ''),
          raw_text: stripHtml(item.description ?? ''),
        },
        source,
      ),
    )
    .filter((job) => job.title && looksRelevant(job.title, `${job.summary ?? ''} ${job.raw_text ?? ''}`, matcher))
    .slice(0, MAX_JOBS_PER_SOURCE);
}

function extractMainText(html: string) {
  const $ = load(html);
  $('script, style, noscript').remove();
  return cleanText($('main').text() || $('body').text());
}

function extractWindow(text: string, markers: string[], fallbackLength = 5000) {
  const normalized = cleanText(text);
  const index = markers
    .map((marker) => normalized.indexOf(marker))
    .filter((value) => value >= 0)
    .sort((left, right) => left - right)[0];

  if (index === undefined) {
    return normalized.slice(0, fallbackLength);
  }

  return normalized.slice(index, index + fallbackLength);
}

export function parseTaleoJobsFromPayload(
  source: SourceConfig,
  matcher: Matcher,
  payload: TaleoSearchPayload,
) {
  return (payload.requisitionList ?? [])
    .map((item) => {
      const title = cleanText(item.column?.[0] ?? '');
      const contestNo = cleanText(item.contestNo ?? item.column?.[1] ?? '') || undefined;
      const company = cleanText(item.column?.[2] ?? '') || undefined;
      const location = parseTaleoLocation(item.column?.[3]);
      const employmentType =
        cleanText(item.column?.[5] ?? '')
          .toLowerCase()
          .replace(/\s+/g, '_') || undefined;
      const compensation = cleanText(item.column?.[6] ?? '') || undefined;
      const jobId = cleanText(item.jobId ?? '') || contestNo;
      const url = jobId ? taleoJobDetailUrl(source, jobId) : source.url;

      return normalizeJobRecord(
        {
          title,
          company,
          location,
          employment_type: employmentType,
          compensation,
          source_id: source.id,
          source_name: source.name,
          source_kind: source.kind,
          source_trust_tier: source.trust_tier,
          url,
          canonical_url: url,
          external_job_id: jobId || undefined,
          canonical_source_key: jobId ? `taleo::${jobId}` : canonicalHostKey(url),
          summary: combineTextParts([contestNo, company, location, item.column?.[4], item.column?.[5]]),
          raw_text: cleanText((item.column ?? []).join(' ')),
        },
        source,
      );
    })
    .filter((job) => job.title && looksRelevant(job.title, `${job.summary ?? ''} ${job.raw_text ?? ''}`, matcher))
    .slice(0, MAX_JOBS_PER_SOURCE);
}

export function parseRemoteFrontendJobsFromPayload(
  source: SourceConfig,
  matcher: Matcher,
  payload: RemoteFrontendPagePayload,
) {
  return (payload.props?.pageProps?.jobs ?? [])
    .map((item) => {
      const externalUrl = cleanText(item.link ?? '') || source.url;
      const categories = cleanText(item.categories ?? '') || undefined;
      const location = cleanText(item.location ?? '') || undefined;
      const title = cleanText(item.title ?? '');
      const company = cleanText(item.company?.name ?? item.author ?? '') || undefined;
      const compensation =
        typeof item.salary === 'number'
          ? `$${Math.round(item.salary).toLocaleString('en-US')}`
          : cleanText(String(item.salary ?? '')) || undefined;
      const summary = combineTextParts([
        categories,
        location,
        item.board ? `board ${item.board}` : undefined,
      ]);

      return normalizeJobRecord(
        {
          title,
          company,
          location,
          compensation,
          source_id: source.id,
          source_name: source.name,
          source_kind: source.kind,
          source_trust_tier: source.trust_tier,
          url: externalUrl,
          canonical_url: externalUrl,
          external_job_id: cleanText(item.id ?? '') || undefined,
          canonical_source_key: cleanText(item.id ?? '') || canonicalHostKey(externalUrl),
          summary,
          posted_at: cleanText(item.createdAt ?? '').slice(0, 10) || undefined,
          remote_policy: location && /remote/i.test(location) ? 'remote' : undefined,
          raw_text: combineTextParts([title, company, location, categories, item.board]),
        },
        source,
      );
    })
    .filter((job) => job.title && looksRelevant(job.title, `${job.summary ?? ''} ${job.raw_text ?? ''}`, matcher))
    .slice(0, MAX_JOBS_PER_SOURCE);
}

export function parseWeWorkRemotelyJobsFromRss(
  source: SourceConfig,
  matcher: Matcher,
  xml: string,
) {
  return parseRssItems(xml)
    .map((item) => {
      const link = cleanText(item.link ?? '') || source.url;
      const titleText = cleanText(item.title ?? '');
      const titleMatch = titleText.match(/^(.*?):\s*(.+)$/);
      const company = cleanText(titleMatch?.[1] ?? '') || undefined;
      const title = cleanText(titleMatch?.[2] ?? titleText);
      const skills = item.extras.skills?.[0];
      const region = item.extras.region?.[0];
      const state = item.extras.state?.[0];
      const country = item.extras.country?.[0];
      const employmentType = parseEmploymentTypeFromText(item.extras.type?.[0] ?? '');
      const location = combineTextParts([region, state, country]) || undefined;
      const summary = combineTextParts([
        stripHtml(item.description ?? ''),
        skills,
        item.categories.join(' '),
        location,
      ]);
      const externalJobId = cleanText(link.split('/').filter(Boolean).pop() ?? '') || undefined;

      return normalizeJobRecord(
        {
          title,
          company,
          location,
          employment_type: employmentType,
          compensation: parseCompensationFromText(summary),
          source_id: source.id,
          source_name: source.name,
          source_kind: source.kind,
          source_trust_tier: source.trust_tier,
          url: link,
          canonical_url: link,
          external_job_id: externalJobId,
          canonical_source_key: externalJobId ? `wwr::${externalJobId}` : canonicalHostKey(link),
          posted_at: parsePubDate(item.pubDate),
          summary,
          raw_text: summary,
          remote_policy: location && /remote|anywhere/i.test(location) ? 'remote' : undefined,
        },
        source,
      );
    })
    .filter((job) => job.title && looksRelevant(job.title, `${job.summary ?? ''} ${job.raw_text ?? ''}`, matcher))
    .slice(0, MAX_JOBS_PER_SOURCE);
}

export function parseHimalayasJobsFromRss(
  source: SourceConfig,
  matcher: Matcher,
  xml: string,
) {
  return parseRssItems(xml)
    .map((item) => {
      const link = cleanText(item.link ?? '') || source.url;
      const content = stripHtml(item.extras['content:encoded']?.[0] ?? '');
      const description = stripHtml(item.description ?? '');
      const company = cleanText(item.extras['himalayasJobs:companyName']?.[0] ?? '') || undefined;
      const location = cleanText(item.extras['himalayasJobs:locationRestriction']?.[0] ?? '') || undefined;
      const title = cleanText(item.title ?? '');
      const summary = combineTextParts([
        description,
        item.categories.join(' '),
        content.slice(0, 2000),
        location,
      ]);
      const externalJobId = cleanText(link.split('/').filter(Boolean).pop() ?? '') || undefined;

      return normalizeJobRecord(
        {
          title,
          company,
          location,
          source_id: source.id,
          source_name: source.name,
          source_kind: source.kind,
          source_trust_tier: source.trust_tier,
          url: link,
          canonical_url: link,
          external_job_id: externalJobId,
          canonical_source_key: externalJobId ? `himalayas::${externalJobId}` : canonicalHostKey(link),
          posted_at: parsePubDate(item.pubDate),
          summary,
          raw_text: content || summary,
          remote_policy: 'remote',
        },
        source,
      );
    })
    .filter((job) => job.title && looksRelevant(job.title, `${job.summary ?? ''} ${job.raw_text ?? ''}`, matcher))
    .slice(0, MAX_JOBS_PER_SOURCE);
}

export function parseRemoteOkJobsFromPayload(
  source: SourceConfig,
  matcher: Matcher,
  payload: RemoteOkJobPayload[],
) {
  return payload
    .slice(1)
    .map((item) => {
      const url = cleanText(item.apply_url ?? item.url ?? '') || source.url;
      const description = stripHtml(item.description ?? '');
      const title = cleanText(item.position ?? '');
      const tags = (item.tags ?? []).map((tag) => cleanText(tag)).filter(Boolean);
      const compensation =
        item.salary_min || item.salary_max
          ? [item.salary_min, item.salary_max]
              .filter((value): value is number => typeof value === 'number' && value > 0)
              .map((value) => `$${Math.round(value).toLocaleString('en-US')}`)
              .join(' - ') || undefined
          : undefined;

      return normalizeJobRecord(
        {
          title,
          company: cleanText(item.company ?? '') || undefined,
          location: cleanText(item.location ?? '') || undefined,
          compensation,
          source_id: source.id,
          source_name: source.name,
          source_kind: source.kind,
          source_trust_tier: source.trust_tier,
          url,
          canonical_url: url,
          external_job_id: item.id ? String(item.id) : undefined,
          canonical_source_key: item.id ? `remoteok::${item.id}` : canonicalHostKey(url),
          posted_at: parsePubDate(item.date),
          summary: combineTextParts([description, tags.join(' ')]),
          raw_text: combineTextParts([title, description, tags.join(' ')]),
          remote_policy: cleanText(item.location ?? '') ? 'remote' : undefined,
          employment_type: tags.some((tag) => /full[- ]?time/i.test(tag)) ? 'full_time' : undefined,
        },
        source,
      );
    })
    .filter((job, index) => {
      const item = payload[index + 1];
      return job.title && looksRelevantRemoteOk(item, matcher);
    })
    .slice(0, MAX_JOBS_PER_SOURCE);
}

export function parseYcJobsFromPayload(
  source: SourceConfig,
  payload: YcLandingPayload,
) {
  return (payload.props?.jobPostings ?? [])
    .filter((item) => item.role === 'eng' && item.url)
    .map((item) => {
      const detailUrl = absoluteUrl(source.url, item.url);
      const summary = combineTextParts([
        item.roleSpecificType,
        item.prettyRole,
        item.companyOneLiner,
        (item.skills ?? []).join(' '),
      ]);
      const compensation = combineTextParts([item.salaryRange, item.equityRange]) || undefined;

      return normalizeJobRecord(
        {
          title: cleanText(item.title ?? ''),
          company: cleanText(item.companyName ?? '') || undefined,
          location: cleanText(item.location ?? '') || undefined,
          employment_type: cleanText(item.type ?? '')
            .toLowerCase()
            .replace(/\s+/g, '_') || undefined,
          compensation,
          source_id: source.id,
          source_name: source.name,
          source_kind: source.kind,
          source_trust_tier: source.trust_tier,
          url: detailUrl,
          canonical_url: detailUrl,
          external_job_id: item.id ? String(item.id) : undefined,
          canonical_source_key: item.id ? `yc::${item.id}` : canonicalHostKey(detailUrl),
          summary,
          raw_text: combineTextParts([
            item.title,
            item.companyName,
            item.location,
            item.roleSpecificType,
            item.companyOneLiner,
            ...(item.skills ?? []),
          ]),
        },
        source,
      );
    })
    .filter((job) => job.title);
}

async function collectTaleoJobs(source: SourceConfig, matcher: Matcher) {
  const parsedSourceUrl = new URL(source.url);
  const portal = parsedSourceUrl.searchParams.get('portal') ?? '8110120148';
  const lang = parsedSourceUrl.searchParams.get('lang') ?? 'en';
  const endpoint = `${parsedSourceUrl.origin}/careersection/rest/jobboard/searchjobs?lang=${encodeURIComponent(lang)}&portal=${encodeURIComponent(portal)}`;
  const jobs: RawJobRecord[] = [];

  for (let pageNo = 1; pageNo <= MAX_PAGES_PER_SOURCE && jobs.length < MAX_JOBS_PER_SOURCE; pageNo += 1) {
    const payload = await fetchJson<TaleoSearchPayload>(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        tz: 'America/New_York',
        tzname: 'America/New_York',
      },
      body: JSON.stringify({ multilineEnabled: true, pageNo }),
    });

    const pageJobs = parseTaleoJobsFromPayload(source, matcher, payload);
    if (pageJobs.length === 0) {
      break;
    }

    jobs.push(...pageJobs);
    const paging = payload.pagingData;
    if (!paging) {
      break;
    }

    const totalCount = Number(paging.totalCount ?? 0);
    const pageSize = Number(paging.pageSize ?? pageJobs.length);
    if (totalCount && pageNo * pageSize >= totalCount) {
      break;
    }
  }

  const deduped = trimJobs(dedupeJobs(jobs, { defaults: {}, sources: [source] }));
  const enriched = await mapLimit(deduped, DETAIL_CONCURRENCY, async (job) => ({
    ...job,
    ...(await enrichJobDescription(job.url, ['Job Description', 'Qualifications']).catch(() => ({
      summary: job.summary ?? job.raw_text,
    }))),
  }));

  return enriched.map((job) => ({
    ...job,
    raw_text: job.summary ?? job.raw_text,
  }));
}

async function collectRemoteFrontendJobs(source: SourceConfig, matcher: Matcher) {
  const html = await fetchText(source.url);
  const payload = parseRemoteFrontendPagePayload(html);
  if (!payload) {
    return [];
  }

  return parseRemoteFrontendJobsFromPayload(source, matcher, payload);
}

async function collectWeWorkRemotelyJobs(source: SourceConfig, matcher: Matcher) {
  const xml = await fetchText(wwrFeedUrl(source));
  return parseWeWorkRemotelyJobsFromRss(source, matcher, xml);
}

async function collectHimalayasJobs(source: SourceConfig, matcher: Matcher) {
  const xml = await fetchText(himalayasFeedUrl(source));
  return parseHimalayasJobsFromRss(source, matcher, xml);
}

async function collectRemoteOkJobs(source: SourceConfig, matcher: Matcher) {
  const payload = await fetchJson<RemoteOkJobPayload[]>(remoteOkApiUrl(source));
  return parseRemoteOkJobsFromPayload(source, matcher, payload);
}

async function fetchYcJobDetail(url: string) {
  const html = await fetchText(url);
  const payload = parseEmbeddedJsonAttribute<YcDetailPayload>(html, 'div[data-page]');
  const detail = payload?.props?.job;
  if (!detail) {
    return null;
  }

  return {
    compensation: combineTextParts([detail.salaryRange, detail.equityRange]) || undefined,
    summary: cleanText(stripHtml(detail.description ?? '')) || undefined,
    raw_text: combineTextParts([
      cleanText(stripHtml(detail.description ?? '')),
      ...(detail.skills ?? []),
      detail.minExperience,
      detail.visa,
    ]) || undefined,
  };
}

async function collectYcJobs(source: SourceConfig, matcher: Matcher) {
  const html = await fetchText(source.url);
  const payload = parseEmbeddedJsonAttribute<YcLandingPayload>(html, 'div[data-page]');
  if (!payload) {
    return [];
  }

  const jobs = parseYcJobsFromPayload(source, payload);
  const enriched = await mapLimit(jobs, DETAIL_CONCURRENCY, async (job) => ({
    ...job,
    ...(await fetchYcJobDetail(job.url).catch(() => ({
      summary: job.summary ?? job.raw_text,
      raw_text: job.raw_text,
    }))),
  }));

  return enriched
    .filter((job) => looksRelevant(job.title, `${job.summary ?? ''} ${job.raw_text ?? ''}`, matcher))
    .slice(0, MAX_JOBS_PER_SOURCE)
    .map((job) => ({
      ...job,
      raw_text: job.summary ?? job.raw_text,
    }));
}

export function parseBuiltInJobsFromHtml(source: SourceConfig, matcher: Matcher, html: string) {
  const $ = load(html);
  const anchors = $('a[data-id="job-card-title"]').toArray();
  return anchors
    .map((anchor) => {
      const titleLink = $(anchor);
      const card = titleLink
        .parents()
        .filter((_, element) =>
          String($(element).attr('class') ?? '').includes('job-bounded-responsive'),
        )
        .first();
      const title = cleanText(titleLink.text());
      const company = cleanText(card.find('a[data-id="company-title"]').first().text()) || undefined;
      const metaTexts = card
        .find('span.font-barlow.text-gray-04')
        .map((_, element) => cleanText($(element).text()))
        .get()
        .filter(Boolean);
      const compensation = metaTexts.find(isCompensationText);
      const locationParts = metaTexts.filter(
        (value) =>
          !isCompensationText(value) &&
          !/level$/i.test(value) &&
          !/days? ago/i.test(value),
      );
      const location =
        locationParts.length >= 2 && /remote/i.test(locationParts[0])
          ? `${locationParts[0]} (${locationParts[1]})`
          : locationParts.join(' ').trim() || undefined;
      const url = absoluteUrl(source.url, titleLink.attr('href'));

      return normalizeJobRecord(
        {
          title,
          company,
          location,
          compensation,
          source_id: source.id,
          source_name: source.name,
          source_kind: source.kind,
          source_trust_tier: source.trust_tier,
          url,
          canonical_url: url,
          external_job_id: parseBuiltInExternalId(url),
          canonical_source_key: canonicalHostKey(url),
          raw_text: cleanText(card.text()),
        },
        source,
      );
    })
    .filter((job) => job.title && looksRelevant(job.title, job.raw_text ?? '', matcher))
    .slice(0, MAX_JOBS_PER_SOURCE);
}

async function collectBuiltInJobs(source: SourceConfig, matcher: Matcher) {
  const jobs = await collectPaginatedHtmlJobs({
    initialUrl: source.url,
    parsePage: (html) => parseBuiltInJobsFromHtml(source, matcher, html),
  });

  const enriched = await mapLimit(jobs, DETAIL_CONCURRENCY, async (job) => ({
    ...job,
    ...(await enrichJobDescription(job.url, [
      'About the role',
      'About the job',
      'What you’ll do',
      'What you will do',
    ]).catch(() => ({ summary: job.raw_text }))),
  }));

  return enriched.map((job) => ({
    ...job,
    raw_text: job.summary ?? job.raw_text,
  })).slice(0, MAX_JOBS_PER_SOURCE);
}

function parseDiceLocation(texts: string[]) {
  const combined = texts.find((value) => value.includes('•'));
  if (combined) {
    return cleanText(combined.split('•')[0]);
  }

  return (
    texts.find(
      (value) =>
        !/easy apply|full[- ]?time|depends on experience|days? ago/i.test(value) &&
        /(remote|hybrid|onsite|on-site|[A-Z][a-z]+,\s?[A-Z]{2}|united states)/i.test(value),
    ) ?? undefined
  );
}

export function parseDiceJobsFromHtml(source: SourceConfig, matcher: Matcher, html: string) {
  const $ = load(html);
  const cards = $('a[data-testid="job-search-job-card-link"]')
    .toArray()
    .map((anchor) => $(anchor).parent());

  return cards
    .map((card) => {
      const title = cleanText(
        card.find('a[data-testid="job-search-job-detail-link"]').first().text(),
      );
      const company =
        cleanText(card.find('a[href*="/company-profile/"] p').first().text()) || undefined;
      const spanTexts = card
        .find('span')
        .map((_, element) => cleanText($(element).text()))
        .get()
        .filter(Boolean);
      const description =
        card
          .find('div, p')
          .map((_, element) => cleanText($(element).text()))
          .get()
          .find((value) => value.length > 120 && value !== title) ?? '';
      const employmentType = spanTexts.find(isEmploymentTypeText);
      const compensation = spanTexts.find(isCompensationText);
      const location = parseDiceLocation(spanTexts);

      const url = absoluteUrl(
        source.url,
        card.find('a[data-testid="job-search-job-detail-link"]').attr('href') ??
          card.find('a[data-testid="job-search-job-card-link"]').attr('href'),
      );

      return normalizeJobRecord(
        {
          title,
          company,
          location,
          employment_type: employmentType?.toLowerCase().replace(/\s+/g, '_'),
          compensation,
          source_id: source.id,
          source_name: source.name,
          source_kind: source.kind,
          source_trust_tier: source.trust_tier,
          url,
          canonical_url: url,
          external_job_id: parseDiceExternalId(url),
          canonical_source_key: canonicalHostKey(url),
          summary: description,
          raw_text: cleanText(card.text()),
        },
        source,
      );
    })
    .filter(
      (job) =>
        job.title &&
        job.company !== 'Dice Test' &&
        looksRelevant(job.title, `${job.summary ?? ''} ${job.raw_text ?? ''}`, matcher),
    )
    .slice(0, MAX_JOBS_PER_SOURCE);
}

async function collectDiceJobs(source: SourceConfig, matcher: Matcher) {
  const jobs = await collectPaginatedHtmlJobs({
    initialUrl: source.url,
    parsePage: (html) => parseDiceJobsFromHtml(source, matcher, html),
  });

  const enriched = await mapLimit(jobs, DETAIL_CONCURRENCY, async (job) => ({
    ...job,
    ...(await enrichJobDescription(job.url, [
      'Responsibilities:',
      'Responsibilities',
      'Job Description',
      'Qualifications:',
    ]).catch(() => ({ summary: job.summary ?? job.raw_text }))),
  }));

  return enriched.map((job) => ({
    ...job,
    raw_text: job.summary ?? job.raw_text,
  })).slice(0, MAX_JOBS_PER_SOURCE);
}

function cleanLinkedInJobUrl(url: string) {
  const parsed = new URL(url);
  for (const key of ['position', 'pageNum', 'refId', 'trackingId', 'trk']) {
    parsed.searchParams.delete(key);
  }
  return parsed.toString();
}

export function parseLinkedInJobsFromHtml(source: SourceConfig, html: string) {
  const $ = load(html);
  const cards = $('li')
    .toArray()
    .map((item) => $(item))
    .filter((item) => item.find('a.base-card__full-link').length > 0);

  return cards
    .map((card) => {
      const href = card.find('a.base-card__full-link').attr('href');
      const title = cleanText(card.find('h3.base-search-card__title').text());
      const company =
        cleanText(card.find('h4.base-search-card__subtitle').first().text()) || undefined;
      const location =
        cleanText(card.find('.job-search-card__location').first().text()) || undefined;
      const postedAt = card.find('time').attr('datetime') || undefined;

      const url = href ? cleanLinkedInJobUrl(href) : source.url;

      return normalizeJobRecord(
        {
          title,
          company,
          location,
          posted_at: postedAt,
          source_id: source.id,
          source_name: source.name,
          source_kind: source.kind,
          source_trust_tier: source.trust_tier,
          url,
          canonical_url: url,
          external_job_id: parseLinkedInExternalId(url),
          canonical_source_key: canonicalHostKey(url),
          raw_text: cleanText(card.text()),
        },
        source,
      );
    })
    .filter((job) => job.title)
    .slice(0, MAX_JOBS_PER_SOURCE);
}

async function collectLinkedInJobs(source: SourceConfig) {
  const html = await fetchText(source.url);
  const jobs = parseLinkedInJobsFromHtml(source, html);

  const enriched = await mapLimit(jobs, DETAIL_CONCURRENCY, async (job) => ({
    ...job,
    ...(await (async () => {
      const html = await fetchText(job.url);
      const $ = load(html);
      const detail = cleanText(
        $('.show-more-less-html__markup, .description__text, .show-more-less-html')
          .first()
          .text(),
      );

      if (detail) {
        return { summary: detail };
      }

      return enrichJobDescription(job.url, ['Job Description', 'Responsibilities:']);
    })().catch(() => ({ summary: job.raw_text }))),
  }));

  return enriched.map((job) => ({
    ...job,
    raw_text: job.summary ?? job.raw_text,
  }));
}

function parseFourDayWeekState(state: {
  list?: {
    jobs_list?: {
      itemIds?: Array<string | number>;
      items?: Record<string, Record<string, unknown>>;
    };
  };
}) {
  const itemIds = state.list?.jobs_list?.itemIds ?? [];
  const items = state.list?.jobs_list?.items ?? {};
  return { itemIds, items };
}

export function parseFourDayWeekJobsFromState(source: SourceConfig, matcher: Matcher, state: {
  list?: {
    jobs_list?: {
      itemIds?: Array<string | number>;
      items?: Record<string, Record<string, unknown>>;
    };
  };
}) {
  const { itemIds, items } = parseFourDayWeekState(state);

  return itemIds
    .map((id) => items[String(id)] ?? items[Number(id)])
    .filter(Boolean)
    .map((item) => {
      const url = absoluteUrl(source.url, String(item.url ?? item.apply_url ?? source.url));
      return normalizeJobRecord(
        {
          title: cleanText(String(item.title ?? '')),
          company: cleanText(String(item.company_name ?? '')) || undefined,
          location:
            cleanText(String(item.location_original ?? '')) ||
            (item.is_remote ? 'Remote' : undefined),
          employment_type: cleanText(String(item.type ?? ''))
            .toLowerCase()
            .replace(/\s+/g, '_') || undefined,
          compensation: format4DayWeekCompensation(item),
          source_id: source.id,
          source_name: source.name,
          source_kind: source.kind,
          source_trust_tier: source.trust_tier,
          url,
          canonical_url: url,
          external_job_id: String(item.id ?? ''),
          canonical_source_key: String(item.id ?? canonicalHostKey(url)),
          summary: stripHtml(String(item.description ?? '')),
          posted_at:
            typeof item.posted === 'number'
              ? new Date(Number(item.posted) * 1000).toISOString().slice(0, 10)
              : undefined,
          remote_policy: item.is_remote ? 'remote' : undefined,
          raw_text: stripHtml(String(item.description ?? '')),
        },
        source,
      );
    })
    .filter(
      (job) =>
        job.title &&
        !/expired/i.test(job.title) &&
        looksRelevant(job.title, `${job.summary ?? ''} ${job.raw_text ?? ''}`, matcher),
    )
    .slice(0, MAX_JOBS_PER_SOURCE);
}

async function collectFourDayWeekJobs(source: SourceConfig, matcher: Matcher) {
  const html = await fetchText(source.url);
  const stateMatch = html.match(/window\.__PRELOADED_STATE__ = ([\s\S]*?)<\/script>/);
  if (!stateMatch) {
    return [];
  }

  const state = JSON.parse(stateMatch[1]) as {
    list?: {
      jobs_list?: {
        itemIds?: Array<string | number>;
        items?: Record<string, Record<string, unknown>>;
      };
    };
  };
  return parseFourDayWeekJobsFromState(source, matcher, state);
}

export function parseRemotiveJobsFromPayload(
  source: SourceConfig,
  matcher: Matcher,
  payload: { jobs?: Array<Record<string, unknown>> },
) {
  return (payload.jobs ?? [])
    .map((item) => {
      const url = cleanText(String(item.url ?? source.url));
      return normalizeJobRecord(
        {
          title: cleanText(String(item.title ?? '')),
          company: cleanText(String(item.company_name ?? '')) || undefined,
          location: cleanText(String(item.candidate_required_location ?? '')) || undefined,
          employment_type: cleanText(String(item.job_type ?? ''))
            .toLowerCase()
            .replace(/\s+/g, '_') || undefined,
          compensation: cleanText(String(item.salary ?? '')) || undefined,
          source_id: source.id,
          source_name: source.name,
          source_kind: source.kind,
          source_trust_tier: source.trust_tier,
          url,
          canonical_url: url,
          external_job_id: cleanText(String(item.id ?? '')) || undefined,
          canonical_source_key: cleanText(String(item.id ?? canonicalHostKey(url))) || undefined,
          summary: stripHtml(String(item.description ?? '')),
          posted_at: cleanText(String(item.publication_date ?? '')).slice(0, 10) || undefined,
          remote_policy: 'remote',
          raw_text: stripHtml(String(item.description ?? '')),
        },
        source,
      );
    })
    .filter((job) => looksRelevant(job.title, `${job.summary ?? ''} ${job.raw_text ?? ''}`, matcher))
    .slice(0, MAX_JOBS_PER_SOURCE);
}

async function collectRemotiveJobs(source: SourceConfig, matcher: Matcher) {
  const payload = await fetchJson<{
    jobs?: Array<Record<string, unknown>>;
  }>('https://remotive.com/api/remote-jobs');

  return parseRemotiveJobsFromPayload(source, matcher, payload);
}

function preferredQueries(profiles: SearchProfile[], fallback: string[]) {
  const derived = profiles
    .flatMap((profile) => [...profile.target_titles, ...(profile.adjacent_titles ?? []), ...(profile.search_terms ?? [])])
    .map((value) => cleanText(value))
    .filter((value) => /(front|ui|design|web|software|it specialist)/i.test(value));

  return [...new Set([...fallback, ...derived])].slice(0, 5);
}

async function collectUsaJobsJobs(source: SourceConfig, context: CollectorContext, matcher: Matcher) {
  const apiKey = process.env.USAJOBS_API_KEY;
  const userAgent = process.env.USAJOBS_USER_AGENT ?? process.env.JOB_WATCH_CONTACT_EMAIL;
  if (!apiKey || !userAgent) {
    throw new Error('USAJOBS_API_KEY and USAJOBS_USER_AGENT or JOB_WATCH_CONTACT_EMAIL are required for the official USAJOBS connector.');
  }

  const queries =
    source.id === 'usajobs_tech_portal'
      ? preferredQueries(context.profiles, ['IT Specialist', 'Web Developer', 'Software Developer'])
      : preferredQueries(context.profiles, ['Frontend Engineer', 'Web Developer', 'Software Developer', 'IT Specialist']);

  const jobs: RawJobRecord[] = [];

  for (const query of queries) {
    for (let page = 1; page <= MAX_PAGES_PER_SOURCE && jobs.length < MAX_JOBS_PER_SOURCE; page += 1) {
      const params = new URLSearchParams({
        Keyword: query,
        ResultsPerPage: '25',
        Page: String(page),
        SortField: 'openingdate',
        SortDirection: 'Desc',
      });

      const payload = await fetchJson<UsaJobsResponse>(
        `https://data.usajobs.gov/api/search?${params.toString()}`,
        {
          headers: {
            Host: 'data.usajobs.gov',
            'User-Agent': userAgent,
            'Authorization-Key': apiKey,
          },
        },
      );

      const pageJobs = parseUsaJobsPayload(source, matcher, payload);
      if (pageJobs.length === 0) {
        break;
      }

      jobs.push(...pageJobs);
      if (pageJobs.length < 25) {
        break;
      }
    }
  }

  return trimJobs(dedupeJobs(jobs, context.sourceCatalog));
}

async function collectAdzunaJobs(source: SourceConfig, context: CollectorContext, matcher: Matcher) {
  const appId = process.env.ADZUNA_APP_ID;
  const appKey = process.env.ADZUNA_APP_KEY;
  if (!appId || !appKey) {
    throw new Error('ADZUNA_APP_ID and ADZUNA_APP_KEY are required for the official Adzuna connector.');
  }

  const queries = preferredQueries(context.profiles, ['frontend engineer', 'senior frontend engineer', 'ui engineer']);
  const jobs: RawJobRecord[] = [];

  for (const query of queries) {
    for (let page = 1; page <= MAX_PAGES_PER_SOURCE && jobs.length < MAX_JOBS_PER_SOURCE; page += 1) {
      const params = new URLSearchParams({
        app_id: appId,
        app_key: appKey,
        results_per_page: '25',
        what: query,
        where: 'remote',
        content_type: 'application/json',
      });
      const payload = await fetchJson<AdzunaPayload>(
        `https://api.adzuna.com/v1/api/jobs/us/search/${page}?${params.toString()}`,
      );
      const pageJobs = parseAdzunaPayload(source, matcher, payload);
      if (pageJobs.length === 0) {
        break;
      }

      jobs.push(...pageJobs);
      if (pageJobs.length < 25) {
        break;
      }
    }
  }

  return trimJobs(dedupeJobs(jobs, context.sourceCatalog));
}

export function supportsDeterministicCollection(source: SourceConfig) {
  if (source.fetch_mode !== 'http') {
    return false;
  }

  if (source.connector === 'usajobs' || source.connector === 'adzuna' || source.connector === 'greenhouse') {
    return true;
  }

  return [
    'builtin_frontend_remote',
    'dice_frontend_remote',
    'fourdayweek_frontend_remote',
    'remotive_remote_jobs',
    'weworkremotely_frontend_us',
    'remoteok_frontpage',
    'ohio_state_it_taleo',
    'himalayas_worldwide_web',
    'remote_frontend_jobs',
    'ycombinator_jobs',
  ].includes(source.id);
}

async function collectForSource(source: SourceConfig, context: LoadedCollectorContext) {
  const matcher = buildRoleMatcher(context.profiles, context.titleTaxonomy);

  if (SHELL_NETWORK_DISABLED) {
    return {
      jobs: [],
      warnings: [
        'Shell network access is disabled in this Codex runtime. The deterministic scheduled-safe workflow requires shell network access.',
      ],
    };
  }

  try {
    if (source.connector === 'usajobs') {
      return { jobs: await collectUsaJobsJobs(source, context, matcher), warnings: [] };
    }

    if (source.connector === 'adzuna') {
      return { jobs: await collectAdzunaJobs(source, context, matcher), warnings: [] };
    }

    if (source.connector === 'greenhouse' || /greenhouse\.io$/i.test(new URL(source.url).hostname)) {
      return { jobs: await collectGreenhouseJobs(source, matcher), warnings: [] };
    }

    if (source.id === 'builtin_frontend_remote') {
      return { jobs: await collectBuiltInJobs(source, matcher), warnings: [] };
    }

    if (source.id === 'dice_frontend_remote') {
      return { jobs: await collectDiceJobs(source, matcher), warnings: [] };
    }

    if (source.id.startsWith('linkedin_')) {
      return { jobs: await collectLinkedInJobs(source), warnings: [] };
    }

    if (source.id === 'fourdayweek_frontend_remote') {
      return { jobs: await collectFourDayWeekJobs(source, matcher), warnings: [] };
    }

    if (source.id === 'remotive_remote_jobs') {
      return { jobs: await collectRemotiveJobs(source, matcher), warnings: [] };
    }

    if (source.id === 'weworkremotely_frontend_us') {
      return { jobs: await collectWeWorkRemotelyJobs(source, matcher), warnings: [] };
    }

    if (source.id === 'remoteok_frontpage') {
      return { jobs: await collectRemoteOkJobs(source, matcher), warnings: [] };
    }

    if (source.id === 'ohio_state_it_taleo') {
      return { jobs: await collectTaleoJobs(source, matcher), warnings: [] };
    }

    if (source.id === 'himalayas_worldwide_web') {
      return { jobs: await collectHimalayasJobs(source, matcher), warnings: [] };
    }

    if (source.id === 'remote_frontend_jobs') {
      return { jobs: await collectRemoteFrontendJobs(source, matcher), warnings: [] };
    }

    if (source.id === 'ycombinator_jobs') {
      return { jobs: await collectYcJobs(source, matcher), warnings: [] };
    }
  } catch (error) {
    return {
      jobs: [],
      warnings: [error instanceof Error ? error.message : String(error)],
    };
  }

  return {
    jobs: [],
    warnings: ['No collector implemented for this source yet.'],
  };
}

export async function collectJobsForSources(
  sources: SourceConfig[],
  context: CollectorContext,
) {
  const taxonomies = await loadTaxonomies();
  const sourceResults: Record<string, SourceCollectionResult> = {};
  const jobs: RawJobRecord[] = [];

  const collectorContext = {
    ...context,
    ...taxonomies,
  };

  for (const source of sources) {
    const result = await collectForSource(source, collectorContext);
    sourceResults[source.id] = result;
    jobs.push(...result.jobs);
  }

  return {
    jobs: dedupeJobs(jobs, context.sourceCatalog),
    sourceResults,
  };
}
