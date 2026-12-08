// Theme (.1stT), style (.1stS) and toolbar (.1stM, 3.7.0) preset files in
// the portable Themes, Styles and Toolbars folders. Older JSON themes and
// styles can still be opened; saving always writes the current type.
const { dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { validateTheme } = require('../shared/theme.js');
const { portableFolder, portableBase, portableRelative } = require('./paths.js');
const { atomicWrite } = require('./file-io.js');
const windows = require('./windows.js');
const preferences = require('./preferences.js');

const themePreset = { folder: 'Themes', ext: '1stT', label: '1st Draft theme', suggested: 'My theme' };
const stylePreset = { folder: 'Styles', ext: '1stS', label: '1st Draft styles', suggested: 'styles' };
const toolbarPreset = { folder: 'Toolbars', ext: '1stM', label: '1st Draft toolbar', suggested: 'My toolbar', noLegacy: true };

const presetFilter = type => ({ name: type.label, extensions: [type.ext] });

async function chooseToOpen(doc, type, title) {
  const result = await dialog.showOpenDialog(doc.win, {
    title, defaultPath: portableFolder(type.folder), properties: ['openFile'],
    filters: type.noLegacy ? [presetFilter(type)] : [presetFilter(type), { name: 'Legacy ' + type.label + ' (JSON)', extensions: ['json'] }],
  });
  if (result.canceled || !result.filePaths.length || doc.win.isDestroyed()) return null;
  const file = result.filePaths[0];
  const extension = path.extname(file).toLowerCase();
  if (extension !== '.' + type.ext.toLowerCase() && (type.noLegacy || extension !== '.json'))
    throw Error(type.noLegacy ? 'Choose a .' + type.ext + ' file.' : 'Choose a .' + type.ext + ' file or an older .json file.');
  const content = (await fs.promises.readFile(file, 'utf8')).replace(/^﻿/, '');
  return { file, content };
}

async function chooseToSave(doc, type, title) {
  const suffix = '.' + type.ext;
  const result = await dialog.showSaveDialog(doc.win, {
    title, defaultPath: path.join(portableFolder(type.folder), type.suggested + suffix),
    filters: [presetFilter(type)],
  });
  if (result.canceled || !result.filePath || doc.win.isDestroyed()) return null;
  const chosen = result.filePath;
  if (chosen.toLowerCase().endsWith(suffix.toLowerCase())) return chosen;
  // Preserve dots in a preset name. Converting an older name leaves its
  // JSON file intact. Confirm the real target if the native picker didn't.
  const target = chosen.replace(/\.(?:json|1stT|1stS|1stM)$/i, '') + suffix;
  if (fs.existsSync(target)) {
    const answer = await dialog.showMessageBox(doc.win, {
      type: 'question', message: 'Replace ' + path.basename(target) + '?',
      detail: 'A preset with this name already exists in ' + path.dirname(target) + '.',
      buttons: ['Cancel', 'Replace'], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (answer.response !== 1 || doc.win.isDestroyed()) return null;
  }
  return target;
}

function parseStyleSet(content) {
  const parsed = JSON.parse(content.replace(/^﻿/, ''));
  if (!parsed?.styles || typeof parsed.styles !== 'object' || Array.isArray(parsed.styles))
    throw Error('This file does not contain a style set.');
  return parsed;
}
async function readStyleSet(file) {
  return parseStyleSet(await fs.promises.readFile(file, 'utf8'));
}

function register(handleDocument) {
  handleDocument('styles:showSave', async (doc, json) => {
    try {
      const file = await chooseToSave(doc, stylePreset, 'Save styles');
      if (!file) return { canceled: true };
      await atomicWrite(file, json);
      return { path: file };
    } catch (err) {
      windows.reportError(doc, 'Could not save the styles', err.message);
      return { canceled: true };
    }
  });
  handleDocument('styles:showLoad', async doc => {
    try {
      const selected = await chooseToOpen(doc, stylePreset, 'Load styles');
      if (!selected) return { canceled: true };
      parseStyleSet(selected.content);
      return { canceled: false, path: selected.file, content: selected.content };
    } catch (err) {
      windows.reportError(doc, 'Could not open the styles', err.message);
      return { canceled: true };
    }
  });
  handleDocument('styles:chooseStartup', async doc => {
    const result = await dialog.showOpenDialog(doc.win, {
      title: 'Choose styles for new documents',
      defaultPath: portableFolder('Styles'), properties: ['openFile'], filters: [presetFilter(stylePreset)],
    });
    if (result.canceled || !result.filePaths.length) return { canceled: true };
    try {
      const file = result.filePaths[0];
      if (path.extname(file).toLowerCase() !== '.1sts') throw Error('Choose a .1stS file.');
      await readStyleSet(file);
      doc.chosenStyle = portableRelative(file);
      return { file: doc.chosenStyle };
    } catch (err) { return { error: err.message }; }
  });
  handleDocument('styles:newDocument', async doc => {
    if (doc.pendingImport || doc.restoring) return {};
    const file = preferences.settings.startupStyles;
    if (!file) return {};
    try { return { styles: await readStyleSet(path.resolve(portableBase(), file)) }; }
    catch (err) { return { error: 'Using default styles. Could not load ' + file + ': ' + err.message }; }
  });
  // The toolbar file is checked again in the window, which knows the commands.
  handleDocument('toolbar:showSave', async (doc, json) => {
    try {
      if (typeof json !== 'string' || json.length > 100000) throw Error('The toolbar is not valid.');
      const file = await chooseToSave(doc, toolbarPreset, 'Save toolbar');
      if (!file) return { canceled: true };
      await atomicWrite(file, json);
      return { name: path.basename(file) };
    } catch (error) { return { error: 'Could not save the toolbar. ' + error.message }; }
  });
  handleDocument('toolbar:showLoad', async doc => {
    try {
      const selected = await chooseToOpen(doc, toolbarPreset, 'Load toolbar');
      if (!selected) return { canceled: true };
      return { name: path.basename(selected.file), content: selected.content };
    } catch (error) { return { error: 'Could not load the toolbar. ' + error.message }; }
  });
  handleDocument('theme:load', async doc => {
    try {
      const selected = await chooseToOpen(doc, themePreset, 'Load theme');
      if (!selected) return { canceled: true };
      return { name: path.basename(selected.file), theme: validateTheme(JSON.parse(selected.content)) };
    } catch (error) { return { error: 'Could not load the theme. ' + error.message }; }
  });
  handleDocument('theme:save', async (doc, value) => {
    try {
      const data = validateTheme(value);
      const file = await chooseToSave(doc, themePreset, 'Save theme');
      if (!file) return { canceled: true };
      await atomicWrite(file, JSON.stringify(data, null, 2) + '\n');
      return { name: path.basename(file) };
    } catch (error) { return { error: 'Could not save the theme. ' + error.message }; }
  });
}

Object.assign(module.exports, { register, readStyleSet });
