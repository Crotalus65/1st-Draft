// The glyphs are local copies of Microsoft's Fluent UI System Icons (Regular).
// Stilo keeps ownership of commands, shortcuts, selection state and menus.
import { DEFAULT_ITEMS, en } from 'stilo-editor/ui';
import { effectActive } from './text-effects.js';
import { effectKeys } from './style-catalog.js';
import glyphs from './fluent-icons.json';

// The editor's own names for two commands differed from the names the menus,
// the Control Panel and Customize Toolbar use for the same commands (3.11.0).
export const MESSAGES = { ...en, 'toolbar.find': 'Find and Replace', 'toolbar.characters': 'Special character' };
// Two of its shortcut hints were wrong here. Ctrl+Shift+S is Save As, so
// Strikethrough has no key of its own and shows none. Redo shows the Edit
// menu's Ctrl+Y; Ctrl+Shift+Z still works.
const SHORTCUTS = { strike: undefined, redo: 'Mod-y' };

const SIZES = { small: 16, default: 20, large: 24 };
const GLYPH = {
  footnote: 'text_footnote', endnote: 'document_endnote', comment: 'comment_add', find: 'search', bold: 'text_bold', italic: 'text_italic',
  clearFormatting: 'text_clear_formatting', textColor: 'text_color', highlight: 'highlight',
  lineHeight: 'text_line_spacing', bulletList: 'text_bullet_list_ltr',
  orderedList: 'text_number_list_ltr', taskList: 'task_list_square_ltr', link: 'link',
  horizontalRule: 'subtract', table: 'table', image: 'image', characters: 'omega', formatPainter: 'paint_brush',
  // The Control Panel's extra buttons (3.6.0).
  undo: 'arrow_undo', redo: 'arrow_redo', underline: 'text_underline', strike: 'text_strikethrough',
  superscript: 'text_superscript', subscript: 'text_subscript',
};

function icon(name) {
  return [['use', { href: '#fd-icon-' + name, width: '24', height: '24', fill: 'currentColor', stroke: 'none' }]];
}

export function fluentItem(item) {
  let spec = typeof item === 'string' ? DEFAULT_ITEMS[item] : item;
  if (effectKeys.includes(spec.id)) spec = { ...spec, isActive: ed => effectActive(ed.state, spec.id) };
  if (Object.hasOwn(SHORTCUTS, spec.id)) spec = { ...spec, shortcut: SHORTCUTS[spec.id] };
  if (spec.id === 'textAlign') return {
    ...spec,
    options: spec.options.map(option => ({ ...option, icon: icon('text_align_' + option.id) })),
  };
  return GLYPH[spec.id] ? { ...spec, icon: icon(GLYPH[spec.id]) } : spec;
}

export function setToolbarSize(preference) {
  const host = document.getElementById('toolbar');
  const name = Object.hasOwn(SIZES, preference) ? preference : 'default';
  if (host.dataset.iconSize === name) return;
  const bank = document.getElementById('fd-symbols');
  const symbols = document.createDocumentFragment();
  for (const [id, drawings] of Object.entries(glyphs)) {
    // The smallest Justify drawing provided by Fluent is 20 px.
    const nativeSize = drawings[SIZES[name]] ? SIZES[name] : 20;
    const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'symbol');
    symbol.id = 'fd-icon-' + id;
    symbol.setAttribute('viewBox', `0 0 ${nativeSize} ${nativeSize}`);
    symbol.innerHTML = drawings[nativeSize];
    symbols.append(symbol);
  }
  bank.replaceChildren(symbols);
  host.dataset.iconSize = name;
  reserveStyleWidth(host);
}

// The style picker always has room for "New paragraph style", the default
// name of a new style, so choosing a style does not widen the toolbar and
// push its last icons onto a second row. Long names elide in the closed box.
export const RESERVED_STYLE_NAME = 'New paragraph style';
export function reserveStyleWidth(host) {
  const button = host?.querySelector('[data-item="heading"]');
  const label = button?.querySelector('.stilo-dropdown__value');
  if (!label) return;
  const current = label.textContent;
  // A hidden toolbar is measured as it would show.
  const hidden = host.classList.contains('fd-toolbar-hidden');
  host.classList.remove('fd-toolbar-hidden');
  button.style.minWidth = button.style.maxWidth = '';
  const sample = label.style.cssText;
  label.style.cssText = 'font: 12pt system-ui, sans-serif';
  label.textContent = RESERVED_STYLE_NAME;
  const width = button.getBoundingClientRect().width;
  label.textContent = current;
  label.style.cssText = sample;
  if (hidden) host.classList.add('fd-toolbar-hidden');
  if (width > 0) {
    button.style.minWidth = button.style.maxWidth = Math.ceil(width) + 'px';
    button.style.justifyContent = 'space-between';
  }
}

// Hide Stilo's two stepping buttons while keeping its actual editable size
// field, preset list and validation. Arrow keys in Stilo's own navigation
// skip every hidden control (the stepping buttons, and the toolbar's hidden
// Find, Link and Image buttons, 3.7.0), so Alt+F10 also remembers the
// correct visible item.
export function compactFontSize(host) {
  const bar = host.querySelector('[role="toolbar"]');
  if (!bar) return;
  const input = bar.querySelector('.stilo-font-size__input');
  for (const step of bar.querySelectorAll('.stilo-font-size__decrease, .stilo-font-size__increase')) step.hidden = true;
  const shown = control => !control.hidden && control.getClientRects().length > 0;
  bar.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const control = event.target.closest('[data-item]');
    if (!control || !shown(control)) return;
    const right = event.key === 'ArrowRight';
    if (input && control === input) {
      const boundary = right ? input.value.length : 0;
      if (input.selectionStart !== boundary || input.selectionEnd !== boundary) return;
    }
    // The next shown control, wrapping round as Stilo does; Stilo moves to
    // it from the control just before it.
    const controls = Array.from(bar.querySelectorAll('[data-item]')), n = controls.length, step = right ? 1 : -1;
    const at = controls.indexOf(control);
    let next = at;
    do next = (next + step + n) % n; while (next !== at && !shown(controls[next]));
    const from = controls[(next - step + n) % n];
    if (from === control) return;
    event.preventDefault();
    event.stopPropagation();
    from.dispatchEvent(new KeyboardEvent('keydown', { key: event.key, bubbles: true, cancelable: true }));
  }, true);
}

// The toolbar can be hidden from the status bar, and Settings puts it above
// or below the text (3.5.10). The choice is shared by every window
// (Data/toolbar.json). Find and Replace still opens on its own.
export const toolbarPlace = () => document.body.dataset.toolbarPlace === 'bottom' ? 'bottom' : 'top';
export const toolbarShown = () => !document.getElementById('toolbar').classList.contains('fd-toolbar-hidden');
export function showToolbar(visible, place = toolbarPlace(), alignment) {
  const host = document.getElementById('toolbar');
  const button = document.getElementById('fd-toolbar-toggle');
  if (alignment) host.dataset.alignment = alignment;
  host.classList.toggle('fd-toolbar-hidden', !visible);
  document.body.dataset.toolbarPlace = place === 'bottom' ? 'bottom' : 'top';
  const label = visible ? 'Hide the toolbar' : 'Show the toolbar';
  button.setAttribute('aria-pressed', String(visible));
  button.setAttribute('aria-label', label);
  button.title = label;
  button.querySelector('use').setAttribute('href', '#fd-icon-panel_' + toolbarPlace() + (visible ? '_contract' : '_expand'));
}

// Measured even while the toolbar is hidden: windows open at its width.
export function toolbarWidth() {
  const host = document.getElementById('toolbar');
  const hidden = host.classList.contains('fd-toolbar-hidden');
  host.classList.remove('fd-toolbar-hidden');
  const bar = document.querySelector('#toolbar [role="toolbar"]');
  const previous = bar.style.cssText;
  bar.style.width = 'max-content';
  bar.style.maxWidth = 'none';
  bar.style.flexWrap = 'nowrap';
  const width = Math.ceil(bar.getBoundingClientRect().width);
  bar.style.cssText = previous;
  if (hidden) host.classList.add('fd-toolbar-hidden');
  return width;
}

// With the toolbar at the bottom every pop-up opens upward (3.7.1). Stilo
// flips a menu only when it can't fit below; this puts any that still
// open downward (or past the top) above the toolbar, and shortens a menu
// taller than the room above it.
export function keepPopupsAbove(host = document.getElementById('toolbar')) {
  const fix = () => {
    if (document.body.dataset.toolbarPlace !== 'bottom') return;
    const bar = host.getBoundingClientRect();
    if (!bar.height) return;
    for (const pop of host.querySelectorAll('.stilo-popover:not([hidden])')) {
      if (pop.closest('.stilo-find-bar')) continue;
      const room = Math.max(120, bar.top - 12);
      const scroller = pop.matches('.stilo-dropdown__menu, .stilo-font-size__list') ? pop : null;
      if (scroller && pop.getBoundingClientRect().height > room && scroller.style.maxHeight !== room + 'px') {
        scroller.style.maxHeight = room + 'px';
        scroller.style.overflowY = 'auto';
      }
      const box = pop.getBoundingClientRect();
      if (!box.height || (box.bottom <= bar.top + 1 && box.top >= 0)) continue;
      const top = parseFloat(pop.style.top) || 0;
      pop.style.top = Math.round(top + (bar.top - 4 - box.height) - box.top) + 'px';
    }
  };
  new MutationObserver(() => requestAnimationFrame(fix))
    .observe(host, { subtree: true, attributes: true, attributeFilter: ['style', 'hidden'] });
}
