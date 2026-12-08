// The side panel on the right of the document: a thin strip with a button
// opens and closes it, the strip's edge resizes it, and icons across the top
// switch between its views in display order. A view with nothing to show
// is grayed out. New windows restore the last panel from Data/toolbar.json.
const MIN_WIDTH = 200, MAX_WIDTH = 640;

export function attachSidePanel({ views, remember = () => {} }) {
  const panel = document.getElementById('fd-side-panel');
  const strip = document.getElementById('fd-panel-strip');
  const toggle = document.getElementById('fd-panel-toggle');
  const tabs = new Map([...panel.querySelectorAll('[role="tab"]')].map(tab => [tab.dataset.view, tab]));
  const sections = new Map([...panel.querySelectorAll('.fd-panel-view')].map(section => [section.dataset.view, section]));
  let current = 'control', width = 280, paragraphs = true, closed = [];

  const isOpen = (view) => !panel.hidden && (!view || view === current);
  const save = () => remember({ open: !panel.hidden, view: current, width, paragraphs, closed });

  function setWidth(value) {
    const room = Math.max(MIN_WIDTH, window.innerWidth - 320);
    width = Math.round(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, room, value)));
    panel.style.width = width + 'px';
  }
  function paintToggle() {
    const open = !panel.hidden;
    const label = open ? 'Hide the side panel' : 'Show the side panel';
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    strip.classList.toggle('fd-panel-open', open);
  }
  // Grays out the views with nothing in them. The view showing stays usable.
  function refreshTabs() {
    for (const [view, tab] of tabs) {
      const empty = views[view]?.isEmpty?.() ?? false;
      const selected = isOpen() && view === current;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = view === current ? 0 : -1;
      tab.toggleAttribute('data-empty', empty && view !== current);
      tab.setAttribute('aria-disabled', String(empty && view !== current));
    }
  }
  function showView(view, focus) {
    current = view;
    for (const [name, section] of sections) section.hidden = panel.hidden || name !== view;
    refreshTabs();
    for (const name of tabs.keys()) if (name !== view) views[name]?.hidden?.();
    if (!panel.hidden) views[view]?.shown?.(focus);
  }
  function open(view = current, { focus = true } = {}) {
    if (!tabs.has(view)) view = current;
    const wasOpen = !panel.hidden;
    panel.hidden = false;
    paintToggle();
    if (!wasOpen) setWidth(width);
    showView(view, focus);
    save();
  }
  function close() {
    if (panel.hidden) return;
    panel.hidden = true;
    paintToggle();
    showView(current, false);
    save();
  }
  // Notes > Show Comments: open on that view, or close if it is showing.
  function toggleView(view) {
    if (isOpen(view)) close(); else open(view);
  }

  for (const button of panel.querySelectorAll('.fd-panel-view [data-close]'))
    button.addEventListener('click', () => close());
  // A click on the panel that is not on something to type in or to choose
  // leaves the caret in the text (3.11.0): a view's title, a label, the
  // space between boxes. The panel's buttons and fields see to themselves.
  panel.addEventListener('mousedown', event => {
    if (!event.target.closest('button, input, select, textarea, a[href], [contenteditable="true"], [tabindex], .stilo-popover')) event.preventDefault();
  });
  toggle.addEventListener('mousedown', event => event.preventDefault());
  toggle.addEventListener('click', () => { if (panel.hidden) open(current, { focus: false }); else close(); });
  for (const [view, tab] of tabs) {
    tab.addEventListener('mousedown', event => event.preventDefault());
    tab.addEventListener('click', () => {
      if (tab.getAttribute('aria-disabled') === 'true') return;
      open(view);
    });
  }
  panel.querySelector('[role="tablist"]').addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const list = [...tabs.values()].filter(tab => tab.getAttribute('aria-disabled') !== 'true');
    const at = list.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1
      : (at + (event.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length;
    event.preventDefault();
    list[next]?.focus();
    list[next]?.click();
  });

  // Dragging the strip resizes the open panel.
  strip.addEventListener('pointerdown', event => {
    if (panel.hidden || event.button !== 0 || toggle.contains(event.target)) return;
    event.preventDefault();
    strip.setPointerCapture(event.pointerId);
    const startX = event.clientX, startWidth = width;
    strip.classList.add('fd-resizing');
    const move = e => setWidth(startWidth + startX - e.clientX);
    const stop = () => {
      strip.classList.remove('fd-resizing');
      strip.removeEventListener('pointermove', move);
      strip.removeEventListener('pointerup', stop);
      strip.removeEventListener('pointercancel', stop);
      save();
    };
    strip.addEventListener('pointermove', move);
    strip.addEventListener('pointerup', stop);
    strip.addEventListener('pointercancel', stop);
  });
  window.addEventListener('resize', () => { if (!panel.hidden) setWidth(width); });

  return {
    open, close, toggleView, isOpen, refreshTabs,
    get view() { return current; },
    get paragraphs() { return paragraphs; },
    set paragraphs(value) { paragraphs = !!value; save(); },
    // The Control Panel groups that are closed.
    get closed() { return closed; },
    set closed(value) { closed = Array.isArray(value) ? [...value] : []; save(); },
    // Their order (3.10.0) is saved by itself: every open window follows a
    // move at once, so it is not part of the panel this window last used.
    saveOrder(list) { remember({ order: [...list] }); },
    // Applies the panel a new window starts with.
    start(saved) {
      if (Number.isFinite(saved?.width)) width = saved.width;
      if (typeof saved?.paragraphs === 'boolean') paragraphs = saved.paragraphs;
      if (tabs.has(saved?.view)) current = saved.view;
      if (Array.isArray(saved?.closed)) closed = [...saved.closed];
      views.navigation?.setParagraphs?.(paragraphs);
      views.control?.setClosed?.(closed);
      views.control?.setOrder?.(saved?.order);
      if (saved?.open) {
        panel.hidden = false;
        paintToggle();
        setWidth(width);
        showView(current, false);
      } else {
        paintToggle();
        refreshTabs();
      }
    },
  };
}
