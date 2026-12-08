// npm test: bundle once, then run every GUI check against it, one at a time.
// Run from the project folder. On Linux without a desktop, start it under
// xvfb-run. Pass script names to run only those: npm test -- verify-print
// The LibreOffice and PDF layout checks (*.py) need their own inputs; see
// README.md.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const only = process.argv.slice(2);
const scripts = readdirSync(join(root, 'tests'))
  .filter(name => /^verify.*\.mjs$/.test(name))
  .filter(name => !only.length || only.some(part => name.includes(part)))
  .sort();

const run = args => spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' }).status;
if (run(['build.mjs']) !== 0) process.exit(1);

const failed = [];
for (const name of scripts) {
  console.log('\n=== ' + name);
  const started = Date.now();
  const status = run([join('tests', name)]);
  console.log(`=== ${name} ${status === 0 ? 'passed' : 'FAILED'} in ${Math.round((Date.now() - started) / 1000)} s`);
  if (status !== 0) failed.push(name);
}
console.log(`\n${scripts.length - failed.length} of ${scripts.length} checks passed.`);
if (failed.length) {
  console.log('Failed: ' + failed.join(', '));
  process.exit(1);
}
