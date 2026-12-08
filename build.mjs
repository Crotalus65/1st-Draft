// 1st Draft — bundling step: builds src/renderer.js (+ stilo's CSS) into
// dist/, and copies index.html. Run via `npm run bundle` (also runs
// automatically before `npm start` and `npm run dist`).

import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

mkdirSync('dist', { recursive: true });

// stilo's content stylesheet as a plain string: renderer.js inlines it into
// every saved document so saved files render anywhere. It is read straight
// from the package (its exports map does not list the file).
const stiloContentCss = {
  name: 'stilo-content-css',
  setup(build) {
    build.onResolve({ filter: /^stilo-editor\/content\.css$/ }, () => ({
      path: resolve('node_modules/stilo-editor/dist/content.css'), namespace: 'file',
    }));
    build.onLoad({ filter: /stilo-editor[\\/]dist[\\/]content\.css$/ }, args => ({
      contents: readFileSync(args.path, 'utf8'), loader: 'text',
    }));
  },
};

const { metafile } = await build({
  entryPoints: ['src/renderer.js'],
  bundle: true,
  metafile: true,
  minify: true,
  format: 'iife',
  target: 'chrome120',
  outfile: 'dist/app.js',
  // The README is the user guide that Help shows (3.11.0).
  loader: { '.css': 'css', '.txt': 'text', '.md': 'text' },
  plugins: [stiloContentCss],
  logLevel: 'info',
});

// The editor and its dependencies are bundled. Retain their notices in the
// executable without packaging duplicate libraries, icon sources and maps.
const packageDirs = new Set();
for (const input of Object.keys(metafile.inputs)) {
  const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
  if (match) packageDirs.add(match[1]);
}
// The optional portable-font converter runs in the main process.
packageDirs.add('node_modules/wawoff2');
const notices = [];
for (const dir of [...packageDirs].sort()) {
  const { name, version } = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8'));
  const files = readdirSync(dir).filter(f => /^(licen[cs]e|copying|notice)(?:$|[._-])/i.test(f));
  if (!files.length) throw new Error(`Missing bundled license for ${name}`);
  for (const file of files.sort()) notices.push(`${name} ${version} — ${file}\n\n${readFileSync(`${dir}/${file}`, 'utf8')}`);
}
notices.push('Microsoft Fluent UI System Icons 1.1.347\n\n' + readFileSync('build/fluent-icons-LICENSE.txt', 'utf8'));
notices.push('Installed-font enumeration adapted from Scratch\n\n' + readFileSync('build/scratch-LICENSE.txt', 'utf8'));
writeFileSync('dist/THIRD-PARTY-NOTICES.txt', notices.join('\n\n'));
copyFileSync('src/index.html', 'dist/index.html');
copyFileSync('build/icon.png', 'dist/icon.png');
copyFileSync('build/icon.ico', 'dist/icon.ico');
console.log('dist/ ready');
