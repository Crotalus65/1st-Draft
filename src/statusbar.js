// The status bar (word count, transient messages, file location) and
// document zoom (spec §4.4).
// Document-only zoom: only the text scales (CSS `zoom` on the editable
// element); the toolbar and status bar stay put. Ctrl+wheel, Ctrl+=,
// Ctrl+-, Ctrl+0 to reset. The zoom a window last used is remembered
// (3.11.0): `rememberZoom` is told of each change once it has settled, and
// new windows and the next session start from it. It used to be 100% at
// every launch and in every new window.
export function attachStatusbar(editor, endnotes, state, { rememberZoom = () => {} } = {}) {
  const ZOOM = { min: 0.5, max: 4, step: 0.1 };
  let zoomFactor = 1;

  const statusText = document.getElementById('fd-status-text');
  const zoomReset = document.getElementById('fd-zoom-reset');
  const zoomDown = document.getElementById('fd-zoom-down');
  const zoomUp = document.getElementById('fd-zoom-up');

  // Counted once per document version: caret moves and selections reuse it.
  const countWords = text => { let n = 0; const re = /\S+/g; while (re.exec(text)) n++; return n; };
  let counted = { doc: null, words: 0 };
  function wordCount() {
    const doc = editor.view.state.doc;
    if (counted.doc !== doc) counted = { doc, words: countWords(editor.getText()) };
    return counted.words;
  }

  // Words in the current selection (0 when the selection is collapsed), for
  // the status bar's "X of Y words" form (spec §4.12.6).
  function selectionWordCount() {
    const { from, to, empty } = editor.view.state.selection;
    if (empty) return 0;
    return countWords(editor.view.state.doc.textBetween(from, to, ' ', ' '));
  }

  // Transient status-bar messages (§4.13.2): Apply Smart Typography reports
  // its change count here. While a flash is up, the debounced word-count
  // updates leave it alone; it reverts to "N words | Z%" by itself.
  let flashUntil = 0;
  let flashTimer = null;
  function flashStatus(message) {
    flashUntil = Date.now() + 3000;
    statusText.dataset.flash = '';
    statusText.textContent = message;
    statusText.title = message;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      if (Date.now() >= flashUntil) updateStatusbar();
    }, 3050);
  }

  const indicator = document.getElementById('fd-save-state');
  function updateSaveState() {
    const status = state.dirty ? 'unsaved' : state.path ? 'saved' : 'neutral';
    const label = status === 'unsaved' ? 'Unsaved changes' : status === 'saved' ? 'All changes saved'
      : state.importedFrom ? 'Unchanged copy. Save to create an ODT file.' : 'New document. No changes yet.';
    indicator.dataset.state = status;
    indicator.title = label;
    indicator.setAttribute('aria-label', label);
  }
  function updateLocation() {
    const element=document.getElementById('fd-file-location');
    const name=state.path || state.importedFrom || 'Untitled';
    element.textContent = name;
    element.title = name;
    updateSaveState();
  }
  function updateStatusbar() {
    if (Date.now() < flashUntil) return;
    delete statusText.dataset.flash;
    statusText.removeAttribute('title');
    const words = wordCount();
    const noun = words === 1 ? 'word' : 'words';
    const sel = selectionWordCount();
    statusText.textContent = sel > 0 ? `${sel} of ${words} ${noun}` : `${words} ${noun}`;
  }

  // `remember: false` is for the zoom a window starts with.
  let zoomTimer = null;
  function applyZoom(factor, { remember = true } = {}) {
    if (!Number.isFinite(factor)) return;
    const before = zoomFactor;
    zoomFactor = Math.min(ZOOM.max, Math.max(ZOOM.min, Math.round(factor * 100) / 100));
    if (remember && zoomFactor !== before) {
      clearTimeout(zoomTimer);
      zoomTimer = setTimeout(() => rememberZoom(zoomFactor), 400);
    }
    // Zoom the editable element only — never the toolbar or status bar.
    editor.view.dom.style.zoom = String(zoomFactor);
    // The fold triangles beside headings keep their size at any zoom.
    editor.view.dom.style.setProperty('--fd-zoom', String(zoomFactor));
    endnotes.section.style.zoom = endnotes.footnotes.style.zoom = String(zoomFactor);
    const percent = Math.round(zoomFactor * 100) + '%';
    zoomReset.textContent = percent;
    // Grayed out with aria-disabled, not disabled: a click on a disabled
    // button takes the cursor out of the text (3.11.0).
    zoomDown.setAttribute('aria-disabled', String(zoomFactor <= ZOOM.min));
    zoomUp.setAttribute('aria-disabled', String(zoomFactor >= ZOOM.max));
    zoomReset.setAttribute('aria-label', 'Zoom ' + percent + '. Reset zoom to 100%.');
  }

  // A mouse click anywhere on the status bar leaves the caret or selection
  // in the current editing surface: on its buttons, and from 3.11.0 on the
  // word count, the file path and the space between. Keyboard users can
  // still Tab to a button and activate it with Space or Enter.
  document.getElementById('statusbar').addEventListener('mousedown', event => event.preventDefault());
  zoomDown.addEventListener('click', () => applyZoom(zoomFactor - ZOOM.step));
  zoomUp.addEventListener('click', () => applyZoom(zoomFactor + ZOOM.step));
  zoomReset.addEventListener('click', () => applyZoom(1));

  // Ctrl + mouse wheel, anywhere in the window.
  document.addEventListener('wheel', (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    applyZoom(zoomFactor + (event.deltaY < 0 ? ZOOM.step : -ZOOM.step));
  }, { passive: false });

  // Ctrl+= (in), Ctrl+- (out), Ctrl+0 (reset). No conflicts with stilo's
  // keymap (verified: stilo binds neither Mod-=, Mod-- nor Mod-0).
  document.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    if (event.key === '=' || event.key === '+') { event.preventDefault(); applyZoom(zoomFactor + ZOOM.step); }
    else if (event.key === '-') { event.preventDefault(); applyZoom(zoomFactor - ZOOM.step); }
    else if (event.key === '0') { event.preventDefault(); applyZoom(1); }
  });

  let statusTimer = null;
  editor.on('input', () => {
    clearTimeout(statusTimer);
    statusTimer = setTimeout(updateStatusbar, 200);
  });
  // Selection changes don't fire `input` (the document didn't change), so the
  // "X of Y words" form needs stilo's own selection event (spec §4.12.6).
  let selTimer = null;
  editor.on('selectionchange', () => {
    clearTimeout(selTimer);
    selTimer = setTimeout(updateStatusbar, 80);
  });
  updateLocation();
  updateStatusbar();

  return { updateStatusbar, flashStatus, updateLocation, updateSaveState, applyZoom, getZoom: () => zoomFactor };
}
