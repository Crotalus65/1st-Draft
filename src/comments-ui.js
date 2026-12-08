import { changeComments, commentsOf, goToComment, textIndex, setLitComment } from './comments.js';

// The headings of a document, with their positions, for "under which heading".
const headingLists = new WeakMap();
function headingAt(doc, pos) {
  let list = headingLists.get(doc.content);
  if (!list) {
    list = [];
    doc.forEach((node, at) => { if (node.type.name === 'heading') list.push({ at, text: node.textContent.trim() }); });
    headingLists.set(doc.content, list);
  }
  let found = '';
  for (const h of list) { if (h.at >= pos) break; found = h.text || found; }
  return found;
}
// A comment at a single point shows the words just before it (or just after
// it, at the start of a paragraph), with ▸ where the comment sits.
function wordsAround(doc, pos) {
  let $p;
  try { $p = doc.resolve(Math.min(pos, doc.content.size)); } catch { return ''; }
  const block = $p.parent;
  if (!block.isTextblock) return '';
  const before = block.textBetween(0, $p.parentOffset, ' ', ' ').trim().split(/\s+/).filter(Boolean);
  if (before.length) return (before.length > 8 ? '\u2026' : '') + before.slice(-8).join(' ') + ' \u25b8';
  const after = block.textBetween($p.parentOffset, block.content.size, ' ', ' ').trim().split(/\s+/).filter(Boolean);
  if (after.length) return '\u25b8 ' + after.slice(0, 8).join(' ') + (after.length > 8 ? '\u2026' : '');
  return 'In an empty paragraph';
}

// The Comments view of the side panel lists the comments; choosing one opens
// its editor inside that card (the same editor the text's bubble uses).
// While the panel shows Comments, cards and the text are linked: pointing at
// or editing a card highlights its passage or marker, putting the cursor in a
// commented passage highlights its card, and clicking a marker, or adding a
// comment, edits it in its card instead of the floating bubble.
// `closePanel` closes the side panel from the view's close button.
export function attachComments(editor, { closePanel = () => {} } = {}) {
  const panel = document.getElementById('fd-comments'),
    list = panel.querySelector('ol');
  const count = panel.querySelector('output');
  const bubble = document.getElementById('fd-comment-bubble'),
    input = bubble.querySelector('textarea');
  const remove = bubble.querySelector('[data-delete]'),
    scroller = document.getElementById('editor-scroll');
  const context = bubble.querySelector('blockquote'),
    title = bubble.querySelector('h2');
  let active = null,
    draft = null,
    firstEdit = true,
    previous = null;
  let paintTimer = null,
    painted = '',
    listed = '',
    docked = false,
    side = null,
    hovered = null,
    marked = null;
  const isOpen = () => docked || bubble.matches(':popover-open');
  const cards = new Map();
  function dock(id) {
    const card = cards.get(id);
    if (!card) return false;
    if (bubble.matches(':popover-open')) bubble.hidePopover();
    bubble.removeAttribute('popover');
    bubble.style.maxHeight = '';
    bubble.classList.add('fd-docked');
    card.li.append(bubble);
    card.li.classList.add('fd-editing');
    docked = true;
    return true;
  }
  function undock() {
    if (!docked) return;
    docked = false;
    bubble.closest('li')?.classList.remove('fd-editing');
    bubble.classList.remove('fd-docked');
    document.body.append(bubble);
    bubble.setAttribute('popover', 'manual');
  }
  const rows = () => commentsOf(editor.state.doc);
  const current = () => rows().find((c) => c.id === active) || draft;
  // The bubble sits just below or just above the commented place, inside the
  // text area so it never covers the toolbar, menus or title bar. The side is
  // chosen when the bubble opens and kept while it stays open, so typing or
  // pasting a long comment makes the bubble scroll instead of jumping across
  // the text.
  function position() {
    const c = current();
    if (!c || docked || !bubble.matches(':popover-open')) return;
    let anchor;
    try {
      anchor = c.orphan && !panel.hidden ? panel.getBoundingClientRect() : editor.view.coordsAtPos(c.from);
    } catch { return; }
    const area = scroller.getBoundingClientRect();
    const top = Math.max(area.top, 0) + 6,
      bottom = Math.min(area.bottom, window.innerHeight) - 6;
    const below = bottom - anchor.bottom - 7,
      above = anchor.top - 7 - top;
    if (!side) {
      bubble.style.maxHeight = '';
      const natural = Math.min(bubble.offsetHeight, 320);
      side = below >= natural || below >= above ? 'below' : 'above';
    }
    const room = Math.max(160, Math.min(bottom - top, side === 'below' ? below : above));
    if (bubble.style.maxHeight !== room + 'px') bubble.style.maxHeight = room + 'px';
    const width = bubble.offsetWidth,
      height = bubble.offsetHeight;
    const left = Math.max(area.left, 0) + 8,
      right = Math.min(area.right, window.innerWidth) - 8;
    const x = Math.max(left, Math.min(right - width, anchor.left));
    const y = side === 'below' ? anchor.bottom + 7 : anchor.top - 7 - height;
    bubble.style.left = x + 'px';
    bubble.style.top = Math.max(top, Math.min(y, bottom - height)) + 'px';
  }
  // A change to the comments redraws the paragraph that holds the marker, and
  // the browser lays out a redrawn paragraph only when it next paints (Stilo
  // lets paragraphs skip layout until they are needed). Measured at once, the
  // marker can appear far down the page and the bubble jumps there, so wait
  // until the paragraph has been laid out again.
  let positionFrame = 0;
  function positionSoon() {
    cancelAnimationFrame(positionFrame);
    positionFrame = requestAnimationFrame(() => { positionFrame = requestAnimationFrame(position); });
  }
  // A note reference or picture inside the passage is one placeholder
  // character in the text index; a description leaves it out.
  const words = (text) => String(text || '').replaceAll('\ufffc', '');
  function describe(c) {
    const quote = words(c.quote);
    if (c.orphan) return 'Passage removed' + (quote ? ' · ' + quote : '');
    if (c.from === c.to) return wordsAround(editor.state.doc, c.from) || quote || 'In the text';
    const idx = textIndex(editor.state.doc);
    return (
      words(idx.text.slice(idx.offset(c.from), Math.min(idx.offset(c.to), idx.offset(c.from) + 180))) || quote
    );
  }
  const where = (c) => (c.orphan ? '' : headingAt(editor.state.doc, c.from));
  function close(restore = false) {
    const c = current(), wasDraft = !!draft;
    active = draft = side = null;
    if (docked) undock();
    else if (bubble.matches(':popover-open')) bubble.hidePopover();
    // An unused new comment's card goes away with it.
    if (wasDraft && !panel.hidden) paintPanel(true);
    linkSoon();
    if (restore && c) {
      goToComment(editor, c);
      editor.view.focus();
    }
  }
  function paintBubble(c) {
    title.textContent = draft ? 'Add Comment' : 'Comment';
    // The popup shows only the words that lead into the comment.
    context.textContent = describe(c);
    const byline = bubble.querySelector('.fd-comment-byline'),
      date = Date.parse(c.date);
    byline.hidden = !c.author;
    if (c.author)
      byline.textContent = Number.isFinite(date)
        ? c.author + ' · ' + new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date)
        : c.author;
    remove.hidden = !!draft;
    if (input.value !== c.text) input.value = c.text;
  }
  function open(c, jump = false, inPanel = false) {
    active = c.id;
    firstEdit = true;
    side = null;
    if (jump && !c.orphan) goToComment(editor, c);
    paintBubble(c);
    if (!(inPanel && dock(c.id)) && !isOpen()) bubble.showPopover();
    position();
    input.focus({ preventScroll: true });
    if (docked) cards.get(c.id)?.li.scrollIntoView({ block: 'nearest' });
    link();
  }
  // While the panel shows Comments, a new comment or a marker clicked in the
  // text is edited in its card.
  const inCards = () => !panel.hidden;
  function add() {
    close();
    const { doc, selection } = editor.state,
      idx = textIndex(doc);
    const start = idx.offset(selection.from),
      end = idx.offset(selection.to);
    draft = {
      id: crypto.randomUUID(),
      from: idx.position(start),
      to: idx.position(end),
      text: '',
      quote: idx.text.slice(start, Math.min(start + 180, end)),
      orphan: false,
      author: '',
      date: new Date().toISOString(),
    };
    if (inCards()) paintPanel(true);
    open(draft, false, inCards());
  }
  function render() {
    const records = rows();
    if (records === previous) return;
    previous = records;
    if (active && !draft) {
      const c = current();
      if (c) {
        paintBubble(c);
        positionSoon();
      } else close();
    }
    if (panel.hidden) return;
    // Typing remaps every comment. A change to the list itself (added,
    // removed, orphaned, edited) shows at once; quoted passages
    // that only moved or grew are refreshed once typing pauses.
    const key = visibleRows()
      .map((c) => [c.id, !!c.orphan, c.text, c.from === c.to].join('\u0001'))
      .join('\u0002');
    if (key !== listed) {
      listed = key;
      paintPanel();
    } else {
      clearTimeout(paintTimer);
      paintTimer = setTimeout(paintPanel, 120);
    }
  }
  function visibleRows() {
    const all = draft && inCards() ? [...rows(), draft] : rows();
    return [...all].sort((a, b) => a.from - b.from);
  }
  function paintPanel(force = false) {
    clearTimeout(paintTimer);
    if (panel.hidden) return;
    const visible = visibleRows();
    const described = visible.map((c) => [c.id, describe(c), c.text, where(c)]);
    const signature = JSON.stringify(described);
    if (!force && signature === painted) return;
    painted = signature;
    count.textContent = String(visible.length);
    // Cards are kept and updated in place, so a comment being edited in
    // its card keeps the cursor while the list refreshes around it.
    const keep = new Set(visible.map((c) => c.id));
    for (const [id, card] of cards) {
      if (keep.has(id)) continue;
      if (docked && card.li.contains(bubble)) close();
      card.li.remove();
      cards.delete(id);
    }
    visible.forEach((c, i) => {
      let card = cards.get(c.id);
      if (!card) {
        const li = document.createElement('li'),
          button = document.createElement('button');
        button.type = 'button';
        button.dataset.id = c.id;
        const heading = document.createElement('small'),
          quote = document.createElement('small'),
          body = document.createElement('span');
        heading.className = 'fd-comment-where';
        button.append(heading, quote, body);
        li.append(button);
        card = { li, heading, quote, body };
        cards.set(c.id, card);
      }
      card.heading.textContent = described[i][3];
      card.heading.hidden = !described[i][3];
      card.quote.textContent = described[i][1];
      card.body.textContent = c.text || (c === draft ? 'New comment' : 'Empty comment');
      if (list.children[i] !== card.li) list.insertBefore(card.li, list.children[i] || null);
    });
    panel.querySelector('.fd-comments-empty').hidden = visible.length > 0;
    if (marked) cards.get(marked)?.li.classList.add('fd-linked');
    linkSoon();
  }
  // The comment holding the cursor: the narrowest passage around it, or a
  // marker right at it.
  function atCursor() {
    const { selection } = editor.state;
    if (!selection.empty) return null;
    const head = selection.head;
    let best = null;
    for (const c of rows())
      if (!c.orphan && c.from <= head && head <= c.to && (!best || c.to - c.from < best.to - best.from)) best = c;
    return best?.id || null;
  }
  // Highlights the linked comment in both places. Only while the panel shows
  // Comments: with no cards to link, the text stays as it is.
  function link() {
    const id = inCards() ? hovered || active || atCursor() : null;
    if (id !== marked) {
      if (marked) cards.get(marked)?.li.classList.remove('fd-linked');
      marked = id;
      const card = id && cards.get(id);
      if (card) {
        card.li.classList.add('fd-linked');
        // Follow the cursor in the list, unless the reader is in the list.
        if (!hovered && !panel.contains(document.activeElement)) card.li.scrollIntoView({ block: 'nearest' });
      }
    }
    setLitComment(editor.view, id && rows().some((c) => c.id === id) ? id : null);
  }
  let linkQueued = false;
  function linkSoon() {
    if (linkQueued) return;
    linkQueued = true;
    queueMicrotask(() => { linkQueued = false; link(); });
  }
  list.addEventListener('pointerover', (e) => {
    const id = e.target.closest('li')?.querySelector(':scope > [data-id]')?.dataset.id || null;
    if (id !== hovered) { hovered = id; link(); }
  });
  list.addEventListener('pointerleave', () => { if (hovered) { hovered = null; link(); } });
  // Called by the side panel when the Comments view is shown or hidden.
  function shown(focus = true) {
    previous = null;
    render();
    paintPanel(true);
    if (!panel.hidden && focus) list.querySelector('button')?.focus({ preventScroll: true });
  }
  list.onclick = (e) => {
    const id = e.target.closest('[data-id]')?.dataset.id;
    if (id) {
      if (docked && active === id) { input.focus(); return; }
      close();
      open(
        rows().find((c) => c.id === id),
        true,
        true,
      );
    }
  };
  panel.querySelector('[data-close]').onclick = () => {
    closePanel();
    editor.view.focus();
  };
  input.oninput = () => {
    const c = current();
    if (!c) return;
    const next = { ...c, text: input.value };
    const adding = !!draft;
    draft = null;
    changeComments(
      editor,
      (items) => (adding ? [...items, next] : items.map((item) => (item.id === c.id ? next : item))),
      firstEdit,
    );
    firstEdit = false;
  };
  remove.onclick = () => {
    const c = current();
    close(true);
    if (c) changeComments(editor, (items) => items.filter((x) => x.id !== c.id));
  };
  bubble.querySelector('[data-done]').onclick = () => close(true);
  bubble.onkeydown = (e) => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      close(true);
    }
  };
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (active && !bubble.contains(e.target) && !e.target.closest('[data-comment-id],dialog[open],#fd-zoom-reset,#fd-window-header,.fd-menu-popup'))
        close();
    },
    true,
  );
  // Moving the selection can replace a decorated span between pointerdown and click.
  // Retain its id for that click, leaving drag selection available inside marked text.
  let pressed = null;
  editor.view.dom.addEventListener(
    'pointerdown',
    (e) => {
      const hit = e.target.closest('[data-comment-id]');
      pressed = e.button === 0 && hit ? { id: hit.dataset.commentId, x: e.clientX, y: e.clientY } : null;
    },
    true,
  );
  editor.view.dom.addEventListener('pointercancel', () => {
    pressed = null;
  });
  editor.view.dom.addEventListener('click', (e) => {
    const down = pressed;
    pressed = null;
    if (down && Math.hypot(down.x - e.clientX, down.y - e.clientY) > 4) return;
    const id = down?.id || e.target.closest('[data-comment-id]')?.dataset.commentId;
    const c = id && rows().find((c) => c.id === id);
    if (c) {
      e.preventDefault();
      close();
      open(c, false, inCards() && !c.orphan);
    }
  });
  editor.on('transaction', ({ transaction }) => {
    render();
    if (transaction.docChanged || transaction.selectionSet) linkSoon();
  });
  // Text above the comment can change height as the browser lays it out,
  // which moves the comment without any scrolling; follow it.
  const follow = new ResizeObserver(position);
  follow.observe(bubble);
  follow.observe(editor.view.dom);
  window.addEventListener('resize', position);
  document.getElementById('editor-scroll').addEventListener('scroll', position, { passive: true });
  return {
    add,
    shown,
    close,
    // The Comments view was hidden: close a comment being edited in it, and
    // stop highlighting.
    hidden() { if (docked) close(); hovered = null; link(); },
    count: () => rows().length,
    refresh() {
      previous = null;
      render();
      paintPanel(true);
    },
  };
}
