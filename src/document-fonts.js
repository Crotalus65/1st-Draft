// Only carry embedded TrueType/OpenType faces. Native files store inert font data
// and regenerate their CSS from validated names, formats and bytes.
import { cleanProps } from './style-catalog.js';
import { fromBase64 } from './base64.js';
let current = [];
export function embeddedFonts() { return current; }
export function documentFamilies() {
  return [...new Set(current.map((f) => f.family))];
}
function valid(f) {
  return (
    f &&
    typeof f.family === 'string' &&
    !!cleanProps({ fontFamily: f.family }).fontFamily &&
    ['ttf', 'otf'].includes(f.ext) &&
    ['400', '700'].includes(f.weight) &&
    ['normal', 'italic'].includes(f.style) &&
    typeof f.data === 'string' &&
    /^(AAEAAA|T1RUTw|dHJ1ZQ)/.test(f.data) &&
    /^[\w+/]+=*$/.test(f.data)
  );
}
const escapedFamily = (s) => s.replace(/[\\"]/g, '\\$&');
function css(faces) {
  return faces
    .map(
      (f) =>
        '@font-face{font-family:"' +
        escapedFamily(f.family) +
        '";font-style:' +
        f.style +
        ';font-weight:' +
        f.weight +
        ';src:url("data:font/' +
        f.ext +
        ';base64,' +
        f.data +
        '")}',
    )
    .join('\n');
}
export function setDocumentFonts(faces) {
  current = (faces || []).filter(valid);
  let node = document.getElementById('fd-loaded-fonts');
  if (!node) {
    node = document.createElement('style');
    node.id = 'fd-loaded-fonts';
    document.head.append(node);
  }
  node.textContent = css(current);
}
export function fontMarkup() {
  if (!current.length) return '';
  return '<style id="firstdraft-embedded-fonts">' + css(current) + '</style>';
}
export function readDocumentFonts(doc) {
  const css = doc.getElementById('firstdraft-embedded-fonts')?.textContent || '';
  return Array.from(
    css.matchAll(
      /@font-face\{font-family:"((?:\\.|[^"\\])*)";font-style:(normal|italic);font-weight:(400|700);src:url\("data:font\/(ttf|otf);base64,([A-Za-z0-9+/=]+)"\)\}/g,
    ),
    ([, family, style, weight, ext, data]) => ({
      family: family.replace(/\\(.)/g, '$1'),
      style,
      weight,
      ext,
      data,
    }),
  ).filter(valid);
}
export async function fontsForExport(names, fromFolder) {
  const wanted = new Set(names),
    bundled = current.filter((f) => wanted.has(f.family));
  const records = bundled.map(({ data, ...f }) => ({
    ...f,
    bytes: fromBase64(data),
  }));
  const folder = await fromFolder(names);
  return [
    ...records,
    ...(folder || []).filter(
      (f) => !bundled.some((b) => f.family === b.family && f.style === b.style && f.weight === b.weight),
    ),
  ];
}
