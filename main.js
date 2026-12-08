// 1st Draft — Electron main process entry point.
// The editor window talks to this process only through preload.js. The work
// is split across main/: windows (document windows, close and quit),
// documents (open, save, export, print), menu, preferences, presets
// (themes and style sets), session-flow (restore and crash recovery),
// fonts, and paths (the portable folders next to the exe).

const { app, nativeTheme } = require('electron');
const paths = require('./main/paths.js');
const recents = require('./main/recents.js');
const windows = require('./main/windows.js');
const documents = require('./main/documents.js');
const menu = require('./main/menu.js');
const preferences = require('./main/preferences.js');
const presets = require('./main/presets.js');
const session = require('./main/session-flow.js');
const snapshots = require('./main/snapshots.js');
const chrome = require('./main/window-chrome.js');
const { registerFontProtocol, initializeFonts } = require('./main/fonts.js');

// Lets the editor switch spell checking off and on to force a whole-document
// recheck (paste, open, Ignore). Without this Chromium feature switch,
// turning spellcheck back on is ignored.
app.commandLine.appendSwitch('enable-features', 'UnrestrictSpellingAndGrammarForTesting');

paths.usePortableProfile();
if (process.platform === 'win32') app.setAppUserModelId(paths.APP_ID);
const launchFile = documents.findFileArg(process.argv);
if (!app.requestSingleInstanceLock({ filePath: launchFile })) {
  app.quit();
} else {
  registerFontProtocol();
  for (const part of [windows, documents, menu, preferences, presets, session, snapshots])
    part.register(windows.handleDocument);
  const startup = app.whenReady().then(async () => {
    recents.load();
    preferences.load();
    nativeTheme.on('updated', () => {
      for (const doc of windows.all()) chrome.syncCaption(doc, preferences.theme);
    });
    session.init();
    initializeFonts(paths.portableFolder('Fonts'), () => preferences.settings.fontSource, paths.dataDir());
    paths.portableFolder('Themes');
    paths.portableFolder('Styles');
    menu.build();
    snapshots.start();
    try { await session.start(launchFile, documents.openFile); }
    catch (error) {
      documents.launchDocument(launchFile);
      windows.reportError(windows.first(), 'Could not read the previous session', error.message);
    }
  });
  session.setStartup(startup);
  app.on('second-instance', (_event, _argv, _workingDir, data) => {
    startup.then(() => documents.launchDocument(typeof data?.filePath === 'string' ? data.filePath : null));
  });
  app.on('before-quit', event => {
    if (windows.count() && !windows.flags.quitCommitted) { event.preventDefault(); void windows.requestQuit(); }
  });
  app.on('window-all-closed', () => app.quit());
}
