import { resolveDateStamp } from './lib/date.js';
import { readJsonFile, readYamlFile, writeJsonFile } from './lib/io.js';
import {
  CONFIG_PATHS,
  STATE_PATHS,
  sourceNotesPathForStamp,
} from './lib/paths.js';
import {
  PreferencesConfig,
  SourceHealthRecord,
  SourceNotesFile,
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

type ImportPayload = SourceNotesFile & {
  source_health?: Record<string, SourceHealthRecord>;
};

async function main() {
  const inputPath = argValue('--input');
  if (!inputPath) {
    throw new Error('Missing required --input <path> argument.');
  }

  const preferences = await readYamlFile<PreferencesConfig>(CONFIG_PATHS.preferences);
  const stamp = resolveDateStamp(preferences.preferences.timezone);
  const payload = await readJsonFile<ImportPayload>(inputPath);

  if (!payload) {
    throw new Error(`Could not read import file at ${inputPath}.`);
  }

  if (!Array.isArray(payload.sources) || !Array.isArray(payload.signals)) {
    throw new Error('Import file must contain a valid SourceNotesFile payload.');
  }

  const sourceNotes: SourceNotesFile = {
    generated_at: payload.generated_at ?? new Date().toISOString(),
    signal_count: payload.signal_count ?? payload.signals.length,
    sources: payload.sources,
    raw_signals: payload.raw_signals ?? payload.signals,
    signals: payload.signals,
  };

  const datedNotesPath = sourceNotesPathForStamp(stamp);
  await writeJsonFile(datedNotesPath, sourceNotes);
  await writeJsonFile(STATE_PATHS.latestSourceNotes, sourceNotes);

  if (payload.source_health) {
    await writeJsonFile(STATE_PATHS.sourceHealth, payload.source_health);
  }

  console.log(`Imported ${sourceNotes.signal_count} signals into ${datedNotesPath}`);
  if (payload.source_health) {
    console.log(`Updated source health at ${STATE_PATHS.sourceHealth}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
