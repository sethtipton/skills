import { readJsonFile, writeJsonFile } from './lib/io.js';
import { mergeRawJobs, normalizeImportedJobRecord, ImportedRawJobInput } from './lib/import-jobs.js';
import { STATE_PATHS } from './lib/paths.js';
import { loadSourceCatalog, resolveExecutionPolicy, sourceAllowedForExecution } from './lib/sources.js';
import { RawJobRecord } from './lib/types.js';

function parseArgs() {
  const args = process.argv.slice(2);
  const getValue = (flag: string) => {
    const equalsArg = args.find((arg) => arg.startsWith(`${flag}=`));
    if (equalsArg) {
      return equalsArg.slice(flag.length + 1);
    }
    const index = args.indexOf(flag);
    if (index !== -1 && index + 1 < args.length) {
      return args[index + 1];
    }
    return undefined;
  };

  const replaceSourceIds = args
    .filter((arg) => arg.startsWith('--replace-source='))
    .map((arg) => arg.slice('--replace-source='.length));

  return {
    inputPath: getValue('--input'),
    replaceSourceIds,
  };
}

async function main() {
  const { inputPath, replaceSourceIds } = parseArgs();
  if (!inputPath) {
    throw new Error('Missing required --input <path> argument.');
  }

  const imported = await readJsonFile<ImportedRawJobInput[]>(inputPath);
  if (!imported || !Array.isArray(imported)) {
    throw new Error('Import file must be a JSON array of raw job records.');
  }

  const sourceCatalog = await loadSourceCatalog();
  const executionPolicy = resolveExecutionPolicy();
  const sourceById = new Map(sourceCatalog.sources.map((source) => [source.id, source]));
  const skippedImports: Array<{ index: number; sourceId: string; reason: string }> = [];
  const normalizedJobs = imported.flatMap((job, index) => {
    const sourceId = job.source_id?.trim();
    if (!sourceId) {
      throw new Error(`Imported job at index ${index} is missing source_id.`);
    }

    const source = sourceById.get(sourceId);
    if (!source) {
      throw new Error(`Imported job at index ${index} references unknown source_id "${sourceId}".`);
    }

    if (!sourceAllowedForExecution(source, executionPolicy)) {
      skippedImports.push({
        index,
        sourceId,
        reason: `Source is not allowed under the current execution policy (${executionPolicy}).`,
      });
      return [];
    }

    if (!job.title?.trim()) {
      throw new Error(`Imported job at index ${index} is missing title.`);
    }

    if (!job.url?.trim()) {
      throw new Error(`Imported job at index ${index} is missing url.`);
    }

    return [normalizeImportedJobRecord(job, source)];
  });

  if (normalizedJobs.length === 0) {
    if (skippedImports.length > 0) {
      const reasons = skippedImports
        .map((entry) => `${entry.sourceId} (index ${entry.index}): ${entry.reason}`)
        .join('; ');
      throw new Error(`No imported jobs were allowed for this execution policy. Skipped: ${reasons}`);
    }

    throw new Error('No importable jobs were found in the input payload.');
  }

  const existing = (await readJsonFile<RawJobRecord[]>(STATE_PATHS.rawJobs)) ?? [];
  const merged = mergeRawJobs(existing, normalizedJobs, sourceCatalog, replaceSourceIds);
  await writeJsonFile(STATE_PATHS.rawJobs, merged);

  console.log(`Imported ${normalizedJobs.length} jobs into ${STATE_PATHS.rawJobs}`);
  console.log(`Raw job total is now ${merged.length}`);
  if (skippedImports.length > 0) {
    console.warn(
      `Skipped ${skippedImports.length} imported jobs that are not allowed under ${executionPolicy}: ${skippedImports
        .map((entry) => `${entry.sourceId}#${entry.index}`)
        .join(', ')}`,
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
