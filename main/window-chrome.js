// Windows and Linux display the same application menus in the document window.
// Electron owns the commands; the renderer receives only labels and opaque IDs.
const {Menu, nativeTheme, systemPreferences} = require('electron');
const {cleanColor} = require('../shared/theme.js');

const customFrame = process.platform !== 'darwin';
const roleShortcuts = {undo:'Ctrl+Z', redo:'Ctrl+Y', cut:'Ctrl+X', copy:'Ctrl+C', paste:'Ctrl+V', selectall:'Ctrl+A'};
const editMethods = {undo:'undo', redo:'redo', cut:'cut', copy:'copy', paste:'paste', selectall:'selectAll'};
const captionKeys = ['surround','title-bar','title-symbol','title-inactive','title-inactive-symbol'];
const height = 32;

function captionPreview(value) {
  if (!value || !captionKeys.every(key => cleanColor(value[key]))) return null;
  return Object.fromEntries(captionKeys.map(key => [key, cleanColor(value[key])]));
}

function over(color, background) {
  if (color.length === 7) return color;
  const alpha = parseInt(color.slice(7), 16) / 255;
  return '#' + [1,3,5].map(at => {
    const channel = x => parseInt(x.slice(at, at + 2), 16);
    return Math.round(channel(color) * alpha + channel(background) * (1 - alpha)).toString(16).padStart(2, '0');
  }).join('');
}

function overlayColors(palette, focused) {
  if (process.platform === 'win32' && nativeTheme.inForcedColorsMode)
    return {color:systemPreferences.getColor('window'), symbolColor:systemPreferences.getColor('window-text'), height};
  const color = over(palette[focused ? 'title-bar' : 'title-inactive'], over(palette.surround, '#ffffff'));
  return {color, symbolColor:over(palette[focused ? 'title-symbol' : 'title-inactive-symbol'],color), height};
}

function frameOptions(theme) {
  if (!customFrame) return {};
  const palette = theme.palettes[nativeTheme.shouldUseDarkColors ? 'dark' : 'light'];
  return {titleBarStyle:'hidden', titleBarOverlay:overlayColors(palette, true)};
}

function syncCaption(doc, theme) {
  if (!customFrame || doc.win.isDestroyed()) return;
  const focused = doc.win.isFocused();
  const colors = overlayColors(doc.captionPreview || theme.palettes[nativeTheme.shouldUseDarkColors ? 'dark' : 'light'], focused);
  if (doc.overlay?.color !== colors.color || doc.overlay?.symbolColor !== colors.symbolColor) {
    doc.win.setTitleBarOverlay(colors);
    doc.overlay = colors;
  }
  const title = doc.win.getTitle();
  if (doc.ready && (doc.captionTitle !== title || doc.captionFocused !== focused)) {
    doc.win.webContents.send('chrome:caption', {title,focused});
    doc.captionTitle = title;
    doc.captionFocused = focused;
  }
}

function menuModel(menu, doc, commands) {
  return menu.items.filter(item => item.visible).map(item => {
    if (item.type === 'separator') return {type:'separator'};
    const key = item.commandId;
    const role = item.role?.toLowerCase();
    const shortcut = item.accelerator || roleShortcuts[role] || '';
    const row = {key, id:item.id, label:item.label, type:item.type, enabled:item.id === 'file-revert' ? !!doc.canRevert : item.enabled, shortcut,
      register:!!item.accelerator && item.registerAccelerator !== false && !role};
    if (item.type === 'checkbox' || item.type === 'radio') row.checked = item.checked;
    if (item.submenu) row.children = menuModel(item.submenu, doc, commands);
    else if (row.enabled) commands.set(key, item);
    return row;
  });
}

function applicationRows(doc) {
  doc.appCommands = new Map();
  return menuModel(Menu.getApplicationMenu(), doc, doc.appCommands);
}

function showContext(doc, template, params) {
  if (!template.length) return;
  const menu = Menu.buildFromTemplate(template);
  if (!customFrame) { menu.popup({window:doc.win}); return; }
  doc.contextCommands = new Map();
  const rows = menuModel(menu, doc, doc.contextCommands);
  // A second popup or a rebuilt menu has different command IDs.
  doc.win.webContents.send('chrome:context', {rows, x:params.x, y:params.y, source:params.menuSourceType});
}

function runCommand(doc, key, context) {
  const commands = context ? doc.contextCommands : doc.appCommands;
  const item = commands?.get(key);
  if (context) doc.contextCommands = null;
  if (!item || !item.enabled || !item.visible || item.submenu) return;
  const role = editMethods[item.role?.toLowerCase()];
  if (role) doc.win.webContents[role]();
  else item.click({}, doc.win, doc.win.webContents);
}

module.exports = {customFrame, frameOptions, syncCaption, captionPreview, applicationRows, showContext, runCommand};
