// Portable fonts (the Fonts folder and every folder inside it) are listed by
// the main process. Windows receive small face descriptors, grouped into
// families the way Word groups them (main/fontparse.js). Chromium requests a
// file's bytes when a face is first used. The faces, and which of them
// Chromium accepted, are remembered in Data/font-check.json, so later
// launches neither read nor load every face again until the folder changes.
const { ipcMain, protocol } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { installedFonts } = require('./installed-fonts.js');
const {exportFace}=require('./font-embed.js');
const { parseFontFile, wordFaces } = require('./fontparse.js');

const scheme = 'firstdraft-font';
const mimeTypes = {
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff',
  '.woff2': 'font/woff2', '.ttc': 'font/collection',
};

function registerFontProtocol() {
  protocol.registerSchemesAsPrivileged([{
    scheme, privileges: { standard: true, secure: true, corsEnabled: true },
  }]);
}

// Font files anywhere inside the Fonts folder, such as Fonts\Noto Sans and
// Fonts\EB Garamond\static (3.7.3). Linked folders are not followed.
async function fontFiles(dir) {
  const out = [];
  async function walk(folder, depth) {
    const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) { if (depth < 8) await walk(file, depth + 1); }
      else if (entry.isFile() && Object.hasOwn(mimeTypes, path.extname(entry.name).toLowerCase())) out.push(file);
    }
  }
  await walk(dir, 0);
  const relative = file => path.relative(dir, file);
  return out.map(file => ({ file, name: relative(file) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}

async function parse(bytes) {
  let b = bytes;
  if (b.toString('latin1', 0, 4) === 'wOF2') b = Buffer.from(await require('wawoff2/decompress')(b));
  return parseFontFile(b);
}

function initializeFonts(dir, fontSource, dataDir) {
  let files = [];
  const loaded = new Map();
  const exported = new Map();
  const checkFile = dataDir && path.join(dataDir, 'font-check.json');
  let catalogPromise;
  let verifiedFaces;
  let signature;

  // A file's bytes are read when Chromium first draws text in one of its
  // faces, and kept for the session.
  function bytesOf(index) {
    const file = files[index];
    if (!file) return Promise.resolve(null);
    if (!loaded.has(index)) loaded.set(index, fs.readFile(file.file).catch(() => null));
    return loaded.get(index);
  }

  async function readCatalog() {
    const found = await fontFiles(dir), seen = [];
    for (const entry of found) {
      const stat = await fs.stat(entry.file).catch(() => null);
      if (stat) seen.push([entry.name, stat.size, stat.mtimeMs]);
    }
    const present = new Set(seen.map(([name]) => name));
    files = found.filter(entry => present.has(entry.name))
      .map(entry => ({ ...entry, type: mimeTypes[path.extname(entry.name).toLowerCase()] }));
    signature = JSON.stringify(seen);
    // The faces are remembered with the folder's file list, so an unchanged
    // folder is not read again at the next launch.
    if (checkFile) {
      try {
        const saved = JSON.parse(await fs.readFile(checkFile, 'utf8'));
        if (saved.version === 2 && saved.signature === signature && Array.isArray(saved.faces) && Array.isArray(saved.accepted)) {
          const accepted = new Set(saved.accepted);
          verifiedFaces = saved.faces.filter(face => accepted.has(face.id));
          return saved.faces;
        }
      } catch { /* first launch, or the folder changed */ }
    }
    const faces = [], statics = new Set(), instances = [];
    for (const [fileIndex, entry] of files.entries()) {
      try {
        const bytes = await fs.readFile(entry.file);
        const metadata = await parse(bytes) ?? [{ family: path.basename(entry.name, path.extname(entry.name)), subfamily: '', axes: [] }];
        const url = `${scheme}://session/${fileIndex}`;
        for (const [index, face] of metadata.entries()) {
          for (const desc of wordFaces(face)) {
            const item = { family: desc.family, index, weight: desc.weight, style: desc.style, url };
            if (desc.stretch) item.stretch = desc.stretch;
            // A named instance of a variable font gives way to a static
            // file of the same face (EB Garamond\static, for example).
            if (desc.instance) { item.instance = true; instances.push(item); }
            else { statics.add(desc.family.toLowerCase() + '|' + desc.style); faces.push(item); }
          }
        }
      } catch { /* skip unreadable files */ }
    }
    for (const item of instances) if (!statics.has(item.family.toLowerCase() + '|' + item.style)) faces.push(item);
    faces.forEach((face, id) => { face.id = id; });
    return faces;
  }

  // The embeddable copy of one face, built once per session.
  function embeddable(face) {
    const key = face.url + '#' + face.index;
    if (!exported.has(key)) {
      exported.set(key, bytesOf(Number(face.url.split('/').pop())).then(bytes => bytes && exportFace(bytes, face.index)));
    }
    return exported.get(key);
  }

  ipcMain.handle('fonts:list', async () => {
    if (fontSource() === 'installed') return { installed: await installedFonts() };
    // Built-in only: the menu falls back to serif, sans serif and monospace.
    if (fontSource() === 'builtin') return { installed: [] };
    // Store the pending promise as well, so simultaneous windows share a scan.
    const faces = await (catalogPromise ??= readCatalog());
    return { faces: verifiedFaces ?? faces, verified: verifiedFaces !== undefined };
  });
  ipcMain.handle('fonts:export', async (_event,families) => {
    if(!Array.isArray(families) || fontSource() !== 'portable')return [];
    const wanted=new Map(families.filter(x=>typeof x==='string').map(x=>[x.toLowerCase(),x]));
    const faces=verifiedFaces ?? await (catalogPromise ??= readCatalog()), result=[];
    for(const f of faces){
      // A named instance would embed the whole variable font under another
      // name, so only real faces are embedded.
      const family=wanted.get(f.family.toLowerCase());if(!family||f.instance)continue;
      const output=await embeddable(f);
      if(output)result.push({...output,family,style:f.style,weight:f.weight});
    }
    return result;
  });
  ipcMain.handle('fonts:verified', async (_event, ids) => {
    if (verifiedFaces || !catalogPromise || !Array.isArray(ids)) return;
    const accepted = new Set(ids);
    verifiedFaces = (await catalogPromise).filter(face => accepted.has(face.id));
    if (checkFile) {
      const data = JSON.stringify({ version: 2, signature, faces: await catalogPromise, accepted: verifiedFaces.map(face => face.id) });
      await fs.writeFile(checkFile + '.tmp', data).then(() => fs.rename(checkFile + '.tmp', checkFile)).catch(() => {});
    }
  });

  // A numeric ID only identifies a buffer from this session's scan. Request
  // paths are never turned into filenames, and a new session gets fresh bytes.
  protocol.handle(scheme, async (request) => {
    const match = /^firstdraft-font:\/\/session\/(\d+)$/.exec(request.url);
    const file = match && files[Number(match[1])];
    const bytes = file && await bytesOf(Number(match[1]));
    if (!bytes) return new Response(null, { status: 404 });
    return new Response(bytes, { headers: {
      'Content-Type': file.type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store',
    } });
  });
}

module.exports = { registerFontProtocol, initializeFonts };
