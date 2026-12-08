// Make authored ink and fills legible on dark paper while retaining their hue.
// The source colors remain in the editor model, clipboard, and exported files.
export function darkDraftColor(color, fill = false) {
  return `oklch(from ${color} ${fill ? 'min(l, .42)' : 'max(l, .8)'} c h / alpha)`;
}

// Direct formatting from the editor and imported notes uses inline styles.
// Override each distinct style in a screen-only sheet, without touching the
// editable DOM (which ProseMirror also watches for changes).
export function watchDraftColors() {
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const sheet = new CSSStyleSheet({ media: 'screen' });
  document.adoptedStyleSheets.push(sheet);
  const roots = [document.getElementById('editor-scroll'), document.querySelector('#fd-note-panel .fd-endnote-text')];
  const known = new Set();

  function add(element) {
    const style = element.style;
    if (!style || (!style.color && !style.backgroundColor)) return;
    const attribute = element.getAttribute('style');
    if (known.has(attribute)) return;
    known.add(attribute);
    const ink = style.color ? 'color:' + darkDraftColor(style.color) + ' !important;' : '';
    const fill = style.backgroundColor ? 'background-color:' + darkDraftColor(style.backgroundColor, true) + ' !important;' : '';
    const selector = ':is(.stilo-content, .fd-endnote-text) [style="' + CSS.escape(attribute) + '"]';
    sheet.insertRule(selector + '{' + ink + fill + '}', sheet.cssRules.length);
  }

  function scan(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    add(node);
    for (const element of node.querySelectorAll('[style]')) add(element);
  }
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') add(record.target);
      else for (const node of record.addedNodes) scan(node);
    }
  });
  function sync() {
    observer.disconnect();
    sheet.replaceSync('');
    known.clear();
    const preview = document.documentElement.dataset.previewMode;
    if (preview ? preview !== 'dark' : !dark.matches) return;
    for (const root of roots) {
      scan(root);
      observer.observe(root, { subtree: true, childList: true, attributeFilter: ['style'] });
    }
  }
  dark.addEventListener('change', sync);
  window.addEventListener('fd-preview-mode', sync);
  sync();
}
