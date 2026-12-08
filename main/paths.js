// Portable folders: Fonts, Styles, Themes, Toolbars and Data live next to the exe.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// The portable launcher sets PORTABLE_EXECUTABLE_DIR to the folder the user
// keeps 1st Draft.exe in (the exe itself unpacks to %TEMP%, so
// process.execPath alone would point at the temp copy). FD_PORTABLE_DIR is a
// test override used by the verification suite.
function portableBase() {
  return process.env.FD_PORTABLE_DIR
    || process.env.PORTABLE_EXECUTABLE_DIR
    || (app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..'));
}

// Returns the folder's path, creating it if possible. A failure (read-only
// media) just yields a path that reads empty; callers fall back to defaults.
function portableFolder(name) {
  const dir = path.join(portableBase(), name);
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* read-only media */ }
  return dir;
}

function dataDir() {
  return portableFolder('Data');
}

// A relative path when the file is inside the portable folder.
function portableRelative(file) {
  const relative = path.relative(portableBase(), file);
  return isInside(relative) ? relative : file;
}

// True when a path.relative() result stays inside its base folder. On Windows
// a file on another drive yields an absolute path, not one starting with "..".
function isInside(relative) {
  return !!relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

// The Electron profile and single-instance lock belong to a user-data
// directory. Key it to the portable folder so two independent copies keep
// their own fonts and files.
function usePortableProfile() {
  const base = path.resolve(portableBase());
  const folderKey = process.platform === 'win32' ? base.toLowerCase() : base;
  const tag = crypto.createHash('sha256').update(folderKey).digest('hex').slice(0, 20);
  const profileRoot = process.platform === 'win32' ? path.join(app.getPath('appData'), '1st Draft') : app.getPath('userData');
  const profile = path.join(profileRoot, 'portable', tag);
  fs.mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
}

// The Windows application ID (package.json build.appId).
const APP_ID = 'com.firstdraft.app';

module.exports = { APP_ID, portableBase, portableFolder, dataDir, portableRelative, isInside, usePortableProfile };
