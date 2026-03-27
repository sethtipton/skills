import { readYamlFile, readJsonFile, writeJsonFile } from './lib/io.js';
import { CONFIG_PATHS, STATE_PATHS } from './lib/paths.js';
import { loadSourceCatalog } from './lib/sources.js';
import { FetchMode } from './lib/types.js';

type SourceHealthRecord = {
  last_checked_at: string;
  ok: boolean;
  mode: FetchMode;
  source_url: string;
  final_url?: string;
  title?: string | null;
  status?: number;
  note?: string;
  error?: string;
};

function readArg(flag: string) {
  const args = process.argv.slice(2);
  const exact = `${flag}=`;
  const valueArg = args.find((arg) => arg.startsWith(exact));
  if (valueArg) {
    return valueArg.slice(exact.length);
  }

  const index = args.indexOf(flag);
  if (index === -1) {
    return undefined;
  }

  return args[index + 1];
}

function readRequiredArg(flag: string) {
  const value = readArg(flag);
  if (!value) {
    throw new Error(`Missing required argument: ${flag}`);
  }
  return value;
}

function parseBoolean(value: string | undefined, fallback: boolean) {
  if (!value) {
    return fallback;
  }

  const normalized = value.trim().toLowerCase();
  if (normalized === 'true') {
    return true;
  }
  if (normalized === 'false') {
    return false;
  }

  throw new Error(`Invalid boolean value: ${value}`);
}

function parseMode(value: string | undefined, fallback: FetchMode): FetchMode {
  if (!value) {
    return fallback;
  }

  if (value === 'http' || value === 'browser' || value === 'browser_login') {
    return value;
  }

  throw new Error(`Invalid mode value: ${value}`);
}

function parseStatus(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) {
    throw new Error(`Invalid status value: ${value}`);
  }
  return parsed;
}

async function main() {
  const sourceId = readRequiredArg('--source-id');
  const catalog = await loadSourceCatalog();
  const source = catalog.sources.find((entry) => entry.id === sourceId);

  if (!source) {
    throw new Error(`Unknown source id: ${sourceId}`);
  }

  const mode = parseMode(readArg('--mode'), source.fetch_mode);
  const ok = parseBoolean(readArg('--ok'), true);
  const title = readArg('--title') ?? undefined;
  const finalUrl = readArg('--final-url') ?? undefined;
  const note = readArg('--note') ?? undefined;
  const error = readArg('--error') ?? undefined;
  const status = parseStatus(readArg('--status'));
  const checkedAt = readArg('--checked-at') ?? new Date().toISOString();

  if (mode !== source.fetch_mode) {
    throw new Error(
      `Mode mismatch for ${sourceId}: source is ${source.fetch_mode}, received ${mode}`,
    );
  }

  if (!ok && !note && !error) {
    throw new Error('Non-ok records must include --note or --error');
  }

  const existing =
    (await readJsonFile<Record<string, SourceHealthRecord>>(STATE_PATHS.sourceHealth)) ?? {};
  existing[sourceId] = {
    last_checked_at: checkedAt,
    ok,
    mode,
    source_url: source.url,
    ...(finalUrl ? { final_url: finalUrl } : {}),
    ...(title !== undefined ? { title } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(note ? { note } : {}),
    ...(error ? { error } : {}),
  };

  await writeJsonFile(STATE_PATHS.sourceHealth, existing);
  console.log(`Recorded source health for ${sourceId} in ${STATE_PATHS.sourceHealth}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
