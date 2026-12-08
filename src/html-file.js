// Standalone HTML documents: export, and reading older HTML drafts.
import endnoteCss from './endnote-print.txt';
// Full text of stilo's content stylesheet (bundled as a string by esbuild).
import contentCss from 'stilo-editor/content.css';
import { exportEndnotes } from './endnote-model.js';
import { storeComments } from './comments.js';
import { restoreDirect } from './named-styles.js';
import { markTextRuns } from './style-runs.js';
import { stylesHeadMarkup } from './styles.js';
import { fontMarkup } from './document-fonts.js';
import { toBase64 } from './base64.js';
import { bridge } from './bridge.js';

// HTML exports are complete, standalone HTML
// documents: stilo's clean body HTML plus the content stylesheet inlined,
// so they render properly in any browser or "finishing app".

export function wrapDocument(editor, bodyHtml, title, includeComments = true) {
  const rows = includeComments ? storeComments(editor.state.doc) : [];
  const review = rows.length ? '<script type="application/json" id="firstdraft-comments">' +
    JSON.stringify(rows).replaceAll('<', '\\u003c') + '</script>' : '';
  const settings = editor.state.doc.attrs.noteSettings;
  const numbering = settings ? '<script type="application/json" id="firstdraft-note-settings">' +
    JSON.stringify(settings).replaceAll('<', '\\u003c') + '</script>' : '';
  bodyHtml=exportEndnotes(bodyHtml,editor.state);
  if (bodyHtml.includes('fd-f-') || bodyHtml.includes('fd-c-')) {
    const template = document.createElement('template');
    template.innerHTML = bodyHtml;
    restoreDirect(template.content);
    markTextRuns(template.content);
    bodyHtml = template.innerHTML;
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="generator" content="1st Draft">
<title>${escapeHtml(title)}</title>
<style>
${contentCss}
${endnoteCss}
.stilo-content { margin: 0; padding: 0.125in; }
</style>
${stylesHeadMarkup()}
${fontMarkup()}
${review}
${numbering}
</head>
<body>
<main class="stilo-content">
${bodyHtml}
</main>
</body>
</html>
`;
}

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Accepts a full HTML document (ours or anyone's) or a bare fragment.
export function unwrapDocument(fileText) {
  try {
    const doc = new DOMParser().parseFromString(fileText, 'text/html');
    const root = doc.querySelector('.stilo-content') || doc.body;
    return root ? root.innerHTML : fileText;
  } catch {
    return fileText;
  }
}

// Relative pictures are read through the main process and embedded.
export async function embedRelativePictures(html) {
  if (!/<img[\s>]/i.test(html)) return html;
  const parsed = new DOMParser().parseFromString(html,'text/html');
  const sources = new Map();
  for (const img of parsed.querySelectorAll('img[src]')) {
    const src = img.getAttribute('src');
    if (!src || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(src)) continue;
    if (!sources.has(src)) sources.set(src,bridge.exportImage(src));
    const asset = await sources.get(src);
    if (asset?.bytes) img.setAttribute('src','data:'+asset.type+';base64,'+toBase64(new Uint8Array(asset.bytes)));
    else if (asset?.url) img.setAttribute('src',asset.url);
  }
  return '<!DOCTYPE html>\n'+parsed.documentElement.outerHTML;
}
