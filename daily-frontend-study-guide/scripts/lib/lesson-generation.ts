import { formatDateTimeInTimeZone } from './date.js';
import {
  CurriculumBacklog,
  GeneratedLesson,
  PreferencesConfig,
  SourceNote,
  SourceNotesFile,
  TopicHistoryEntry,
  TopicsDb,
} from './types.js';

const FIELD_GROUPS = [
  ['Title'],
  ['Why this matters'],
  ['ELI5'],
  ['When you’d use it', "When you'd use it"],
  ['Code example'],
  ['Common mistake'],
  ['Modern best practice'],
  ['Industry signal'],
  ['Connections'],
  ['Practice task'],
  ['One-sentence takeaway'],
];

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

export interface GenerationContext {
  history: TopicHistoryEntry[];
  selectedSignals: SourceNote[];
  sourceDigest: string;
  backlogDigest: string;
  historyDigest: string;
}

function extractField(content: string, labels: string[], allLabels: string[]) {
  const labelMatch = labels
    .map((label) => ({
      label,
      index: content.indexOf(`**${label}**`),
    }))
    .filter((match) => match.index >= 0)
    .sort((left, right) => left.index - right.index)[0];

  if (!labelMatch) {
    return undefined;
  }

  let startIndex = labelMatch.index + `**${labelMatch.label}**`.length;
  while (startIndex < content.length && /[ \t]/.test(content[startIndex]!)) {
    startIndex += 1;
  }
  if (content[startIndex] === '\r') {
    startIndex += 1;
  }
  if (content[startIndex] === '\n') {
    startIndex += 1;
  }

  const nextIndex = allLabels
    .flatMap((label) => [
      content.indexOf(`\n**${label}**`, startIndex),
      content.indexOf(`\r\n**${label}**`, startIndex),
    ])
    .filter((index) => index >= 0)
    .sort((left, right) => left - right)[0];

  return content.slice(startIndex, nextIndex === undefined ? content.length : nextIndex).trim();
}

function extractLinks(value: string) {
  return [...value.matchAll(/https?:\/\/[^\s)]+/g)].map((match) => match[0]);
}

function stripOuterFence(value: string) {
  const trimmed = value.trim();
  if (!trimmed.startsWith('```')) {
    return trimmed;
  }

  const lines = trimmed.split('\n');
  if (lines.length < 3 || !lines.at(-1)?.startsWith('```')) {
    return trimmed;
  }

  return lines.slice(1, -1).join('\n').trim();
}

function sectionBlocks(raw: string) {
  const normalized = stripOuterFence(raw).replace(/\r\n/g, '\n').trim();
  const firstHeading = normalized.indexOf('## ');
  const start = firstHeading === -1 ? 0 : firstHeading;
  return normalized
    .slice(start)
    .trim()
    .split(/\n(?=##\s+)/g)
    .map((part) => part.trim())
    .filter(Boolean);
}

function hasMeaningfulCodeExample(value: string) {
  const trimmed = value.trim();
  const withoutFences = trimmed
    .replace(/^```[\w-]*\s*/, '')
    .replace(/\s*```$/, '')
    .trim();
  return withoutFences.length >= 12 && /[A-Za-z]/.test(withoutFences);
}

function matchingSignalsForLinks(signals: SourceNote[], links: string[]) {
  return signals.filter((signal) => {
    const signalLinks = [signal.url, ...(signal.merged_urls ?? [])];
    return links.some((link) => signalLinks.includes(link));
  });
}

function inferSignalsForLesson(
  lesson: GeneratedLesson,
  selectedSignals: SourceNote[],
  allSignals: SourceNote[],
  recentSourceUsage: Map<string, number>,
) {
  const explicitMatches = matchingSignalsForLinks(allSignals, lesson.source_links);
  if (explicitMatches.length > 0) {
    return explicitMatches;
  }

  const lessonTokens = tokenize(
    [
      lesson.title,
      lesson.why_this_matters,
      lesson.when_youd_use_it,
      lesson.modern_best_practice,
      lesson.industry_signal ?? '',
      lesson.category,
    ].join(' '),
  );

  const candidates = [...selectedSignals, ...allSignals.filter((signal) => !selectedSignals.includes(signal))]
    .map((signal) => {
      const signalTokens = tokenize(`${signal.title} ${signal.summary ?? ''}`);
      const overlap = jaccardSimilarity(lessonTokens, signalTokens);
      const sourcePenalty = (recentSourceUsage.get(bestSourceId(signal)) ?? 0) * 0.03;
      const score = overlap + (signal.signal_score ?? 0) / 200 - sourcePenalty;
      return {
        signal,
        score,
      };
    })
    .filter((candidate) => candidate.score > 0.08)
    .sort((left, right) => right.score - left.score);

  return candidates.slice(0, 3).map((candidate) => candidate.signal);
}

export function tokenize(value: string) {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

export function topicSlug(value: string) {
  return tokenize(value).join('-');
}

export function jaccardSimilarity(left: string[], right: string[]) {
  const leftSet = new Set(left);
  const rightSet = new Set(right);
  const intersection = [...leftSet].filter((token) => rightSet.has(token)).length;
  const union = new Set([...leftSet, ...rightSet]).size;
  return union === 0 ? 0 : intersection / union;
}

export function parseLessons(raw: string, expectedCategories: string[]) {
  const allLabels = FIELD_GROUPS.flat();
  const sections = sectionBlocks(raw);
  const lessons: GeneratedLesson[] = [];

  for (const section of sections) {
    const lines = section.split('\n');
    const heading = lines.shift();
    if (!heading?.startsWith('## ')) {
      continue;
    }

    const category = heading.replace(/^##\s+/, '').trim();
    const content = lines.join('\n').trim();
    const title = extractField(content, ['Title'], allLabels);
    const whyThisMatters = extractField(content, ['Why this matters'], allLabels);
    const eli5 = extractField(content, ['ELI5'], allLabels);
    const whenYoudUseIt = extractField(content, ['When you’d use it', "When you'd use it"], allLabels);
    const codeExample = extractField(content, ['Code example'], allLabels);
    const commonMistake = extractField(content, ['Common mistake'], allLabels);
    const modernBestPractice = extractField(content, ['Modern best practice'], allLabels);
    const industrySignal = extractField(content, ['Industry signal'], allLabels);
    const connections = extractField(content, ['Connections'], allLabels);
    const practiceTask = extractField(content, ['Practice task'], allLabels);
    const takeaway = extractField(content, ['One-sentence takeaway'], allLabels);

    const required = [
      ['Title', title],
      ['Why this matters', whyThisMatters],
      ['ELI5', eli5],
      ["When you'd use it", whenYoudUseIt],
      ['Code example', codeExample],
      ['Common mistake', commonMistake],
      ['Modern best practice', modernBestPractice],
      ['Connections', connections],
      ['Practice task', practiceTask],
      ['One-sentence takeaway', takeaway],
    ];

    const missing = required.filter(([, value]) => !value).map(([label]) => label);
    if (missing.length > 0) {
      throw new Error(`Lesson "${category}" is missing fields: ${missing.join(', ')}`);
    }

    lessons.push({
      category,
      raw_markdown: section,
      title: title!,
      topic_slug: topicSlug(title!),
      why_this_matters: whyThisMatters!,
      eli5: eli5!,
      when_youd_use_it: whenYoudUseIt!,
      code_example: codeExample!,
      common_mistake: commonMistake!,
      modern_best_practice: modernBestPractice!,
      industry_signal: industrySignal,
      connections: connections!,
      practice_task: practiceTask!,
      takeaway: takeaway!,
      source_links: extractLinks(section),
    });
  }

  const categories = lessons.map((lesson) => lesson.category);
  const missingCategories = expectedCategories.filter((category) => !categories.includes(category));
  if (missingCategories.length > 0) {
    throw new Error(`Missing lesson categories: ${missingCategories.join(', ')}`);
  }

  if (lessons.length !== expectedCategories.length) {
    throw new Error(`Expected ${expectedCategories.length} lessons, received ${lessons.length}.`);
  }

  return lessons.sort(
    (left, right) => expectedCategories.indexOf(left.category) - expectedCategories.indexOf(right.category),
  );
}

export function recentHistory(topicsDb: TopicsDb, historyWindowDays: number, stamp: string) {
  const cutoff = new Date(`${stamp}T00:00:00.000Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - historyWindowDays);
  return topicsDb.history.filter(
    (entry) => entry.date !== stamp && new Date(`${entry.date}T00:00:00.000Z`) >= cutoff,
  );
}

export function buildSourceUsage(history: TopicHistoryEntry[]) {
  const usage = new Map<string, number>();
  for (const entry of history) {
    for (const sourceId of entry.source_ids ?? []) {
      usage.set(sourceId, (usage.get(sourceId) ?? 0) + 1);
    }
  }
  return usage;
}

export function bestSourceId(signal: SourceNote) {
  return signal.merged_source_ids?.[0] ?? signal.source_id;
}

export function selectSignalsForPrompt(
  sourceNotes: SourceNotesFile,
  history: TopicHistoryEntry[],
  limit: number,
) {
  const candidates = sourceNotes.signals.length > 0 ? sourceNotes.signals : sourceNotes.raw_signals ?? [];
  const recentUsage = buildSourceUsage(history);
  const selected: SourceNote[] = [];
  const remaining = [...candidates];

  while (selected.length < limit && remaining.length > 0) {
    let bestIndex = 0;
    let bestScore = Number.NEGATIVE_INFINITY;

    for (const [index, signal] of remaining.entries()) {
      const sourceId = bestSourceId(signal);
      const selectedCount = selected.filter((item) => bestSourceId(item) === sourceId).length;
      const historyPenalty = (recentUsage.get(sourceId) ?? 0) * 2;
      const selectedPenalty = selectedCount * 8;
      const repeatPenalty = history.some((entry) => entry.topic_slug === signal.normalized_title) ? 10 : 0;
      const adjusted = (signal.signal_score ?? 0) - historyPenalty - selectedPenalty - repeatPenalty;

      if (adjusted > bestScore) {
        bestScore = adjusted;
        bestIndex = index;
      }
    }

    selected.push(remaining.splice(bestIndex, 1)[0]);
  }

  return selected;
}

export function buildSourceDigest(signals: SourceNote[], timeZone: string) {
  return signals.map((signal, index) => {
    const published = signal.published_at
      ? ` | ${formatDateTimeInTimeZone(timeZone, signal.published_at)}`
      : '';
    const summary = signal.summary ? `\nSummary: ${signal.summary}` : '';
    const score = signal.signal_score !== undefined ? ` | Score: ${signal.signal_score}` : '';
    const coverage =
      signal.duplicate_count && signal.duplicate_count > 1
        ? ` | Cross-source coverage: ${signal.duplicate_count}`
        : '';
    const reasoning =
      signal.score_reasons && signal.score_reasons.length > 0
        ? `\nWhy this is high-signal: ${signal.score_reasons.join('; ')}`
        : '';
    return `${index + 1}. [${signal.source_name}] ${signal.title}${published}${score}${coverage}\nURL: ${signal.url}${summary}${reasoning}`;
  });
}

export function buildCurriculumDigest(backlog: CurriculumBacklog) {
  return backlog.categories
    .map((category) =>
      [
        `- ${category.id}: ${category.summary}`,
        `  backlog ideas: ${category.concepts.join('; ')}`,
      ].join('\n'),
    )
    .join('\n');
}

export function buildHistoryDigest(history: TopicHistoryEntry[]) {
  if (history.length === 0) {
    return 'None yet.';
  }

  return history
    .slice(-24)
    .map((entry) => {
      const sources = entry.source_ids?.join(', ') || 'no-source-id';
      return `- ${entry.date} | ${entry.category} | ${entry.title} | slug=${entry.topic_slug} | sources=${sources}`;
    })
    .join('\n');
}

export function markdownDocument(stamp: string, lessons: GeneratedLesson[]) {
  return [
    '# Daily Front-End Study Guide',
    '',
    `Date: ${stamp}`,
    '',
    ...lessons.flatMap((lesson) => [lesson.raw_markdown, '']),
  ].join('\n');
}

export function topicsDbSeed() {
  return {
    history: [],
  } satisfies TopicsDb;
}

export function prepareGenerationContext(args: {
  backlog: CurriculumBacklog;
  preferences: PreferencesConfig['preferences'];
  sourceNotes: SourceNotesFile;
  topicsDb: TopicsDb;
  stamp: string;
}) {
  const history = recentHistory(
    args.topicsDb,
    args.preferences.history_window_days,
    args.stamp,
  );
  const selectedSignals = selectSignalsForPrompt(
    args.sourceNotes,
    history,
    args.preferences.signal_limit_for_prompt,
  );

  return {
    history,
    selectedSignals,
    sourceDigest: buildSourceDigest(
      selectedSignals,
      args.preferences.timezone,
    ).join('\n\n'),
    backlogDigest: buildCurriculumDigest(args.backlog),
    historyDigest: buildHistoryDigest(history),
  } satisfies GenerationContext;
}

export function validateLessons(args: {
  lessons: GeneratedLesson[];
  selectedSignals: SourceNote[];
  allSignals: SourceNote[];
  history: TopicHistoryEntry[];
}) {
  const issues: string[] = [];
  const recentSourceUsage = buildSourceUsage(args.history);
  const augmentedLessons = args.lessons.map((lesson) => {
    const inferredSignals = inferSignalsForLesson(
      lesson,
      args.selectedSignals,
      args.allSignals,
      recentSourceUsage,
    );
    const sourceLinks = [
      ...new Set(
        [
          ...lesson.source_links,
          ...inferredSignals.flatMap((signal) => [signal.url, ...(signal.merged_urls ?? [])]).slice(0, 3),
        ].filter(Boolean),
      ),
    ].slice(0, 3);
    const sourceIds = [
      ...new Set(inferredSignals.flatMap((signal) => signal.merged_source_ids ?? [signal.source_id])),
    ];

    if (sourceLinks.length === 0) {
      issues.push(`Lesson "${lesson.category}" does not cite any source links.`);
    }

    return {
      ...lesson,
      topic_slug: topicSlug(lesson.title),
      source_links: sourceLinks,
      source_ids: sourceIds,
    } satisfies GeneratedLesson;
  });

  for (const lesson of augmentedLessons) {
    if (!hasMeaningfulCodeExample(lesson.code_example)) {
      issues.push(`Lesson "${lesson.category}" is missing a real code example.`);
    }

    const duplicateHistory = args.history.find((entry) => entry.topic_slug === lesson.topic_slug);
    if (duplicateHistory) {
      issues.push(
        `Lesson "${lesson.category}" repeats recent topic "${lesson.title}" from ${duplicateHistory.date}.`,
      );
    }
  }

  for (let index = 0; index < augmentedLessons.length; index += 1) {
    for (let compareIndex = index + 1; compareIndex < augmentedLessons.length; compareIndex += 1) {
      const left = augmentedLessons[index];
      const right = augmentedLessons[compareIndex];
      const similarity = jaccardSimilarity(tokenize(left.title), tokenize(right.title));
      if (similarity >= 0.6) {
        issues.push(
          `Lessons "${left.category}" and "${right.category}" are too similar in topic selection.`,
        );
      }
    }
  }

  const sourceLessonCounts = new Map<string, number>();
  for (const lesson of augmentedLessons) {
    for (const sourceId of lesson.source_ids ?? []) {
      sourceLessonCounts.set(sourceId, (sourceLessonCounts.get(sourceId) ?? 0) + 1);
    }
  }

  for (const [sourceId, count] of sourceLessonCounts.entries()) {
    if (count > 2) {
      issues.push(`Source "${sourceId}" dominates ${count} lessons in the same run.`);
    }
  }

  return {
    lessons: augmentedLessons,
    issues,
  };
}
