// Hold the saved file open in another Windows process, without sharing, while
// 1st Draft saves it.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';
import { unzipSync, strFromU8 } from 'fflate';
const dir = mkdtempSync(join(tmpdir(), 'lock-')), file = join(dir, 'Chapter 1.odt');
const exe = process.argv[2];
const app = await _electron.launch({ ...(exe ? { executablePath: resolve(exe), args: [] } : { args: [resolve('.')] }),
  env: { ...process.env, FD_PORTABLE_DIR: join(dir, 'app') } });
const p = await app.firstWindow();
await p.waitForFunction(() => window.__firstDraft);
console.log('RESULT versions', JSON.stringify(await app.evaluate(({ app }) => [app.getVersion(), process.versions.electron, app.isPackaged])));
await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, file);
const type = async t => { await p.locator('#editor .ProseMirror').click(); await p.keyboard.press('Control+End'); await p.keyboard.insertText(t); };
await type('One.'); console.log('first save', await p.evaluate(() => window.__firstDraft.save(true)));
for (const share of ['None', 'Read']) {
  await type(' ' + share + '.');
  const holder = spawn('powershell', ['-NoProfile', '-Command',
    `$f=[IO.File]::Open('${file}','Open','Read','${share}'); Write-Output held; Start-Sleep -Milliseconds 1000; $f.Close()`]);
  await new Promise(r => holder.stdout.once('data', r));
  const t = Date.now(), ok = await p.evaluate(() => window.__firstDraft.save());
  const notice = await p.evaluate(() => { const n = document.querySelector('#fd-notice[open]'); const t = n?.innerText; n?.close(); return t || null; });
  await new Promise(r => holder.exitCode === null ? holder.once('exit', r) : r());
  console.log('RESULT', share, 'saved', ok, 'after', Date.now() - t, 'ms; on disk', strFromU8(unzipSync(readFileSync(file))['content.xml']).includes(share + '.'), 'notice', JSON.stringify(notice));
}
await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
