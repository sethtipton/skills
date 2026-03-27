#!/usr/bin/env node

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const thisFile = fileURLToPath(import.meta.url);
const rootDir = path.dirname(thisFile);

function runScript(scriptName) {
  // Forward any CLI flags to each stage so --date and report-open flags behave consistently.
  const extraArgs = process.argv.slice(2);

  return new Promise((resolve, reject) => {
    const child = spawn('node', ['--import', 'tsx', path.join(rootDir, 'scripts', scriptName), ...extraArgs], {
      stdio: 'inherit',
    });

    child.on('exit', (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`${scriptName} exited with code ${code}`));
    });
  });
}

async function main() {
  if (
    !process.argv.includes('--input-markdown-file') &&
    !process.argv.some((arg) => arg.startsWith('--input-markdown-file='))
  ) {
    throw new Error(
      'Missing --input-markdown-file. This workflow is now Codex-native: run study-collect, write the four markdown lessons inside Codex, then pass that draft file back through this script.',
    );
  }

  // Keep the staged orchestration pattern: collect, brief, persist Codex-authored lessons, then report.
  await runScript('study-collect.ts');
  await runScript('study-brief.ts');
  await runScript('study-generate.ts');
  await runScript('study-report.ts');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
