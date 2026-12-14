// Run from the repository root after npm run dist. Package only project files
// tracked by Git, never a working copy's portable data, fonts or recovery files.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { zipSync } from 'fflate';
import { extractFile } from '@electron/asar';

const { version } = JSON.parse(readFileSync('package.json'));
const built = JSON.parse(extractFile('release/win-unpacked/resources/app.asar', 'package.json'));
if (!/^\d+\.\d+\.\d+$/.test(version) || version !== built.version ||
    version !== JSON.parse(readFileSync('package-lock.json')).version)
  throw new Error('Check the project version and rebuild the executable before packaging.');
const changes = readFileSync('CHANGES.md', 'utf8').replaceAll('\r\n', '\n');
const title = '# Changes in ' + version;
if (!changes.startsWith(title + '\n')) throw new Error('The release notes do not match this version.');
const notes = changes.split('\n# Changes in ')[0].slice(title.length).trim();

const paths = execFileSync('git', ['ls-files', '-z', '--', 'build', 'src', 'main', 'shared', 'tests',
  'Styles', 'Themes', 'build.mjs', 'main.js', 'preload.js', 'package.json', 'package-lock.json',
  'README.md', 'CHANGES.md', 'LICENSE', '.gitignore'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const files = {};
for (const path of paths) {
  const data = readFileSync(path);
  files['source/' + path] = data;
  if (/^(Styles|Themes)\//.test(path) || ['README.md', 'CHANGES.md', 'LICENSE'].includes(path))
    files[path] = data;
}
const exe = readFileSync('release/1st-Draft.exe');
if (exe.toString('ascii', 0, 2) !== 'MZ') throw new Error('Expected a Windows executable.');
files['1st-Draft.exe'] = [exe, { level: 0 }];
const name = '1st-Draft-' + version.replaceAll('.', '_') + '-win-x64.zip';
const zip = zipSync(files, { level: 6 });
writeFileSync('release/' + name, zip);
const digest = createHash('sha256').update(zip).digest('hex');
const readme = 'Download **' + name + '** below. Extract the ZIP and run **1st-Draft.exe**. ' +
  'To update an existing copy, close 1st Draft and replace just the executable. The source code is in **source**.';
writeFileSync('release/notes.md', [readme, '## Changes in ' + version, notes,
  'SHA-256 for **' + name + '**', '`' + digest + '`\n'].join('\n\n'));
console.log(name, digest);
