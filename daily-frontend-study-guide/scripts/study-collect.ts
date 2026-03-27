import { createHash } from 'node:crypto';

import { load } from 'cheerio';
import Parser from 'rss-parser';

import { resolveDateStamp } from './lib/date.js';
import { readYamlFile, writeJsonFile } from './lib/io.js';
import {
  CONFIG_PATHS,
  STATE_PATHS,
  sourceNotesPathForStamp,
} from './lib/paths.js';
import {
  CurriculumBacklog,
  FetchManifest,
  SourceCatalog,
  SourceConfig,
  SourceHealthRecord,
  SourceNote,
  SourceNotesFile,
} from './lib/types.js';

const SHELL_NETWORK_DISABLED = process.env.CODEX_SANDBOX_NETWORK_DISABLED === '1';

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'at',
  'by',
  'for',
  'from',
  'how',
  'in',
  'into',
  'is',
  'it',
  'new',
  'of',
  'on',
  'or',
  'the',
  'this',
  'to',
  'with',
  'you',
  'your',
]);

function cleanText(value?: string | null) {
  if (!value) {
    return '';
  }

  const $ = load(`<div>${value}</div>`);
  return $.text().replace(/\s+/g, ' ').trim();
}

function truncate(value: string, limit = 280) {
  if (value.length <= limit) {
    return value;
  }

  return value.slice(0, limit - 1).trimEnd() + '…';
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

function signalId(sourceId: string, title: string, url: string) {
  return `${sourceId}-${createHash('sha1').update(`${title}::${url}`).digest('hex').slice(0, 12)}`;
}

function requestTimeoutMs(sourceCatalog: SourceCatalog) {
  return sourceCatalog.defaults?.request_timeout_ms ?? 20000;
}

function userAgent(sourceCatalog: SourceCatalog) {
  return sourceCatalog.defaults?.user_agent ?? 'Mozilla/5.0 (compatible; daily-frontend-study-guide/1.0)';
}

function itemLimit(sourceCatalog: SourceCatalog, source: SourceConfig) {
  if (source.items_limit) {
    return source.items_limit;
  }

  if (source.parser === 'github_releases') {
    return sourceCatalog.defaults?.github_release_limit ?? 5;
  }

  if (source.parser === 'react_blog_html') {
    return sourceCatalog.defaults?.html_item_limit ?? 5;
  }

  return sourceCatalog.defaults?.rss_item_limit ?? 8;
}

function tokenize(value: string) {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

function normalizedTitle(value: string) {
  return tokenize(value).join('-');
}

function jaccardSimilarity(left: string[], right: string[]) {
  const leftSet = new Set(left);
  const rightSet = new Set(right);
  const intersection = [...leftSet].filter((token) => rightSet.has(token)).length;
  const union = new Set([...leftSet, ...rightSet]).size;
  return union === 0 ? 0 : intersection / union;
}

function foundationalKeywordSet(backlog: CurriculumBacklog) {
  return new Set(
    backlog.categories.flatMap((category) => [
      ...tokenize(category.summary),
      ...category.concepts.flatMap((concept) => tokenize(concept)),
    ]),
  );
}

function scoreSignal(note: SourceNote, source: SourceConfig, foundationalKeywords: Set<string>) {
  const text = `${note.title} ${note.summary ?? ''}`.toLowerCase();
  let score = 0;
  const reasons: string[] = [];

  if (note.official) {
    score += 32;
    reasons.push('official source');
  } else if (source.kind === 'newsletter') {
    score += 8;
    reasons.push('newsletter signal');
  }

  if (note.trust_tier === 'high') {
    score += 12;
    reasons.push('high-trust source');
  } else if (note.trust_tier === 'medium') {
    score += 6;
  }

  if (source.kind === 'release_api') {
    score += 22;
    reasons.push('release or changelog signal');
  } else if (source.kind === 'docs_blog') {
    score += 16;
    reasons.push('docs or platform post');
  }

  if (
    /(release|released|version|beta|stable|canary|deprecat|api|baseline|browser|platform|view transitions|compiler|hook|server component|web api|css|fetch|abort|performance)/i.test(
      text,
    )
  ) {
    score += 14;
    reasons.push('concrete API or platform change');
  }

  const foundationHits = [...foundationalKeywords].filter((keyword) => text.includes(keyword));
  if (foundationHits.length > 0) {
    score += Math.min(18, foundationHits.length * 4);
    reasons.push('matches foundational backlog topics');
  }

  if (note.summary && note.summary.length >= 90) {
    score += 4;
    reasons.push('has enough detail to teach from');
  }

  if (/(opinion|thoughts|podcast|sponsor|roundup|issue\s+\d+|newsletter issue)/i.test(text)) {
    score -= 8;
    reasons.push('looks more like commentary than instruction');
  }

  return {
    score: Math.max(0, Math.min(100, score)),
    reasons,
  };
}

function enrichSignals(
  rawSignals: SourceNote[],
  sourceCatalog: SourceCatalog,
  backlog: CurriculumBacklog,
) {
  const sourceById = new Map(sourceCatalog.sources.map((source) => [source.id, source]));
  const foundationalKeywords = foundationalKeywordSet(backlog);

  return rawSignals.map((note) => {
    const source = sourceById.get(note.source_id);
    if (!source) {
      return note;
    }

    const scored = scoreSignal(note, source, foundationalKeywords);
    return {
      ...note,
      normalized_title: normalizedTitle(note.title),
      signal_score: scored.score,
      score_reasons: scored.reasons,
      merged_source_ids: [note.source_id],
      merged_urls: [note.url],
      merged_titles: [note.title],
      duplicate_count: 1,
    } satisfies SourceNote;
  });
}

function shouldMergeSignals(left: SourceNote, right: SourceNote) {
  if (left.url === right.url) {
    return true;
  }

  const leftTokens = tokenize(left.title);
  const rightTokens = tokenize(right.title);
  const titleSimilarity = jaccardSimilarity(leftTokens, rightTokens);
  if (titleSimilarity >= 0.75) {
    return true;
  }

  const leftSummaryTokens = tokenize(left.summary ?? '');
  const rightSummaryTokens = tokenize(right.summary ?? '');
  const summarySimilarity = jaccardSimilarity(leftSummaryTokens, rightSummaryTokens);
  return titleSimilarity >= 0.5 && summarySimilarity >= 0.65;
}

function mergeSignals(primary: SourceNote, duplicate: SourceNote) {
  const mergedSourceIds = [...new Set([...(primary.merged_source_ids ?? [primary.source_id]), ...(duplicate.merged_source_ids ?? [duplicate.source_id])])];
  const mergedUrls = [...new Set([...(primary.merged_urls ?? [primary.url]), ...(duplicate.merged_urls ?? [duplicate.url])])];
  const mergedTitles = [...new Set([...(primary.merged_titles ?? [primary.title]), ...(duplicate.merged_titles ?? [duplicate.title])])];

  return {
    ...primary,
    summary:
      (primary.summary?.length ?? 0) >= (duplicate.summary?.length ?? 0)
        ? primary.summary
        : duplicate.summary,
    signal_score: Math.max(primary.signal_score ?? 0, duplicate.signal_score ?? 0),
    score_reasons: [...new Set([...(primary.score_reasons ?? []), ...(duplicate.score_reasons ?? []), 'collapsed duplicate coverage'])],
    merged_source_ids: mergedSourceIds,
    merged_urls: mergedUrls,
    merged_titles: mergedTitles,
    duplicate_count: mergedSourceIds.length,
  } satisfies SourceNote;
}

function collapseDuplicateSignals(signals: SourceNote[]) {
  const ordered = [...signals].sort((left, right) => {
    const scoreDelta = (right.signal_score ?? 0) - (left.signal_score ?? 0);
    if (scoreDelta !== 0) {
      return scoreDelta;
    }

    const rightTime = right.published_at ? new Date(right.published_at).getTime() : 0;
    const leftTime = left.published_at ? new Date(left.published_at).getTime() : 0;
    return rightTime - leftTime;
  });

  const groups: SourceNote[] = [];

  for (const signal of ordered) {
    const existingIndex = groups.findIndex((candidate) => shouldMergeSignals(candidate, signal));
    if (existingIndex === -1) {
      groups.push(signal);
      continue;
    }

    groups[existingIndex] = mergeSignals(groups[existingIndex], signal);
  }

  return groups.sort((left, right) => {
    const scoreDelta = (right.signal_score ?? 0) - (left.signal_score ?? 0);
    if (scoreDelta !== 0) {
      return scoreDelta;
    }

    const rightTime = right.published_at ? new Date(right.published_at).getTime() : 0;
    const leftTime = left.published_at ? new Date(left.published_at).getTime() : 0;
    return rightTime - leftTime;
  });
}

async function fetchText(
  url: string,
  sourceCatalog: SourceCatalog,
  headers: Record<string, string> = {},
) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(requestTimeoutMs(sourceCatalog)),
    headers: {
      'user-agent': userAgent(sourceCatalog),
      ...headers,
    },
  });

  const text = await response.text();
  return {
    response,
    text,
  };
}

async function fetchJson<T>(
  url: string,
  sourceCatalog: SourceCatalog,
  headers: Record<string, string> = {},
) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(requestTimeoutMs(sourceCatalog)),
    headers: {
      'user-agent': userAgent(sourceCatalog),
      accept: 'application/json',
      ...headers,
    },
  });

  if (!response.ok) {
    throw new Error(`Request failed (${response.status})`);
  }

  return {
    response,
    json: (await response.json()) as T,
  };
}

async function collectRssSource(sourceCatalog: SourceCatalog, source: SourceConfig) {
  const parser = new Parser();
  const { response, text } = await fetchText(source.url, sourceCatalog, {
    accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
  });
  if (!response.ok) {
    throw new Error(`Request failed (${response.status})`);
  }

  const feed = await parser.parseString(text);
  const notes: SourceNote[] = (feed.items ?? []).slice(0, itemLimit(sourceCatalog, source)).map((item) => {
    const url = absoluteUrl(source.url, item.link ?? item.guid ?? source.url);
    const summary = truncate(
      cleanText(
        item.contentSnippet ??
          item.content ??
          item.summary ??
          item['content:encodedSnippet'] ??
          item['content:encoded'] ??
          '',
      ),
    );

    return {
      id: signalId(source.id, item.title ?? url, url),
      source_id: source.id,
      source_name: source.name,
      source_kind: source.kind,
      title: cleanText(item.title ?? url),
      summary: summary || undefined,
      url,
      published_at: item.isoDate ?? item.pubDate ?? undefined,
      author: cleanText(item.creator ?? item.author ?? ''),
      official: source.official,
      trust_tier: source.trust_tier,
      tags: Array.isArray(item.categories) ? item.categories.filter(Boolean) : undefined,
    };
  });

  return {
    notes,
    health: {
      last_checked_at: new Date().toISOString(),
      ok: true,
      status: response.status,
      title: feed.title ?? source.name,
      source_url: source.url,
      final_url: response.url,
      mode: 'http',
      note: notes.length === 0 ? 'Fetched successfully but yielded 0 items.' : undefined,
    } satisfies SourceHealthRecord,
  };
}

interface GitHubRelease {
  id: number;
  name?: string;
  tag_name: string;
  html_url: string;
  body?: string;
  published_at?: string;
  draft: boolean;
  prerelease: boolean;
}

async function collectGitHubReleases(sourceCatalog: SourceCatalog, source: SourceConfig) {
  const headers: Record<string, string> = {
    accept: 'application/vnd.github+json',
  };

  if (process.env.GITHUB_TOKEN) {
    headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const { response, json } = await fetchJson<GitHubRelease[]>(source.url, sourceCatalog, headers);
  const notes: SourceNote[] = json
    .filter((release) => !release.draft)
    .slice(0, itemLimit(sourceCatalog, source))
    .map((release) => {
      const title = cleanText(release.name || release.tag_name);
      const summary = truncate(cleanText(release.body || ''));
      return {
        id: signalId(source.id, title, release.html_url),
        source_id: source.id,
        source_name: source.name,
        source_kind: source.kind,
        title,
        summary: summary || undefined,
        url: release.html_url,
        published_at: release.published_at,
        official: source.official,
        trust_tier: source.trust_tier,
        tags: [release.tag_name, release.prerelease ? 'prerelease' : 'release'],
      };
    });

  return {
    notes,
    health: {
      last_checked_at: new Date().toISOString(),
      ok: true,
      status: response.status,
      title: source.name,
      source_url: source.url,
      final_url: response.url,
      mode: 'http',
      note: notes.length === 0 ? 'GitHub API responded but yielded 0 releases.' : undefined,
    } satisfies SourceHealthRecord,
  };
}

async function collectReactBlog(sourceCatalog: SourceCatalog, source: SourceConfig) {
  const { response, text } = await fetchText(source.url, sourceCatalog);
  if (!response.ok) {
    throw new Error(`Request failed (${response.status})`);
  }

  const $ = load(text);
  const notes: SourceNote[] = [];

  for (const article of $('main article').toArray()) {
    if (notes.length >= itemLimit(sourceCatalog, source)) {
      break;
    }

    const card = $(article);
    const linkNode = card.find('a[href*="/blog/"]').first();
    const href = linkNode.attr('href');
    if (!href) {
      continue;
    }

    const url = absoluteUrl(source.url, href);
    const title =
      cleanText(card.find('h1, h2, h3').first().text()) || cleanText(linkNode.text()) || url;
    const summary = truncate(
      cleanText(
        card
          .find('p')
          .toArray()
          .map((node) => $(node).text())
          .slice(0, 2)
          .join(' '),
      ),
    );

    notes.push({
      id: signalId(source.id, title, url),
      source_id: source.id,
      source_name: source.name,
      source_kind: source.kind,
      title,
      summary: summary || undefined,
      url,
      published_at: card.find('time').first().attr('datetime') ?? undefined,
      official: source.official,
      trust_tier: source.trust_tier,
    });
  }

  if (notes.length === 0) {
    for (const linkNode of $('a[href*="/blog/"]').toArray()) {
      if (notes.length >= itemLimit(sourceCatalog, source)) {
        break;
      }

      const node = $(linkNode);
      const href = node.attr('href');
      if (!href) {
        continue;
      }

      const url = absoluteUrl(source.url, href);
      const title = cleanText(node.text()) || url;
      if (notes.some((note) => note.url === url)) {
        continue;
      }

      notes.push({
        id: signalId(source.id, title, url),
        source_id: source.id,
        source_name: source.name,
        source_kind: source.kind,
        title,
        url,
        official: source.official,
        trust_tier: source.trust_tier,
      });
    }
  }

  return {
    notes,
    health: {
      last_checked_at: new Date().toISOString(),
      ok: true,
      status: response.status,
      title: $('title').first().text().trim() || source.name,
      source_url: source.url,
      final_url: response.url,
      mode: 'http',
      note: notes.length === 0 ? 'Fetched successfully but yielded 0 blog posts.' : undefined,
    } satisfies SourceHealthRecord,
  };
}

async function collectSource(sourceCatalog: SourceCatalog, source: SourceConfig) {
  if (source.parser === 'github_releases') {
    return collectGitHubReleases(sourceCatalog, source);
  }

  if (source.parser === 'react_blog_html') {
    return collectReactBlog(sourceCatalog, source);
  }

  return collectRssSource(sourceCatalog, source);
}

async function main() {
  const sourceCatalog = await readYamlFile<SourceCatalog>(CONFIG_PATHS.sources);
  const backlog = await readYamlFile<CurriculumBacklog>(CONFIG_PATHS.curriculum);
  const preferences = await readYamlFile<{ preferences: { timezone: string } }>(
    CONFIG_PATHS.preferences,
  );
  const stamp = resolveDateStamp(preferences.preferences.timezone);
  const selectedSources = sourceCatalog.sources.filter((source) => source.enabled);

  const manifest: FetchManifest = {
    generated_at: new Date().toISOString(),
    sources: selectedSources.map((source) => ({
      id: source.id,
      name: source.name,
      parser: source.parser,
      fetch_mode: source.fetch_mode,
      url: source.url,
      trust_tier: source.trust_tier,
      enabled: source.enabled,
    })),
  };

  const sourceHealth: Record<string, SourceHealthRecord> = {};
  const notesBySource = new Map<
    string,
    {
      source: SourceConfig;
      notes: SourceNote[];
    }
  >();

  for (const source of selectedSources) {
    if (SHELL_NETWORK_DISABLED) {
      sourceHealth[source.id] = {
        last_checked_at: new Date().toISOString(),
        ok: false,
        source_url: source.url,
        final_url: source.url,
        mode: 'http',
        note: 'Shell network access is disabled in this Codex runtime. Use browser or web tools and study-import for collection.',
      };
      notesBySource.set(source.id, {
        source,
        notes: [],
      });
      continue;
    }

    try {
      const collected = await collectSource(sourceCatalog, source);
      sourceHealth[source.id] = collected.health;
      notesBySource.set(source.id, {
        source,
        notes: collected.notes,
      });
    } catch (error) {
      sourceHealth[source.id] = {
        last_checked_at: new Date().toISOString(),
        ok: false,
        source_url: source.url,
        final_url: source.url,
        mode: 'http',
        error: error instanceof Error ? error.message : String(error),
      };
      notesBySource.set(source.id, {
        source,
        notes: [],
      });
    }
  }

  const rawSignals = enrichSignals(
    [...notesBySource.values()].flatMap((entry) => entry.notes),
    sourceCatalog,
    backlog,
  );
  const curatedSignals = collapseDuplicateSignals(rawSignals);

  const sourceNotes: SourceNotesFile = {
    generated_at: new Date().toISOString(),
    signal_count: curatedSignals.length,
    sources: [...notesBySource.values()].map((entry) => ({
      id: entry.source.id,
      name: entry.source.name,
      url: entry.source.url,
      parser: entry.source.parser,
      item_count: entry.notes.length,
    })),
    raw_signals: rawSignals,
    signals: curatedSignals,
  };

  const datedNotesPath = sourceNotesPathForStamp(stamp);
  await writeJsonFile(STATE_PATHS.fetchManifest, manifest);
  await writeJsonFile(STATE_PATHS.sourceHealth, sourceHealth);
  await writeJsonFile(datedNotesPath, sourceNotes);
  await writeJsonFile(STATE_PATHS.latestSourceNotes, sourceNotes);

  console.log(`Wrote fetch manifest to ${STATE_PATHS.fetchManifest}`);
  console.log(`Wrote source health to ${STATE_PATHS.sourceHealth}`);
  console.log(`Wrote ${sourceNotes.signal_count} curated source notes to ${datedNotesPath}`);

  for (const source of selectedSources) {
    const entry = notesBySource.get(source.id);
    const health = sourceHealth[source.id];
    const suffix = health.ok ? '' : ` (${health.error ?? health.note ?? 'failed'})`;
    console.log(`- ${source.id}: ${entry?.notes.length ?? 0} collected${suffix}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
