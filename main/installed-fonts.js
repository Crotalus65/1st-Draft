// Enumerate family names once per process. Chromium renders the selected
// family by name. Installed font files are never copied into a document.
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const exec = promisify(execFile);

const windowsFamilies = `
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore
$names = @([System.Windows.Media.Fonts]::SystemFontFamilies | ForEach-Object { $_.Source })
$userDir = Join-Path $env:LOCALAPPDATA 'Microsoft\\Windows\\Fonts'
if (Test-Path -LiteralPath $userDir) {
  $uri = New-Object System.Uri($userDir + '\\')
  $names += @([System.Windows.Media.Fonts]::GetFontFamilies($uri) | ForEach-Object { ($_.Source -split '#')[-1] })
}
# Windows' own (GDI) family names too, so each separate weight such as
# "Crimson Pro Black" or "Noto Sans Medium" can be chosen on its own (3.7.3).
try {
  Add-Type -AssemblyName System.Drawing
  $names += @((New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name })
} catch { }
ConvertTo-Json -InputObject @($names | Sort-Object -Unique) -Compress
`;
async function enumerate() {
  const options = { windowsHide: true, timeout: 20000, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' };
  let names;
  if (process.platform === 'win32') {
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const {stdout} = await exec(exe, ['-NoLogo','-NoProfile','-NonInteractive','-Command',windowsFamilies], options);
    names = JSON.parse(stdout.replace(/^\uFEFF/, '').trim());
  } else {
    const {stdout} = await exec('fc-list', ['--format=%{family}\\n'], options);
    names = stdout.split('\n').flatMap(line => line.split(','));
  }
  const families = new Map();
  for (const name of names) {
    const family = name.trim();
    if (family && !family.startsWith('@')) families.set(family.toLowerCase(), family);
  }
  if (!families.size) throw Error('The operating system did not return any installed font families.');
  return [...families.values()].sort((a,b) => a.localeCompare(b, undefined, {sensitivity:'base'}));
}
let pending;
function installedFonts() {
  return pending ??= enumerate().catch(error => { pending = undefined; throw error; });
}
module.exports = { installedFonts };
