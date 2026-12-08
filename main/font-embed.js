// Materialize independently usable SFNT faces from the already cached font file.
const { inflateSync } = require('node:zlib');
const tag = (b, p) => b.toString('latin1', p, p + 4);
const aligned = (n) => (n + 3) & ~3;
function buildFace(flavor, tables) {
  const os = tables.find((t) => t.name === 'OS/2')?.data;
  if (!os || os.length < 10) return null;
  const permissions = os.readUInt16BE(8);
  // An editable document requires installable or editable embedding. Include the whole font.
  if (permissions & 0x0200 || ((permissions & 14) !== 0 && !(permissions & 8))) return null;
  const n = tables.length,
    dir = 12 + n * 16,
    power = 2 ** Math.floor(Math.log2(n));
  const out = Buffer.alloc(dir + tables.reduce((s, t) => s + aligned(t.data.length), 0));
  out.writeUInt32BE(flavor, 0);
  out.writeUInt16BE(n, 4);
  out.writeUInt16BE(power * 16, 6);
  out.writeUInt16BE(Math.log2(power), 8);
  out.writeUInt16BE((n - power) * 16, 10);
  let offset = dir,
    head;
  for (const [i, t] of tables.entries()) {
    const entry = 12 + i * 16;
    out.write(t.name, entry, 4, 'latin1');
    t.data.copy(out, offset);
    if (t.name === 'head') {
      if (t.data.length < 12) return null;
      head = offset;
      out.writeUInt32BE(0, offset + 8);
    }
    let checksum = 0;
    for (let p = offset; p < offset + aligned(t.data.length); p += 4)
      checksum = (checksum + out.readUInt32BE(p)) >>> 0;
    out.writeUInt32BE(checksum, entry + 4);
    out.writeUInt32BE(offset, entry + 8);
    out.writeUInt32BE(t.data.length, entry + 12);
    offset += aligned(t.data.length);
  }
  if (head === undefined) return null;
  let sum = 0;
  for (let p = 0; p < out.length; p += 4) sum = (sum + out.readUInt32BE(p)) >>> 0;
  out.writeUInt32BE((0xb1b0afba - sum) >>> 0, head + 8);
  return { ext: flavor === 0x4f54544f ? 'otf' : 'ttf', bytes: out };
}
async function exportFace(bytes, index = 0) {
  let b = bytes;
  try {
    if (tag(b, 0) === 'wOF2') b = Buffer.from(await require('wawoff2/decompress')(b));
    const t = [],
      woff = tag(b, 0) === 'wOFF',
      offset = tag(b, 0) === 'ttcf' ? b.readUInt32BE(12 + index * 4) : 0;
    const n = b.readUInt16BE(woff ? 12 : offset + 4);
    if (!n || n > 4096) return null;
    for (let i = 0; i < n; i++) {
      const r = woff ? 44 + i * 20 : offset + 12 + i * 16,
        start = b.readUInt32BE(r + (woff ? 4 : 8)),
        len = b.readUInt32BE(r + (woff ? 8 : 12));
      if (start + len > b.length) return null;
      let data = b.subarray(start, start + len);
      if (woff && len !== b.readUInt32BE(r + 12))
        data = inflateSync(data, { maxOutputLength: b.readUInt32BE(r + 12) });
      t.push({ name: tag(b, r), data });
    }
    return buildFace(b.readUInt32BE(woff ? 4 : offset), t);
  } catch {
    return null;
  }
}
module.exports = { exportFace };
