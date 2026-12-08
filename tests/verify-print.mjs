// Export through the File menu. Only the save chooser and printer device are
// simulated here so a regression run can never send paper to a real printer.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { _electron } from 'playwright-core';

const out = resolve(process.env.FD_TEST_OUTPUT || mkdtempSync(join(tmpdir(), 'fd-print-')));
mkdirSync(out, { recursive: true });
const app = await _electron.launch({
  args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
  env: { ...process.env, FD_PORTABLE_DIR: mkdtempSync(join(tmpdir(), 'fd-print-profile-')) },
});
let checks = 0;
function check(label, ok) {
  assert.ok(ok, label);
  console.log('PASS ' + label);
  checks++;
}
async function menu(page, command) {
  const win = await app.browserWindow(page);
  const id = await win.evaluate(w => w.id);
  await win.dispose();
  await app.evaluate(({ BrowserWindow, Menu }, { id, command }) => {
    const win = BrowserWindow.fromId(id);
    win.focus();
    Menu.getApplicationMenu().getMenuItemById(command).click({}, win);
  }, { id, command });
}
async function pdf(page, name) {
  const filename = join(out, name + '.pdf');
  assert.ok(!existsSync(filename), 'Use an empty test folder for fresh print output.');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, filename);
  await menu(page, 'file-export-pdf');
  for (let i = 0; i < 150 && !existsSync(filename); i++) await page.waitForTimeout(60);
  assert.ok(existsSync(filename), filename);
}
async function select(page, from, to = from) {
  await page.evaluate(([from, to]) => {
    const e = window.__firstDraft.editor;
    e.commands.select(from, to);
    e.focus();
  }, [from, to]);
}
try {
  const p = await app.firstWindow();
  await p.waitForFunction(() => !!window.__firstDraft?.editor);
  const item = await app.evaluate(({ Menu }) => {
    const m = Menu.getApplicationMenu().getMenuItemById('file-print');
    return [m.label, m.accelerator];
  });
  check('File → Print has the Windows Ctrl+P shortcut', item.join('|') === 'Print…|CmdOrCtrl+P');
  await pdf(p, 'blank');
  check('Exporting a blank page preserves the pristine document', await p.evaluate(() => !window.__firstDraft.state.dirty));
  const lines = Array.from({ length: 127 }, (_, i) => 'L' + String(i + 1).padStart(3, '0') + ' Field interview transcript.');
  const sample = '<p>FirstMargin</p><p style="text-align:right">RightMargin</p><p>' + lines.join('<br>') + '</p><p>Notes follow.</p>';
  await p.evaluate(html => window.__firstDraft.editor.setHTML(html), sample);
  await select(p, 1, 7);
  await menu(p, 'edit-add-comment');
  const comment = p.locator('#fd-comment-bubble:popover-open');
  await comment.getByRole('textbox').fill('Private editorial comment');
  await comment.getByRole('button', { name: 'Done' }).click();
  await menu(p, 'edit-comments');
  for (const [id, message] of [['edit-insert-footnote', 'FootnoteProof'], ['edit-insert-endnote', 'EndnoteProof']]) {
    const last = await p.evaluate(() => window.__firstDraft.editor.state.doc.content.size - 1);
    await select(p, last);
    await menu(p, id);
    const popup = p.locator('#fd-note-panel:popover-open');
    await popup.getByRole('textbox').pressSequentially(message);
    await popup.getByRole('button', { name: 'Done' }).click();
  }
  await menu(p, 'edit-edit-endnote');
  check('Test draft has both the review sidebar and the note editor open',
    await p.locator('#fd-comments').isVisible() && await p.locator('#fd-note-panel:popover-open').isVisible());
  await pdf(p, 'long');
  await p.locator('#fd-note-panel').getByRole('button', { name: 'Done' }).click();
  await p.keyboard.press('Control+=');
  await p.keyboard.press('Control+=');
  await p.waitForFunction(() => window.__firstDraft.getZoom() > 1);
  await pdf(p, 'zoom');
  check('Export leaves the unsaved draft open at the chosen zoom', await p.evaluate(() => {
    const w = window.__firstDraft;
    return w.state.dirty && !w.state.path && w.getZoom() > 1;
  }));

  const next = app.waitForEvent('window');
  await menu(p, 'file-new');
  const second = await next;
  await second.waitForFunction(() => !!window.__firstDraft?.editor);
  await second.locator('#editor .ProseMirror').press('End');
  await second.keyboard.insertText('Independent one-page draft.');
  await pdf(second, 'one');
  await app.evaluate(({ BrowserWindow }) => {
    globalThis.printTestJobs = [];
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.getPrintersAsync = async () => [{ name: 'Test printer', displayName: 'Test printer', isDefault: true }];
      w.webContents.print = (options, callback) => {
        globalThis.printTestJobs.push({ id: w.id, options });
        callback(false, globalThis.printTestError || 'Print job canceled');
      };
    }
  });
  // 3.7.1: File → Print… opens that window's preview; its Print button
  // prints the document straight to the chosen printer.
  const documentIds = [];
  const previews = [];
  for (const page of [p, second]) {
    documentIds.push(await (await app.browserWindow(page)).evaluate(w => w.id));
    const opened = app.waitForEvent('window');
    await menu(page, 'file-print');
    const preview = await opened;
    await preview.waitForFunction(() => !document.getElementById('print').disabled);
    previews.push(preview);
  }
  for (const preview of previews) await preview.click('#print');
  for (let i = 0; i < 40 && await app.evaluate(() => globalThis.printTestJobs.length) < 2; i++) await second.waitForTimeout(50);
  let jobs = await app.evaluate(() => globalThis.printTestJobs);
  check('Print in each preview prints its own document as a Letter portrait job on the chosen printer',
    jobs.length === 2 && jobs[0].id === documentIds[0] && jobs[1].id === documentIds[1]
    && jobs.every(({options: o}) => o.pageSize === 'Letter' && o.landscape === false && o.silent === true && o.deviceName === 'Test printer' && o.copies === 1 && o.printBackground),
    JSON.stringify(jobs));
  await previews[1].locator('#status', { hasText: 'Could not print' }).waitFor();
  check('A failed print says so in the preview', true);
  await previews[1].click('#settings');
  for (let i = 0; i < 40 && await app.evaluate(() => globalThis.printTestJobs.length) < 3; i++) await second.waitForTimeout(50);
  jobs = await app.evaluate(() => globalThis.printTestJobs);
  check('More settings… opens the interactive printer dialog for that document', jobs[2]?.id === documentIds[1] && jobs[2].options.silent === false);
  check('Canceling the printer dialog keeps the manuscript open without an error',
    !await second.locator('#fd-notice').isVisible() && await second.evaluate(() => window.__firstDraft.state.dirty));
  await app.evaluate(() => { globalThis.printTestError = 'Printer is unavailable'; });
  await previews[1].click('#settings');
  await second.locator('#fd-notice[open]').waitFor();
  check('A printer failure is reported in its document window',
    (await second.locator('#fd-notice').innerText()).includes('Printer is unavailable') && !await p.locator('#fd-notice').isVisible());
  console.log(checks + ' print command checks passed. Layout fixtures: ' + out);
} finally {
  await app.evaluate(({app}) => app.exit(0)).catch(() => {});
}
