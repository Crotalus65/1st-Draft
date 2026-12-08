// Turn Markdown structure into editable document-local styles that travel with the ODT.
import { Marked } from 'marked';
import { getBase, headingScales, normalize } from './style-catalog.js';

const parser = new Marked({
  gfm: true,
  async: false,
  renderer: {
    html({text}) {
      return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    },
  },
});

function prepareTasks(root) {
  // A Markdown list can alternate between ordinary and checkbox items. Stilo
  // represents each contiguous run as a list of the corresponding type.
  for (const list of [...root.querySelectorAll('ul, ol')].reverse()) {
    const rows = [...list.children];
    const boxes = rows.map(li => li.querySelector(
      ':scope > input[type=checkbox]:first-child, :scope > p:first-child > input[type=checkbox]:first-child'
    ));
    if (!boxes.some(Boolean)) continue;
    let run, wasTask;
    rows.forEach((li, i) => {
      const box = boxes[i];
      const task = Boolean(box);
      if (!run || task !== wasTask) {
        wasTask = task;
        run = list.ownerDocument.createElement(task ? 'ul' : list.localName);
        if (task) run.dataset.type = 'taskList';
        else if (list.localName === 'ol') run.start = list.start + i;
        list.before(run);
      }
      if (box) {
        li.dataset.type = 'taskItem';
        li.dataset.checked = String(box.hasAttribute('checked'));
        const next = box.nextSibling;
        if (next?.nodeType === Node.TEXT_NODE) next.textContent = next.textContent.replace(/^ /, '');
        box.remove();
      }
      run.append(li);
    });
    list.remove();
  }
}

// The same Markdown reading for Open and Paste as Markdown: raw HTML stays
// literal text and checkbox items become task lists.
function parseMarkdown(text) {
  const html = parser.parse(String(text).replace(/^\uFEFF/, ''));
  return new DOMParser().parseFromString(html, 'text/html').body;
}
export function markdownToHtml(text) {
  const body = parseMarkdown(text);
  prepareTasks(body);
  return body.innerHTML;
}

export function importMarkdown(text) {
  const body = parseMarkdown(text);
  const manifest = structuredClone(getBase());
  const bodyProps = manifest.styles.body.props;
  function define(id, name, props, kind = 'paragraph') {
    manifest.styles[id] = {name, kind, role: id, props: kind === 'paragraph' ? {...bodyProps, ...props} : props};
    manifest.defaults[id] = id;
  }
  headingScales.forEach((scale, i) => {
    const level = i + 1, id = 'h' + level;
    const headings = body.querySelectorAll(id);
    if (!headings.length) return;
    define(id, 'Heading ' + level, {
      bold: true, fontSizePt: Math.round(bodyProps.fontSizePt * scale * 100) / 100,
      spaceBeforeEm: 0.6, spaceAfterEm: 0.25,
    });
    for (const heading of headings) heading.dataset.type = 'fd-p-' + id;
  });
  // Block Quote and Code Block are among the styles of every new document
  // (1.0.0; this file used to define them when a quotation or code occurred).
  for (const p of body.querySelectorAll('blockquote > p')) p.dataset.type = 'fd-p-quote';
  for (const pre of body.querySelectorAll('pre')) {
    pre.dataset.type = 'fd-p-codeBlock';
    const code = pre.firstElementChild;
    if (code?.localName === 'code') code.textContent = code.textContent.replace(/\n$/, '');
  }
  // Inline Code is as it has been: a character style that looks the same in
  // every paragraph.
  if (body.querySelector(':not(pre) > code'))
    define('inlineCode', 'Inline Code', {fontFamily: 'Consolas, monospace', fontSizePt: 11, background: '#f1f3f5'}, 'character');
  prepareTasks(body);
  return {html: body.innerHTML, styles: normalize(manifest)};
}
