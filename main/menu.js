// The application menu. On Windows and Linux the document window draws it
// (window-chrome.js); Electron still owns the commands.
const { Menu, nativeTheme } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { version } = require('../package.json');
const chrome = require('./window-chrome.js');
const recents = require('./recents.js');
const windows = require('./windows.js');
const preferences = require('./preferences.js');

function build() {
  const documents = require('./documents.js');
  const { onDocument, sendMenu, flags } = windows;
  const command = action => onDocument(doc => sendMenu(doc, action));
  const files = recents.list();
  const recentItems = files.length > 0
    ? [
      ...files.map((file, i) => ({
        label: `&${i + 1} ${file.replaceAll('&', '&&')}`, // && = a literal & in the path
        click: onDocument(doc => documents.openOnce(file, doc)),
      })),
      { type: 'separator' },
      { id: 'open-recent-clear', label: '&Clear', click: () => { recents.clear(); build(); } },
    ]
    : [{ label: 'No recent files', enabled: false }];

  const template = [
    {
      label: 'File',
      submenu: [
        { id: 'file-new', label: 'New', accelerator: 'CmdOrCtrl+N', click: () => { if (!flags.quitting) windows.createWindow(); } },
        { id: 'file-open', label: 'Open…', accelerator: 'CmdOrCtrl+O', click: command('open') },
        { id: 'file-open-recent', label: 'Open Recent', submenu: recentItems },
        { id: 'file-open-snapshot', label: 'Open Snapshot…', click: onDocument(doc => { void documents.openSnapshot(doc); }) },
        { type: 'separator' },
        { id: 'file-save', label: 'Save', accelerator: 'CmdOrCtrl+S', click: command('save') },
        { id: 'file-save-as', label: 'Save As…', accelerator: 'CmdOrCtrl+Shift+S', click: command('saveAs') },
        { id: 'file-revert', label: 'Revert to Saved…', enabled: !!windows.focused()?.canRevert, click: command('revert') },
        { type: 'separator' },
        { id: 'file-export', label: 'Export', submenu: [
          { id: 'file-export-pdf', label: 'PDF…', click: command('exportPdf') },
          { id: 'file-export-html', label: 'HTML…', click: command('exportHtml') },
          { id: 'file-export-docx', label: 'Word (.docx)…', click: command('exportDocx') },
          { id: 'file-clean-copy', label: 'Save a Copy Without Comments…', click: command('cleanCopy') },
        ] },
        { id: 'file-print-preview', label: 'Print Preview', click: command('printPreview') },
        { id: 'file-print', label: 'Print…', accelerator: 'CmdOrCtrl+P', click: command('print') },
        { type: 'separator' },
        { id: 'file-settings', label: 'Settings…', click: command('settings') },
        { type: 'separator' },
        { id: 'file-close-window', label: 'Close Window', accelerator: 'CmdOrCtrl+W', click: onDocument(doc => {
          if (!doc.confirming) { doc.keepWindow = true; doc.win.close(); }
        }) },
        { id: 'file-exit', label: 'Exit', click: () => { void windows.requestQuit(); } },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        // Undo and Redo go to the editor's own history (3.6.2). Chromium's
        // built-in Undo only knew about typing, so it skipped style changes,
        // toolbar formatting and every other change made by a command.
        { id: 'edit-undo', label: 'Undo', accelerator: 'CmdOrCtrl+Z', registerAccelerator: false, click: command('undo') },
        { id: 'edit-redo', label: 'Redo', accelerator: 'CmdOrCtrl+Y', registerAccelerator: false, click: command('redo') },
        { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' },
        { id: 'edit-paste-special', label: 'Paste Special', submenu: [
          { id: 'paste-source', label: 'Keep Source Formatting', click: command('paste:source') },
          { id: 'paste-markdown', label: 'Paste as Markdown', click: command('paste:markdown') },
        ] }, { type: 'separator' },
        { role: 'selectAll' }, { type: 'separator' },
        { id: 'edit-find-replace', label: 'Find and Replace…', accelerator: 'CmdOrCtrl+F', click: command('find') },
      ],
    },
    {
      label: 'Format',
      submenu: [
        // registerAccelerator: false shows the shortcut as a hint but lets
        // the editor's own keymap stay the single handler (no double toggle).
        { id: 'fmt-bold', label: 'Bold', accelerator: 'CmdOrCtrl+B', registerAccelerator: false, click: command('format:bold') },
        { id: 'fmt-italic', label: 'Italic', accelerator: 'CmdOrCtrl+I', registerAccelerator: false, click: command('format:italic') },
        { id: 'fmt-underline', label: 'Underline', accelerator: 'CmdOrCtrl+U', registerAccelerator: false, click: command('format:underline') },
        { id: 'fmt-superscript', label: 'Superscript', accelerator: 'CmdOrCtrl+.', registerAccelerator: false, click: command('format:superscript') },
        { id: 'fmt-subscript', label: 'Subscript', accelerator: 'CmdOrCtrl+,', registerAccelerator: false, click: command('format:subscript') },
        { type: 'separator' },
        // Smart Typography is one choice for every window, and it is kept
        // (3.11.0; it used to be per window and start on at every launch).
        { id: 'fmt-smart-typography', label: 'Smart Typography', type: 'checkbox',
          checked: preferences.settings.smartTypography !== false,
          click: item => { void preferences.setSmartTypography(item.checked); } },
        { id: 'fmt-apply-smart', label: 'Apply Smart Typography', click: command('format:applySmartTypography') },
        { type: 'separator' },
        { id: 'edit-change-case', label: 'Change Case', submenu: [
          { id: 'fmt-case-upper', label: 'UPPERCASE', click: command('format:case:upper') },
          { id: 'fmt-case-lower', label: 'lowercase', click: command('format:case:lower') },
          { id: 'fmt-case-title', label: 'Title Case', click: command('format:case:title') },
          { id: 'fmt-case-sentence', label: 'Sentence case', click: command('format:case:sentence') },
        ] },
      ],
    },
    {
      label: 'Styles',
      submenu: [
        { id: 'styles-manage', label: 'Paragraph Styles…', accelerator: 'CmdOrCtrl+Alt+M', click: command('styles') },
        { id: 'styles-character', label: 'Character Styles…', click: command('styles:character') },
        { type: 'separator' },
        { id: 'styles-customize-toolbar', label: 'Customize Toolbar…', click: command('toolbar:customize') },
        { id: 'styles-icon-size', label: 'Toolbar Icon Size', submenu: preferences.ICON_SIZES.map(size => ({
          id: `styles-icons-${size}`, label: size[0].toUpperCase() + size.slice(1),
          type: 'radio', checked: size === preferences.iconSize,
          click: () => preferences.setIconSize(size),
        })) },
        { type: 'separator' },
        { id: 'styles-theme', label: 'Customize Theme…', click: command('theme') },
        { id: 'styles-dark-mode', label: 'Dark Mode', type: 'checkbox',
          checked: nativeTheme.themeSource === 'dark', click: item => preferences.setDarkMode(item.checked) },
      ],
    },
    {
      label: 'Notes',
      submenu: [
        // Footnote first, as everywhere else, and each with a shortcut
        // (3.11.0). Ctrl+Alt+F is Word's key for a footnote.
        { id: 'edit-insert-footnote', label: 'Insert Footnote', accelerator: 'CmdOrCtrl+Alt+F', click: command('footnote:insert') },
        { id: 'edit-insert-endnote', label: 'Insert Endnote', accelerator: 'CmdOrCtrl+Alt+N', click: command('endnote:insert') },
        { id: 'edit-edit-endnote', label: 'Edit Note at Cursor', click: command('endnote:edit-here') },
        // A choice for this document, so it is here and not in Settings.
        { id: 'notes-numbering', label: 'Note Numbering…', click: command('notes:numbering') },
        { type: 'separator' },
        // The notes before a section break are listed at the break (1.3.0).
        { id: 'notes-insert-section', label: 'Insert Section Break', click: command('section:insert') },
        { id: 'notes-remove-section', label: 'Remove Section Break', click: command('section:remove') },
        { type: 'separator' },
        { id: 'edit-add-comment', label: 'Add Comment', accelerator: 'CmdOrCtrl+Shift+M', click: command('comment:add') },
        { id: 'edit-comments', label: 'Show Comments', click: command('comment:panel') },
      ],
    },
    // Help (3.11.0; it was About, with only the version in it).
    {
      label: 'Help',
      submenu: [
        { id: 'help-guide', label: 'User Guide', accelerator: 'F1', click: command('help:guide') },
        { id: 'help-shortcuts', label: 'Keyboard Shortcuts', click: command('help:shortcuts') },
        { id: 'help-licenses', label: 'License Notices', click: command('help:licenses') },
        { type: 'separator' },
        { id: 'help-version', label: `1st Draft ${version}`, enabled: false },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  if (chrome.customFrame) {
    for (const doc of windows.all()) {
      doc.win.removeMenu();
      if (doc.ready) doc.win.webContents.send('chrome:menus', chrome.applicationRows(doc));
    }
  }
}

// Dark Mode from the Control Panel: the menu's check mark follows.
function setDarkMode(on) {
  preferences.setDarkMode(on);
  const item = Menu.getApplicationMenu()?.getMenuItemById('styles-dark-mode');
  if (item) item.checked = on;
  refreshChecks();
}

// The drawn menus show check marks from the native model; resend them.
function refreshChecks() {
  if (!chrome.customFrame) return;
  for (const doc of windows.all())
    if (doc.ready) doc.win.webContents.send('chrome:menus', chrome.applicationRows(doc));
}

function register(handleDocument) {
  const { flags } = windows;
  handleDocument('chrome:init', doc => chrome.customFrame ? {
    title: doc.win.getTitle(), focused: doc.win.isFocused(), rows: chrome.applicationRows(doc),
  } : null);
  handleDocument('chrome:preview', (doc, value) => {
    doc.captionPreview = chrome.captionPreview(value);
    chrome.syncCaption(doc, preferences.theme);
  });
  handleDocument('chrome:command', (doc, key, context) => {
    if (doc.confirming || flags.quitting || !doc.win.isFocused()) return;
    chrome.runCommand(doc, key, context === true);
  });
  // Control Panel buttons for commands the main process owns (3.6.0).
  handleDocument('panel:command', (doc, name) => {
    if (doc.confirming || flags.quitting) return;
    if (name === 'new') windows.createWindow();
    else if (name === 'cut' || name === 'copy' || name === 'paste') doc.win.webContents[name]();
    else if (name === 'darkMode') setDarkMode(nativeTheme.themeSource !== 'dark');
  });
  handleDocument('chrome:context-closed', (doc, key) => {
    if (doc.contextCommands?.has(key)) doc.contextCommands = null;
  });
  // Help: the version, and the license notices the build collects in dist.
  handleDocument('help:info', async () => {
    let notices = '';
    try { notices = await fs.promises.readFile(path.join(__dirname, '..', 'dist', 'THIRD-PARTY-NOTICES.txt'), 'utf8'); }
    catch { /* a development copy that was never bundled */ }
    return { version, notices };
  });
}

Object.assign(module.exports, { build, refreshChecks, register });
