import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const thisFile = fileURLToPath(import.meta.url);
const scriptsDir = path.dirname(thisFile);

function runScript(scriptName: string) {
  const extraArgs = process.argv.slice(2);
  return new Promise<void>((resolve, reject) => {
    const child = spawn(
      'node',
      ['--import', 'tsx', path.join(scriptsDir, scriptName), ...extraArgs],
      {
        stdio: 'inherit',
      },
    );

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
  await runScript('profile-build.ts');
  await runScript('job-fetch.ts');
  await runScript('job-evaluate.ts');
  await runScript('job-report.ts');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
