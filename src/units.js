// Lengths in points, from CSS and ODF values (12pt body text by default).
const UNITS = { pt: 1, pc: 12, in: 72, cm: 72 / 2.54, mm: 72 / 25.4, px: 0.75, rem: 12 };
export function pt(value, relative = 12) {
  const m = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(pt|pc|in|cm|mm|px|%|em|rem)?$/i.exec(String(value ?? '').trim());
  if (!m) return undefined;
  const unit = m[2]?.toLowerCase();
  const scale = unit === '%' ? relative / 100 : unit === 'em' ? relative : UNITS[unit] ?? 1;
  return Number(m[1]) * scale;
}
