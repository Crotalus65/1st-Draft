// 1st Draft — preload bridge.
// The only surface the editor UI can reach: file dialogs/I/O (handled in
// main), document-state reporting, and menu actions. No Node APIs leak
// into the page.

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('firstDraft', {
  // File operations (dialogs happen in the main process)
  readSaved: () => ipcRenderer.invoke('doc:readSaved'),
  finishRevert: (token, issues) => ipcRenderer.invoke('doc:finishRevert',token,issues),
  confirmReviewRemoval: counts => ipcRenderer.sendSync('review:confirm-removal', counts),
  chooseStartupStyles: () => ipcRenderer.invoke('styles:chooseStartup'),
  newDocumentStyles: () => ipcRenderer.invoke('styles:newDocument'),
  showOpen: () => ipcRenderer.invoke('doc:showOpen'),
  // Files dropped on the window. Their paths are read here and go straight
  // to the main process; the page only ever has the File objects.
  openDropped: files => ipcRenderer.invoke('doc:openDropped',
    Array.from(files || [], file => { try { return webUtils.getPathForFile(file); } catch { return ''; } }).filter(Boolean)),
  save: (content) => ipcRenderer.invoke('doc:save', content),
  showSaveAs: (content, suggestedName) => ipcRenderer.invoke('doc:showSaveAs', content, suggestedName),
  exportPdf: (suggestedName) => ipcRenderer.invoke('doc:exportPdf', suggestedName),
  exportHtml: (name,html) => ipcRenderer.invoke('doc:exportHtml',name,html),
  exportDocx: (name,bytes) => ipcRenderer.invoke('doc:exportDocx',name,bytes),
  saveError: message => ipcRenderer.invoke('doc:saveError',message),
  exportImage: src => ipcRenderer.invoke('doc:exportImage',src),
  exportFonts: families => ipcRenderer.invoke('fonts:export',families),
  readClipboard: () => ipcRenderer.invoke('doc:readClipboard'),
  print: title => ipcRenderer.invoke('doc:print', title),
  printPreview: title => ipcRenderer.invoke('doc:printPreview', title),

  customWindowChrome: process.platform !== 'darwin',
  getWindowChrome: () => ipcRenderer.invoke('chrome:init'),
  previewCaption: colors => ipcRenderer.invoke('chrome:preview', colors),
  runChromeCommand: (key, context) => ipcRenderer.invoke('chrome:command', key, context),
  setContextList: target => ipcRenderer.sendSync('menu:contextList', target),
  closeContextMenu: key => ipcRenderer.invoke('chrome:context-closed', key),
  onChromeMenus: fn => ipcRenderer.on('chrome:menus', (_e, rows) => fn(rows)),
  onChromeCaption: fn => ipcRenderer.on('chrome:caption', (_e, state) => fn(state)),
  onChromeContext: fn => ipcRenderer.on('chrome:context', (_e, popup) => fn(popup)),

  // Portable Fonts / Styles folders (spec §4.6)
  fontsList: () => ipcRenderer.invoke('fonts:list'),
  useFont: family => ipcRenderer.invoke('fonts:use', family),
  onRecentFonts: fn => ipcRenderer.on('fonts:recent', (_e, names) => fn(names)),
  fontsVerified: (ids) => ipcRenderer.invoke('fonts:verified', ids),
  stylesShowSave: (json) => ipcRenderer.invoke('styles:showSave', json),
  stylesShowLoad: () => ipcRenderer.invoke('styles:showLoad'),

  getPreferences: () => ipcRenderer.invoke('preferences:get'),
  saveSettings: patch => ipcRenderer.invoke('preferences:settings', patch),
  applyTheme: patch => ipcRenderer.invoke('preferences:theme', patch),
  loadTheme: () => ipcRenderer.invoke('theme:load'),
  saveThemeFile: theme => ipcRenderer.invoke('theme:save', theme),
  onPreferences: fn => ipcRenderer.on('preferences:changed', (_e, value) => fn(value)),
  onSnapshotRequest: fn => ipcRenderer.on('snapshot:request', () => fn()),
  writeSnapshot: bytes => ipcRenderer.invoke('snapshot:write', bytes),
  saveDraft: draft => ipcRenderer.invoke('session:draft', draft),
  onRestoreDraft: fn => ipcRenderer.on('session:restore', (_e, payload) => fn(payload)),
  restoredDraft: error => ipcRenderer.invoke('session:restored', error),

  // Document state
  setDirty: (dirty) => ipcRenderer.invoke('state:setDirty', dirty),
  setPath: (filePath) => ipcRenderer.invoke('state:setPath', filePath),
  setPristine: (pristine) => ipcRenderer.invoke('state:setPristine', pristine),
  closeChoice: (choice) => ipcRenderer.invoke('app:close-choice', choice),
  initialSize: () => ipcRenderer.invoke('toolbar:initialSize'),
  appearance: () => ipcRenderer.invoke('toolbar:appearance'),
  setToolbarVisible: visible => ipcRenderer.invoke('toolbar:setVisible', visible),
  setToolbarLayout: layout => ipcRenderer.invoke('toolbar:setLayout', layout),
  setToolbarItems: list => ipcRenderer.invoke('toolbar:setItems', list),
  onToolbarItems: handler => ipcRenderer.on('toolbar:items', (_e, list) => handler(list)),
  toolbarShowSave: json => ipcRenderer.invoke('toolbar:showSave', json),
  toolbarShowLoad: () => ipcRenderer.invoke('toolbar:showLoad'),
  panelCommand: name => ipcRenderer.invoke('panel:command', name),
  helpInfo: () => ipcRenderer.invoke('help:info'),
  rememberZoom: factor => ipcRenderer.invoke('view:zoom', factor),
  ignoreWord: word => ipcRenderer.invoke('spelling:ignore', word),
  rememberPanel: value => ipcRenderer.invoke('panel:remember', value),
  onPanelOrder: handler => ipcRenderer.on('panel:order', (_e, list) => handler(list)),
  editorReady: width => ipcRenderer.invoke('window:ready', width),
  fitWindow: width => ipcRenderer.invoke('window:fit', width),
  importResult: (file,error,issues) => ipcRenderer.invoke('doc:importResult',file,error,issues),
  cleanCopy: content => ipcRenderer.invoke('doc:cleanCopy',content),

  // Events from main: menu actions and externally opened files
  onMenuAction: (handler) => ipcRenderer.on('menu:action', (_e, action) => handler(action)),
  onConfirmClose: (handler) => ipcRenderer.on('app:confirm-close', (_e, name, canKeep) => handler(name, canKeep)),
  onNotice: (handler) => ipcRenderer.on('app:notice', (_e, message) => handler(message)),
  onToolbarSize: (handler) => ipcRenderer.on('toolbar:size', (_e, size) => handler(size)),
  onToolbarLayout: (handler) => ipcRenderer.on('toolbar:layout', (_e, layout) => handler(layout)),
  onLoadDocument: (handler) => ipcRenderer.on('doc:load', (_e, payload) => handler(payload)),
});
