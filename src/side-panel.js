// Each window owns six views. Only the tab strips are duplicated. Moving a
// view keeps its editors, selection, scroll position and listeners together.
const MIN = 200, MAX = 640, TEXT = 320;
const clamp = (n, max = MAX) => Math.round(Math.max(MIN, Math.min(max, n)));

export function attachSidePanel({ views, remember = () => {} }) {
  const area = document.getElementById('fd-document-area');
  const original = document.getElementById('fd-side-panel');
  const strip = document.getElementById('fd-panel-strip');
  const sections = new Map([...original.querySelectorAll('.fd-panel-view')].map(el => [el.dataset.view, el]));
  const mirror = original.cloneNode(false);
  mirror.id = 'fd-left-side-panel';
  mirror.setAttribute('aria-label', 'Left side panel');
  mirror.append(original.querySelector('[role=tablist]').cloneNode(true));
  const grip = strip.cloneNode(true);
  grip.id = 'fd-left-panel-strip';
  grip.firstElementChild.id = 'fd-left-panel-toggle';
  grip.firstElementChild.setAttribute('aria-controls', mirror.id);
  area.prepend(mirror, grip);

  function side(name, panel, strip, view) {
    const tabs = new Map([...panel.querySelectorAll('[role=tab]')].map(el => [el.dataset.view, el]));
    return { name, panel, strip, toggle: strip.firstElementChild, tabs, view, open: false, width: 280 };
  }
  const right = side('right', original, strip, 'control');
  const left = side('left', mirror, grip, 'styles');
  const sides = [right, left];
  const other = s => s === right ? left : right;
  const visible = view => sides.find(s => !s.panel.hidden && s.view === view);
  let last = right, paragraphs = true, closed = [], styleClosed = [];
  const prefs = s => ({ open: s.open, view: s.view, width: s.width });
  function save() {
    remember({ ...prefs(right), left: prefs(left), last: last.name, paragraphs, closed, styleClosed, version: 2 });
  }

  function refreshTabs() {
    for (const [name, section] of sections) {
      const empty = views[name]?.isEmpty?.() ?? false;
      for (const s of sides) {
        const tab = s.tabs.get(name);
        const selected = !s.panel.hidden && s.view === name;
        const disabled = empty && name !== s.view && section.hidden;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = name === s.view ? 0 : -1;
        tab.toggleAttribute('data-empty', disabled);
        tab.setAttribute('aria-disabled', String(disabled));
        if (selected) tab.setAttribute('aria-controls', section.id);
        else tab.removeAttribute('aria-controls');
      }
    }
  }
  const space = () => area.clientWidth - sides.reduce((sum, s) => sum + s.strip.offsetWidth, 0) - TEXT;
  // The requested widths survive a brief resize. If even two minimum panels
  // won't fit, only the most recently chosen one is shown until space returns.
  function layout(focus = null) {
    const room = space();
    const both = right.open && left.open;
    const one = both && room < 2 * MIN;
    const main = last.open ? last : other(last);
    const width = clamp(main.width, room - (both && !one ? MIN : 0));
    for (const s of sides) {
      const shown = s.open && (!one || s === main);
      s.panel.hidden = !shown;
      s.panel.style.width = (s === main ? width : clamp(s.width, room - width)) + 'px';
      s.strip.classList.toggle('fd-panel-open', shown);
      const label = (shown ? 'Hide' : 'Show') + ' the ' + s.name + ' side panel';
      s.toggle.setAttribute('aria-expanded', String(shown));
      s.toggle.setAttribute('aria-label', label);
      s.toggle.title = label;
    }
    for (const [name, el] of sections) {
      const owner = visible(name);
      const wasHidden = el.hidden;
      const moved = owner && owner.panel !== el.parentElement;
      el.hidden = !owner;
      if (!owner) {
        if (!wasHidden) views[name]?.hidden?.();
        continue;
      }
      if (moved) {
        const scroll = el.scrollTop;
        owner.panel.moveBefore(el, null);
        el.scrollTop = scroll;
      }
      if (wasHidden || moved || focus === owner) views[name]?.shown?.(focus === owner);
    }
    refreshTabs();
  }
  function open(view, { focus = true, side = visible(view) || right } = {}) {
    const s = side === 'left' ? left : side === 'right' ? right : side;
    if (!sections.has(view)) view = s.view;
    // Keep the two selections distinct even if one panel is temporarily hidden.
    if (other(s).view === view) other(s).view = s.view;
    s.view = view;
    last = s;
    s.open = true;
    layout(focus ? s : null);
    save();
  }
  function close(s = right) {
    s.open = false;
    if (other(s).open) last = other(s);
    layout();
    save();
  }
  for (const s of sides) {
    const { panel, strip, toggle, tabs } = s;
    panel.addEventListener('click', e => {
      if (!e.target.closest('[data-close]')) return;
      close(s);
      document.querySelector('#editor .ProseMirror')?.focus({ preventScroll: true });
    });
    panel.addEventListener('mousedown', e => {
      if (!e.target.closest('button,input,select,textarea,a[href],[contenteditable=true],[tabindex],.stilo-popover')) e.preventDefault();
    });
    toggle.addEventListener('mousedown', e => e.preventDefault());
    toggle.addEventListener('click', () => {
      if (panel.hidden) open(s.view, { side: s, focus: false });
      else close(s);
    });
    for (const [name, tab] of tabs) {
      tab.addEventListener('mousedown', e => e.preventDefault());
      tab.addEventListener('click', () => {
        if (tab.getAttribute('aria-disabled') !== 'true') open(name, { side: s });
      });
    }
    panel.querySelector('[role=tablist]').addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      const list = [...tabs.values()].filter(t => t.getAttribute('aria-disabled') !== 'true');
      const index = list.indexOf(document.activeElement);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1
        : (index + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length;
      e.preventDefault();
      open(list[next].dataset.view, { side: s, focus: false });
      list[next].focus();
    });
    strip.addEventListener('pointerdown', e => {
      if (panel.hidden || e.button !== 0 || toggle.contains(e.target)) return;
      e.preventDefault();
      last = s;
      strip.setPointerCapture(e.pointerId);
      const x = e.clientX, w = panel.offsetWidth, sign = s === right ? -1 : 1;
      const max = Math.min(MAX, space() - other(s).panel.offsetWidth);
      strip.classList.add('fd-resizing');
      strip.onpointermove = ev => {
        s.width = clamp(w + sign * (ev.clientX - x), max);
        panel.style.width = s.width + 'px';
      };
      strip.onlostpointercapture = () => {
        strip.classList.remove('fd-resizing');
        strip.onpointermove = null;
        save();
      };
    });
  }
  window.addEventListener('resize', () => layout());
  return {
    open, close, refreshTabs,
    isOpen: view => view ? !!visible(view) : sides.some(s => !s.panel.hidden),
    toggleView(view) { const s = visible(view); if (s) close(s); else open(view); },
    get view() { return right.view; },
    get paragraphs() { return paragraphs; },
    set paragraphs(value) { paragraphs = !!value; save(); },
    get closed() { return closed; },
    set closed(list) { closed = [...list]; save(); },
    set styleClosed(list) { styleClosed = [...list]; save(); },
    saveOrder(list) { remember({ order: [...list] }); },
    start(saved) {
      for (const s of sides) {
        const data = s === right ? saved : saved?.left;
        if (Number.isFinite(data?.width)) s.width = clamp(data.width);
        if (sections.has(data?.view)) s.view = data.view;
        s.open = !!data?.open;
      }
      if (left.view === right.view) left.view = right.view === 'styles' ? 'control' : 'styles';
      last = saved?.last === 'left' ? left : right;
      paragraphs = saved?.paragraphs !== false;
      closed = saved?.closed || [];
      styleClosed = saved?.styleClosed || [];
      views.navigation.setParagraphs(paragraphs);
      views.control.setClosed(closed);
      views.control.setOrder(saved?.order);
      views.styles.setClosed(styleClosed);
      layout();
    },
  };
}
