// Every file in an asar with its fingerprint, as it is and with plain line endings.
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const { createHash } = require('node:crypto');
const asar = createRequire(resolve(process.argv[3] || '.', 'package.json'))('@electron/asar');
const file = resolve(process.argv[2]);
const sha = b => createHash('sha256').update(b).digest('hex').slice(0, 16);
for (const name of asar.listPackage(file).map(n => n.replace(/^[\\/]/, '')).sort()) {
  const info = asar.statFile(file, name);
  if (info.files) continue;
  const bytes = asar.extractFile(file, name);
  console.log('RESULT asar', name.replace(/\\/g, '/'), bytes.length, sha(bytes), sha(Buffer.from(bytes.toString('latin1').replace(/\r\n/g, '\n'), 'latin1')));
}
