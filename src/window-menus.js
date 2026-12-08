// The same popup renders application submenus and context menus. Commands
// always go back to the owning document window and its existing handlers.
const topKeys = {File:'f', Edit:'e', Format:'o', Styles:'s', Notes:'n', Help:'h'};
const prettyShortcut = value => value.replace(/CommandOrControl|CmdOrCtrl|Control/g, 'Ctrl');
const labelText = value => value.replace(/&&|&([^&])/g, (_, letter) => letter || '&');
const itemRole = {checkbox:'menuitemcheckbox', radio:'menuitemradio'};

function rememberFocus() {
  const element = document.activeElement;
  const sel = getSelection();
  const anchor = sel.anchorNode, focus = sel.focusNode;
  const start = sel.anchorOffset, end = sel.focusOffset;
  const field = element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement;
  const from = field ? element.selectionStart : null;
  const to = field ? element.selectionEnd : null;
  const direction = field ? element.selectionDirection : null;
  return () => {
    if (!element?.isConnected) return;
    element.focus({preventScroll:true});
    if (from !== null) element.setSelectionRange(from, to, direction);
    else if (anchor?.isConnected && focus?.isConnected && element.contains(anchor) && element.contains(focus)) {
      try { sel.setBaseAndExtent(anchor, start, focus, end); } catch { /* Content may have changed while the menu was open. */ }
    }
  };
}

function place(panel, anchor, nested) {
  const {width, height} = panel.getBoundingClientRect();
  let x = nested ? anchor.right - 2 : anchor.left;
  let y = nested ? anchor.top - 3 : anchor.bottom;
  if (nested && x + width > innerWidth - 3) x = anchor.left - width + 2;
  if (!nested && y + height > innerHeight - 3 && anchor.top > height) y = anchor.top - height;
  panel.style.left = Math.max(3, Math.min(x, innerWidth - width - 3)) + 'px';
  panel.style.top = Math.max(3, Math.min(y, innerHeight - height - 3)) + 'px';
}

const byKey = (e) => [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift',
  e.key.length === 1 ? e.key.toUpperCase() : e.key].filter(Boolean).join('+');

export async function attachWindowMenus(bridge) {
  if (!bridge.customWindowChrome) return;
  const header = document.getElementById('fd-window-header');
  const bar = document.getElementById('fd-menubar');
  const title = document.getElementById('fd-window-title');
  const shortcuts = new Map();
  const levels = [];
  let roots = [], top = -1, contextKey = null, returnFocus = null, waitingAlt = false;
  let hoverTimer = 0, keyboardContext = false, panelSerial = 0;

  function caption({title:value, focused}) {
    title.textContent = value;
    title.title = value;
    header.dataset.active = String(focused);
  }
  function clearLevels(count) {
    clearTimeout(hoverTimer);
    while (levels.length > count) {
      const {panel,trigger} = levels.pop();
      trigger?.setAttribute('aria-expanded', 'false');
      trigger?.removeAttribute('aria-controls');
      panel.hidePopover();
      panel.remove();
    }
  }
  function close(restore = true, releaseContext = true) {
    clearLevels(0);
    if (releaseContext && contextKey !== null) void bridge.closeContextMenu(contextKey);
    contextKey = null; top = -1;
    bar.removeAttribute('data-navigation');
    for (const b of bar.children) { b.setAttribute('aria-expanded', 'false'); b.tabIndex = b === bar.firstElementChild ? 0 : -1; }
    const restoreFocus = returnFocus;
    returnFocus = null;
    if (restore) restoreFocus?.();
  }
  function run(row) {
    if (!row.enabled) return;
    const context = contextKey !== null;
    close(true, !context);
    void bridge.runChromeCommand(row.key, context);
  }
  function focusRow(level, index, focus = true) {
    if (!level.items.length) return;
    index = (index + level.items.length) % level.items.length;
    level.index = index;
    for (const [i, item] of level.items.entries()) {
      item.button.toggleAttribute('data-current', i === index);
      item.button.tabIndex = i === index ? 0 : -1;
    }
    if (focus) {
      const el = level.items[index].button;
      el.focus({preventScroll:true});
      el.scrollIntoView({block:'nearest',inline:'nearest'});
    }
  }
  function openChild(depth, entry, keyboard) {
    if (!entry.row.enabled || !entry.row.children) return;
    if (levels[depth + 1]?.trigger === entry.button) {
      if (keyboard) focusRow(levels[depth + 1], 0);
      return;
    }
    clearLevels(depth + 1);
    openPanel(entry.row.children, entry.button.getBoundingClientRect(), entry.button, keyboard, true);
  }
  function openPanel(rows, anchor, trigger, keyboard, nested = false) {
    const panel = document.createElement('div');
    panel.className = 'fd-menu-popup';
    panel.popover = 'manual';
    panel.id = 'fd-open-menu-' + (++panelSerial);
    panel.tabIndex = -1;
    panel.setAttribute('role', 'menu');
    panel.setAttribute('aria-label', trigger?.getAttribute('aria-label') || 'Context menu');
    const depth = levels.length;
    const level = {panel, trigger, index:-1, items:[]};
    levels.push(level);
    for (const row of rows) {
      if (row.type === 'separator') {
        const divider = document.createElement('div');
        divider.setAttribute('role','separator'); panel.append(divider); continue;
      }
      const button = document.createElement('button');
      button.type = 'button'; button.tabIndex = -1;
      const text = labelText(row.label);
      button.className = 'fd-menu-command';
      button.setAttribute('role', itemRole[row.type] || 'menuitem');
      button.setAttribute('aria-label', text);
      if (row.id) button.dataset.command = row.id;
      if (!row.enabled) button.setAttribute('aria-disabled','true');
      if (row.children) { button.setAttribute('aria-haspopup','menu'); button.setAttribute('aria-expanded','false'); }
      if (itemRole[row.type]) button.setAttribute('aria-checked',String(row.checked));
      const label = document.createElement('span'); label.className = 'fd-command-label'; label.textContent = text;
      button.append(label);
      if (row.shortcut) {
        const hint = document.createElement('span'); hint.className = 'fd-command-shortcut';
        hint.textContent = prettyShortcut(row.shortcut); hint.setAttribute('aria-hidden','true'); button.append(hint);
      }
      const entry = {button, row};
      const index = level.items.push(entry) - 1;
      button.onpointerenter = event => {
        if (event.pointerType === 'touch') return;
        clearTimeout(hoverTimer);
        focusRow(level, index, false);
        if (levels[depth + 1]?.trigger === button) return;
        hoverTimer = setTimeout(() => {
          clearLevels(depth + 1);
          if (row.children) openChild(depth, entry, false);
        }, 170);
      };
      button.onpointerdown = event => { if (event.button === 0) event.preventDefault(); };
      button.onclick = () => { if (row.children) openChild(depth,entry,true); else run(row); };
      panel.append(button);
    }
    panel.onpointerenter = () => clearTimeout(hoverTimer);
    panel.oncontextmenu = event => event.preventDefault();
    // A popup opened over a modal field must also be a descendant of that modal.
    (document.querySelector('dialog:modal') || document.body).append(panel);
    trigger?.setAttribute('aria-expanded','true');
    trigger?.setAttribute('aria-controls',panel.id);
    panel.showPopover();
    place(panel, anchor, nested);
    if (keyboard) focusRow(level, 0);
    else if (!nested) panel.focus({preventScroll:true});
  }
  function selectTop(index, expand, keyboard = true, last = false) {
    if (contextKey !== null) close();
    returnFocus ??= rememberFocus();
    clearLevels(0);
    top = (index + roots.length) % roots.length;
    bar.dataset.navigation = '';
    const button = bar.children[top];
    for (const other of bar.children) {
      other.tabIndex = other === button ? 0 : -1;
      other.setAttribute('aria-expanded','false');
    }
    if (keyboard) button.focus({preventScroll:true});
    if (expand) {
      openPanel(roots[top].children,button.getBoundingClientRect(),button,keyboard);
      if (last) focusRow(levels[0], levels[0].items.length - 1);
    }
  }
  function setMenus(rows) {
    // A command may rebuild Open Recent while another document has a menu open.
    if (top !== -1) close();
    roots = rows;
    shortcuts.clear(); bar.replaceChildren();
    const record = row => {
      if (row.register && row.shortcut) shortcuts.set(prettyShortcut(row.shortcut), row);
      row.children?.forEach(record);
    };
    rows.forEach((row, i) => {
      record(row);
      const b = document.createElement('button'), label = labelText(row.label);
      b.type = 'button'; b.tabIndex = i ? -1 : 0; b.className = 'fd-menu-name';
      b.setAttribute('role','menuitem'); b.setAttribute('aria-haspopup','menu'); b.setAttribute('aria-expanded','false');
      b.setAttribute('aria-label',label);
      const letter = topKeys[label];
      const at = letter ? label.toLowerCase().indexOf(letter) : -1;
      if (at >= 0) {
        b.setAttribute('aria-keyshortcuts','Alt+' + letter.toUpperCase());
        const mnemonic = document.createElement('u'); mnemonic.textContent = label[at];
        b.append(label.slice(0,at), mnemonic, label.slice(at+1));
      } else b.textContent = label;
      b.onpointerdown = event => { if (event.button === 0) event.preventDefault(); };
      b.onclick = () => { if (i === top && levels.length) close(); else selectTop(i, true, true); };
      b.onpointerenter = event => { if (event.pointerType !== 'touch' && top !== -1 && levels.length && top !== i) selectTop(i,true,false); };
      bar.append(b);
    });
  }
  function onKey(event) {
    if (event.isComposing || event.getModifierState('AltGraph')) return;
    const key = event.key;
    if (key === 'ContextMenu' || (key === 'F10' && event.shiftKey)) { keyboardContext = true; return; }
    const modal = document.querySelector('dialog:modal');
    if (modal && contextKey === null) return;
    if (key === 'Alt' && !event.ctrlKey && !event.metaKey) {
      if (!event.repeat) waitingAlt = true;
      event.preventDefault(); return;
    }
    waitingAlt = false;
    const mnemonic = event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey ?
      roots.findIndex(row => topKeys[row.label] === key.toLowerCase()) : -1;
    const current = levels.at(-1);
    const keyboardTop = top !== -1 || bar.contains(document.activeElement);
    if (mnemonic >= 0) selectTop(mnemonic,true);
    else if (key === 'F10' && !event.ctrlKey && !event.altKey && !event.metaKey) {
      if (keyboardTop || current) close(); else selectTop(0,false);
    } else if (key === 'Escape' && (keyboardTop || current)) {
      if (levels.length > 1) {
        const parent = current.trigger; clearLevels(levels.length - 1); parent.focus({preventScroll:true});
      } else close();
    } else if (key === 'Tab' && (top !== -1 || current)) {
      close(); return;
    } else if ((keyboardTop || current) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const focusedTop = top === -1 ? Math.max(0, [...bar.children].indexOf(document.activeElement)) : top;
      const entry = current?.items[current.index];
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        if (current) focusRow(current,current.index < 0 ? (key === 'ArrowDown' ? 0 : current.items.length - 1) : current.index + (key === 'ArrowDown' ? 1 : -1));
        else selectTop(focusedTop,true,true,key === 'ArrowUp');
      } else if (key === 'ArrowRight' && entry?.row.children) openChild(levels.length - 1, entry, true);
      else if (key === 'ArrowLeft' && levels.length > 1) {
        const parent = current.trigger; clearLevels(levels.length - 1); parent.focus({preventScroll:true});
      } else if ((key === 'ArrowRight' || key === 'ArrowLeft') && contextKey === null)
        selectTop(focusedTop + (key === 'ArrowRight' ? 1 : -1), !!current);
      else if (key === 'Home' || key === 'End') {
        if (current) focusRow(current, key === 'Home' ? 0 : current.items.length - 1);
        else selectTop(key === 'Home' ? 0 : roots.length - 1,false);
      } else if (key === 'Enter' || key === ' ') {
        if (!current) selectTop(focusedTop,true);
        else if (entry?.row.children) openChild(levels.length - 1,entry,true);
        else if (entry) run(entry.row);
      } else if (key.length === 1 && current) {
        const matches = current.items.filter(({row}) => labelText(row.label).toLowerCase().startsWith(key.toLowerCase()));
        if (matches.length) {
          const next = matches[(matches.indexOf(entry) + 1) % matches.length];
          focusRow(current,current.items.indexOf(next));
          if (matches.length === 1 && next.row.enabled) {
            if (next.row.children) openChild(levels.length - 1,next,true); else run(next.row);
          }
        }
      } else return;
    } else {
      const row = !event.metaKey && shortcuts.get(byKey(event));
      if (!row) return;
      if (!event.repeat) run(row);
    }
    event.preventDefault(); event.stopImmediatePropagation();
  }
  let origin = null;
  document.addEventListener('contextmenu', event => {
    if (event.target.closest('#fd-window-header,.fd-menu-popup')) { event.preventDefault(); return; }
    if (top !== -1 || contextKey !== null) close(false);
    origin = {target:event.target, keyboard:keyboardContext};
    keyboardContext = false;
    // Leave the native event enabled so Chromium provides spelling suggestions.
  }, true);
  bridge.onChromeContext(({rows,x,y,source}) => {
    if (!rows.length) return;
    close(false);
    returnFocus = rememberFocus();
    contextKey = rows.find(row => row.enabled && row.type !== 'separator')?.key ?? -1;
    const keyboard = source === 'keyboard' || origin?.keyboard;
    let anchor = {left:x, top:y, bottom:y, right:x};
    if (keyboard) {
      const sel = getSelection();
      const range = sel.rangeCount && sel.getRangeAt(0).cloneRange();
      if (range) range.collapse(false);
      const rect = range && range.getBoundingClientRect();
      if (rect?.height && origin?.target?.contains(sel.focusNode)) anchor = rect;
      else if (x <= 0 && y <= 0 && origin?.target) anchor = origin.target.getBoundingClientRect();
    }
    origin = null;
    openPanel(rows, anchor, null, keyboard);
  });
  // A click on the empty part of the menu bar leaves the caret in the text,
  // as a click on a menu name does (3.11.0).
  bar.addEventListener('pointerdown', event => { if (event.button === 0) event.preventDefault(); });
  document.addEventListener('pointerdown', event => {
    keyboardContext = false;
    if (!event.target.closest('#fd-menubar,.fd-menu-popup') && (top !== -1 || contextKey !== null)) close(false);
  }, true);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('keyup', event => {
    if (event.key !== 'Alt' || !waitingAlt) return;
    waitingAlt = false;
    if (top !== -1 || contextKey !== null) close(); else selectTop(0,false);
    event.preventDefault(); event.stopPropagation();
  }, true);
  window.addEventListener('blur', () => { waitingAlt = false; keyboardContext = false; if (returnFocus) close(false); });
  window.addEventListener('resize', () => { if (levels.length) close(); });
  bridge.onChromeMenus(setMenus); bridge.onChromeCaption(caption);
  const initial = await bridge.getWindowChrome();
  if (initial) { setMenus(initial.rows); caption(initial); header.hidden = false; }
}
