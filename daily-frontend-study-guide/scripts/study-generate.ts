import fs from 'node:fs/promises';

import { dateStampInTimeZone, resolveDateStamp } from './lib/date.js';
import { readJsonFile, readYamlFile, writeJsonFile, writeTextFile } from './lib/io.js';
import {
  markdownDocument,
  parseLessons,
  prepareGenerationContext,
  topicsDbSeed,
  validateLessons,
} from './lib/lesson-generation.js';
import {
  CONFIG_PATHS,
  STATE_PATHS,
  generatedLessonsPathForStamp,
  lessonMarkdownPathForStamp,
  sourceNotesPathForStamp,
} from './lib/paths.js';
import {
  CurriculumBacklog,
  GeneratedLessonsFile,
  PreferencesConfig,
  SourceNotesFile,
  TopicsDb,
} from './lib/types.js';

function argValue(name: string) {
  const equalsArg = process.argv.find((arg) => arg.startsWith(`${name}=`));
  if (equalsArg) {
    return equalsArg.slice(name.length + 1);
  }

  const index = process.argv.indexOf(name);
  if (index !== -1) {
    return process.argv[index + 1];
  }

  return undefined;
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

async function readDraftMarkdown() {
  const inputMarkdownFile = argValue('--input-markdown-file');
  if (!inputMarkdownFile) {
    throw new Error(
      'Missing --input-markdown-file. Lesson generation is now Codex-authored; save the four markdown lessons to a file and pass that path here.',
    );
  }

  return {
    inputMarkdownFile,
    rawMarkdown: await fs.readFile(inputMarkdownFile, 'utf8'),
  };
}

async function main() {
  const preferences = await readYamlFile<PreferencesConfig>(CONFIG_PATHS.preferences);
  const backlog = await readYamlFile<CurriculumBacklog>(CONFIG_PATHS.curriculum);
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
  const expectedCategories = preferences.preferences.lesson_categories;
  const allSignals = sourceNotes.signals.length > 0 ? sourceNotes.signals : sourceNotes.raw_signals ?? [];
  const context = prepareGenerationContext({
    backlog,
    preferences: preferences.preferences,
    sourceNotes,
    topicsDb,
    stamp,
  });
  const { inputMarkdownFile, rawMarkdown } = await readDraftMarkdown();
  const parsedLessons = parseLessons(rawMarkdown, expectedCategories);
  const validated = validateLessons({
    lessons: parsedLessons,
    selectedSignals: context.selectedSignals,
    allSignals,
    history: context.history,
  });

  if (validated.issues.length > 0) {
    throw new Error(
      `Codex-authored lesson draft failed validation.\n${validated.issues
        .map((issue) => `- ${issue}`)
        .join('\n')}`,
    );
  }

  const markdown = markdownDocument(stamp, validated.lessons);
  const markdownPath = lessonMarkdownPathForStamp(stamp);
  const generatedLessonsPath = generatedLessonsPathForStamp(stamp);
  const generatedLessons: GeneratedLessonsFile = {
    generated_at: new Date().toISOString(),
    provider: argValue('--provider') ?? 'codex',
    model: argValue('--model') ?? 'app',
    source_notes_path: sourceNotesPath,
    markdown_path: markdownPath,
    raw_markdown: rawMarkdown,
    lessons: validated.lessons,
    validation_notes: [
      `Validated ${validated.lessons.length} Codex-authored lessons from ${inputMarkdownFile}.`,
      `Selected ${context.selectedSignals.length} scored signals for the generation brief.`,
      'Validated against recent topic repeats, source dominance, and within-run topic overlap.',
    ],
  };

  const nextTopicsDb: TopicsDb = {
    history: [
      ...topicsDb.history.filter((entry) => entry.date !== stamp),
      ...validated.lessons.map((lesson) => ({
        date: stamp,
        category: lesson.category,
        title: lesson.title,
        topic_slug: lesson.topic_slug,
        source_links: lesson.source_links,
        source_ids: lesson.source_ids,
      })),
    ].slice(-500),
  };

  await writeTextFile(markdownPath, markdown);
  await writeJsonFile(generatedLessonsPath, generatedLessons);
  await writeJsonFile(STATE_PATHS.latestGeneratedLessons, generatedLessons);
  await writeJsonFile(STATE_PATHS.topicsDb, nextTopicsDb);

  console.log(`Persisted lessons from ${inputMarkdownFile}`);
  console.log(`Wrote markdown archive to ${markdownPath}`);
  console.log(`Wrote generated lesson JSON to ${generatedLessonsPath}`);
  console.log(`Updated topic history at ${STATE_PATHS.topicsDb}`);
  for (const lesson of validated.lessons) {
    console.log(`- ${lesson.category}: ${lesson.title}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
