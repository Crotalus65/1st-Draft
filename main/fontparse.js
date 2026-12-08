// 1st Draft — font identity parser (spec §4.7).
//
// Reads just enough of a font file to learn its family and face, so the
// Fonts folder is grouped the way Word groups fonts: the four classic faces
// (Regular, Italic, Bold, Bold Italic) collapse into one family, and every
// other weight or width (Light, Condensed, Black…) is a family of its own,
// such as "Crimson Pro Black". A static font's own name table says this
// (nameID 1 = legacy family, nameID 2 = legacy subfamily). A variable font
// is one family for its whole weight range, plus one entry for each of its
// named instances outside the classic four (3.7.3).
//
// TTF, OTF and TTC are read directly; WOFF tables are inflated with zlib.
// WOFF2 is unpacked by the caller (main/fonts.js) before parsing.
//
// parseFontFile(buffer) -> [{ family, subfamily, bold, italic, axes,
// instances }] (one entry per face, several for TTC collections), or null.
// wordFaces(face) -> the menu families and CSS face descriptors.

const zlib = require('node:zlib');

function tag(buf, off) {
  return buf.toString('latin1', off, off + 4);
}

// Decode a name-table string. Windows/Unicode platforms are UTF-16BE;
// Macintosh roman is latin1 (good enough for font names).
function decodeName(buf, platformID, off, length) {
  const raw = buf.subarray(off, off + length);
  if (platformID === 0 || platformID === 3) {
    let s = '';
    for (let i = 0; i + 1 < raw.length; i += 2) s += String.fromCharCode(raw.readUInt16BE(i));
    return s;
  }
  return raw.toString('latin1');
}

// Every name in a name table, preferring Windows English records, then any
// Windows record, then anything. Name record layout (12 bytes each):
// platformID@0, encodingID@2, languageID@4, nameID@6, length@8, offset@10.
function readNames(buf) {
  if (!buf || buf.length < 6) return null;
  const count = buf.readUInt16BE(2);
  const stringBase = buf.readUInt16BE(4);
  const wanted = new Map(); // nameID -> { score, value }
  for (let i = 0; i < count; i++) {
    const rec = 6 + i * 12;
    if (rec + 12 > buf.length) break;
    const platformID = buf.readUInt16BE(rec);
    const languageID = buf.readUInt16BE(rec + 4);
    const nameID = buf.readUInt16BE(rec + 6);
    const valueLength = buf.readUInt16BE(rec + 8);
    const valueOffset = stringBase + buf.readUInt16BE(rec + 10);
    if (valueOffset + valueLength > buf.length) continue;
    const value = decodeName(buf, platformID, valueOffset, valueLength).replace(/\0/g, '').trim();
    if (!value) continue;
    const score = (platformID === 3 ? (languageID === 0x409 ? 3 : 2) : platformID === 1 ? 1 : 0);
    const prev = wanted.get(nameID);
    if (!prev || score > prev.score) wanted.set(nameID, { score, value });
  }
  return id => wanted.get(id)?.value || '';
}

// fvar: the axes (tag, min, default, max) and the named instances.
function readFvar(buf, name) {
  if (!buf || buf.length < 16) return { axes: [], instances: [] };
  const fixed = off => buf.readInt32BE(off) / 65536;
  const axesOffset = buf.readUInt16BE(4), axisCount = buf.readUInt16BE(8), axisSize = buf.readUInt16BE(10);
  const instanceCount = buf.readUInt16BE(12), instanceSize = buf.readUInt16BE(14);
  const axes = [], instances = [];
  for (let i = 0; i < axisCount; i++) {
    const off = axesOffset + i * axisSize;
    if (off + 20 > buf.length) break;
    axes.push({ tag: tag(buf, off), min: fixed(off + 4), def: fixed(off + 8), max: fixed(off + 12) });
  }
  const base = axesOffset + axisCount * axisSize;
  for (let i = 0; i < instanceCount; i++) {
    const off = base + i * instanceSize;
    if (off + 4 + axes.length * 4 > buf.length) break;
    const coords = {};
    axes.forEach((axis, a) => { coords[axis.tag] = fixed(off + 4 + a * 4); });
    const label = name(buf.readUInt16BE(off));
    if (label) instances.push({ name: label, coords });
  }
  return { axes, instances };
}

// One face from its tables. fsSelection (OS/2) bit 0 = italic, bit 5 =
// bold, a backstop when the subfamily says nothing.
function faceFromTables(get) {
  const name = readNames(get('name'));
  if (!name) return null;
  const family = name(1);
  if (!family) return null;
  const subfamily = name(2);
  const os2 = get('OS/2');
  const fsSel = os2 && os2.length >= 64 ? os2.readUInt16BE(62) : 0;
  const sub = subfamily.toLowerCase();
  const { axes, instances } = readFvar(get('fvar'), name);
  return {
    family, subfamily, typographicFamily: name(16) || family,
    bold: /\bbold\b/.test(sub) || (fsSel & 0x20) !== 0,
    italic: /italic|oblique/.test(sub) || (fsSel & 0x01) !== 0,
    axes, instances,
  };
}

function sfntTables(buf, fontOff) {
  const tables = new Map();
  if (fontOff + 12 > buf.length) return tables;
  const numTables = buf.readUInt16BE(fontOff + 4);
  for (let i = 0; i < numTables; i++) {
    const rec = fontOff + 12 + i * 16;
    if (rec + 16 > buf.length) break;
    const off = buf.readUInt32BE(rec + 8), len = buf.readUInt32BE(rec + 12);
    if (off + len <= buf.length) tables.set(tag(buf, rec), buf.subarray(off, off + len));
  }
  return tables;
}

// WOFF: the same sfnt tables, each zlib-compressed when that is smaller.
function woffTables(buf) {
  const tables = new Map();
  if (buf.length < 44) return tables;
  const numTables = buf.readUInt16BE(12);
  for (let i = 0; i < numTables; i++) {
    const rec = 44 + i * 20;
    if (rec + 20 > buf.length) break;
    const t = tag(buf, rec);
    if (t !== 'name' && t !== 'OS/2' && t !== 'fvar') continue; // glyph data is not needed for the menu
    const off = buf.readUInt32BE(rec + 4);
    const compLen = buf.readUInt32BE(rec + 8);
    const origLen = buf.readUInt32BE(rec + 12);
    if (off + compLen > buf.length) continue;
    try {
      tables.set(t, compLen === origLen ? buf.subarray(off, off + compLen) : zlib.inflateSync(buf.subarray(off, off + compLen)));
    } catch { /* skip this table */ }
  }
  return tables;
}

function parseFontFile(buf) {
  try {
    const t = tag(buf, 0);
    if (t === 'ttcf') { // TrueType collection: parse every member face
      const numFonts = buf.readUInt32BE(8);
      const faces = [];
      for (let i = 0; i < numFonts; i++) {
        const tables = sfntTables(buf, buf.readUInt32BE(12 + i * 4));
        const face = faceFromTables(x => tables.get(x));
        if (face) faces.push(face);
      }
      return faces.length > 0 ? faces : null;
    }
    if (t === 'wOF2') return null; // unpacked by the caller
    const tables = t === 'wOFF' ? woffTables(buf) : sfntTables(buf, 0);
    const face = faceFromTables(x => tables.get(x));
    return face ? [face] : null;
  } catch {
    return null;
  }
}

// The classic four faces share a family; anything else is its own family.
const CLASSIC = /^(regular|normal|roman|book|plain|)$/i;
const STYLE_WORDS = /\b(italic|oblique)\b/gi;
function rest(subfamily) {
  return subfamily.replace(STYLE_WORDS, ' ').replace(/\s+/g, ' ').trim();
}
const num = n => String(Math.round(n * 100) / 100);

// The faces to register for one parsed face: [{ family, weight, style,
// stretch?, instance? }]. weight and stretch are CSS descriptors; a range
// such as "200 900" lets one variable font draw every weight.
function wordFaces(face) {
  const style = face.italic ? 'italic' : 'normal';
  const wght = face.axes?.find(a => a.tag === 'wght'), wdth = face.axes?.find(a => a.tag === 'wdth');
  // A static file: Windows and Word list it under its legacy family name,
  // which the font itself splits off for weights such as Black.
  if (!wght && !wdth) return [{ family: face.family, weight: face.bold ? '700' : '400', style }];
  const family = face.typographicFamily || face.family;
  const out = [{
    family, style,
    weight: wght ? `${num(wght.min)} ${num(wght.max)}` : '400',
    ...(wdth && { stretch: `${num(wdth.min)}% ${num(wdth.max)}%` }),
  }];
  const seen = new Set([family.toLowerCase()]);
  for (const instance of face.instances || []) {
    const other = rest(instance.name);
    if (CLASSIC.test(other) || /^bold$/i.test(other)) continue;
    const name = family + ' ' + other;
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({
      family: name, style, instance: true,
      weight: num(instance.coords.wght ?? wght?.def ?? 400),
      ...(wdth && { stretch: num(instance.coords.wdth ?? wdth.def) + '%' }),
    });
  }
  return out;
}

module.exports = { parseFontFile, wordFaces };
