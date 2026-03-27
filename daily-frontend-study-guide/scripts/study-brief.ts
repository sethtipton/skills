import fs from 'node:fs/promises';

import { dateStampInTimeZone, resolveDateStamp } from './lib/date.js';
import { readJsonFile, readYamlFile, writeTextFile } from './lib/io.js';
import {
  prepareGenerationContext,
  topicsDbSeed,
} from './lib/lesson-generation.js';
import {
  CONFIG_PATHS,
  STATE_PATHS,
  generationBriefPathForStamp,
  sourceNotesPathForStamp,
} from './lib/paths.js';
import {
  CurriculumBacklog,
  PreferencesConfig,
  SourceNotesFile,
  TopicsDb,
} from './lib/types.js';

function briefDocument(args: {
  stamp: string;
  systemPrompt: string;
  lessonCategories: string[];
  backlogDigest: string;
  historyDigest: string;
  sourceDigest: string;
}) {
  return [
    '# Daily Front-End Study Guide Brief',
    '',
    `Date: ${args.stamp}`,
    '',
    '## System prompt',
    '',
    'Use this verbatim when generating the lessons inside Codex:',
    '',
    args.systemPrompt.trim(),
    '',
    '## Required lesson order',
    '',
    ...args.lessonCategories.map((category) => `- ${category}`),
    '',
    '## Run rules',
    '',
    '- Return the lessons in this exact order, each starting with a markdown heading like `## category-id`.',
    '- Use fenced code blocks for every code example.',
    '- Avoid repeating recent topics unless today\'s sources strongly justify it.',
    '- Prefer source diversity across the five lessons.',
    '- Include at least one source URL from today\'s signals in each lesson.',
    '- If the source material lacks a usable snippet, write the code example yourself.',
    '',
    '## Curriculum backlog',
    '',
    args.backlogDigest,
    '',
    '## Recent lesson history',
    '',
    args.historyDigest,
    '',
    '## Selected teaching inputs',
    '',
    args.sourceDigest,
    '',
    '## Next step',
    '',
    'Write the four lesson sections as markdown, save that draft to a temporary file, then pass it to `npm run study-generate -- --date <date> --input-markdown-file <path>`.',
  ].join('\n');
}

function assertFreshSourceNotes(args: {
  sourceNotes: SourceNotesFile;
  stamp: string;
  timeZone: string;
  sourceNotesPath: string;
}) {
  const signalCount = args.sourceNotes.signals.length;
  if (signalCount === 0) {
    throw new Error(
      `Source notes at ${args.sourceNotesPath} are empty. Fresh same-day source notes are required before lesson generation.`,
    );
  }

  const generatedStamp = dateStampInTimeZone(args.timeZone, new Date(args.sourceNotes.generated_at));
  if (generatedStamp !== args.stamp) {
    throw new Error(
      `Source notes at ${args.sourceNotesPath} were generated for ${generatedStamp}, not ${args.stamp}. Fresh same-day source notes are required before lesson generation.`,
    );
  }
}

async function main() {
  const preferences = await readYamlFile<PreferencesConfig>(CONFIG_PATHS.preferences);
  const backlog = await readYamlFile<CurriculumBacklog>(CONFIG_PATHS.curriculum);
  const systemPrompt = await fs.readFile(CONFIG_PATHS.lessonSystemPrompt, 'utf8');
  const stamp = resolveDateStamp(preferences.preferences.timezone);
  const sourceNotesPath = sourceNotesPathForStamp(stamp);
  const sourceNotes = await readJsonFile<SourceNotesFile>(sourceNotesPath);

  if (!sourceNotes) {
    throw new Error(`Source notes missing at ${sourceNotesPath}. Run study-collect first.`);
  }

  assertFreshSourceNotes({
    sourceNotes,
    stamp,
    timeZone: preferences.preferences.timezone,
    sourceNotesPath,
  });

  const topicsDb =
    (await readJsonFile<TopicsDb>(STATE_PATHS.topicsDb)) ??
    (await readJsonFile<TopicsDb>(CONFIG_PATHS.seedTopicsDb)) ??
    topicsDbSeed();

  const context = prepareGenerationContext({
    backlog,
    preferences: preferences.preferences,
    sourceNotes,
    topicsDb,
    stamp,
  });

  const brief = briefDocument({
    stamp,
    systemPrompt,
    lessonCategories: preferences.preferences.lesson_categories,
    backlogDigest: context.backlogDigest,
    historyDigest: context.historyDigest,
    sourceDigest: context.sourceDigest,
  });
  const briefPath = generationBriefPathForStamp(stamp);

  await writeTextFile(briefPath, brief);
  await writeTextFile(STATE_PATHS.latestGenerationBrief, brief);

  console.log(`Wrote generation brief to ${briefPath}`);
  console.log(`Selected ${context.selectedSignals.length} high-signal inputs for lesson generation.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
