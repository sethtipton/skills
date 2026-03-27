import { buildCandidateProfile } from './lib/profile.js';
import { readYamlFile, writeJsonFile } from './lib/io.js';
import { CONFIG_PATHS, STATE_PATHS } from './lib/paths.js';
import { CandidateOverridesConfig } from './lib/types.js';

async function main() {
  const overrides = await readYamlFile<CandidateOverridesConfig>(CONFIG_PATHS.candidateOverrides);
  const profile = await buildCandidateProfile(overrides);
  await writeJsonFile(STATE_PATHS.candidateProfile, profile);
  console.log(`Wrote candidate profile to ${STATE_PATHS.candidateProfile}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
