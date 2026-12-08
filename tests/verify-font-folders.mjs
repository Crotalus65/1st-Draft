// 3.7.3: the Fonts folder is searched with every folder inside it, and its
// fonts are grouped the way Word groups them. A variable font is one family
// for its whole weight range, plus one family for each named weight outside
// Regular and Bold ("Crimson Pro Black"); a static file of the same face
// wins over the variable font's instance. Fixtures: tests/fonts (Crimson
// Pro, SIL Open Font License, tests/fonts/OFL.txt) and DejaVu Sans.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';

const profile = mkdtempSync(join(tmpdir(), 'fd-font-folders-'));
const fonts = join(profile, 'Fonts');
const put = (from, ...to) => { mkdirSync(join(fonts, ...to.slice(0, -1)), { recursive: true }); copyFileSync(from, join(fonts, ...to)); };
put(resolve('tests/fonts/CrimsonPro[wght].ttf'), 'Crimson Pro', 'CrimsonPro[wght].ttf');
put(resolve('tests/fonts/CrimsonPro-Black.woff2'), 'Crimson Pro', 'static', 'CrimsonPro-Black.woff2');
const dejavu = '/usr/share/fonts/truetype/dejavu/';
const haveDejaVu = existsSync(dejavu + 'DejaVuSans.ttf');
if (haveDejaVu) {
  put(dejavu + 'DejaVuSans.ttf', 'DejaVu Sans', 'DejaVuSans.ttf');
  put(dejavu + 'DejaVuSans-Bold.ttf', 'DejaVu Sans', 'DejaVuSans-Bold.ttf');
  put(dejavu + 'DejaVuSans-ExtraLight.ttf', 'DejaVu Sans', 'more', 'DejaVuSans-ExtraLight.ttf');
}

let checks = 0;
function check(label, ok, detail = '') {
  assert.ok(ok, label + (detail ? ' ' + detail : ''));
  console.log('PASS ' + label);
  checks++;
}

async function launch() {
  const app = await _electron.launch({
    args: [process.env.FD_TEST_ENTRY || '.', '--no-sandbox', '--disable-gpu'],
    env: { ...process.env, FD_PORTABLE_DIR: profile },
  });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.waitForFunction(() => window.__firstDraft?.editor);
  await page.waitForFunction(() => [...document.fonts].some(f => f.family.includes('Crimson')), null, { timeout: 15000 });
  await page.waitForTimeout(300);
  return { app, page, errors };
}

async function menuFamilies(page) {
  await page.locator('[data-item="fontFamily"]').first().click();
  await page.waitForTimeout(300);
  const names = await page.locator('[role="menu"][aria-label="Font"]:visible [role="menuitemradio"]:visible').allTextContents();
  await page.keyboard.press('Escape');
  return names.map(t => t.trim()).filter(t => t !== 'Default');
}

let { app, page, errors } = await launch();
try {
  const names = await menuFamilies(page);
  const crimson = ['Crimson Pro', 'Crimson Pro Black', 'Crimson Pro ExtraBold', 'Crimson Pro ExtraLight', 'Crimson Pro Light', 'Crimson Pro Medium', 'Crimson Pro SemiBold'];
  check('Fonts in folders inside Fonts are found', crimson.every(n => names.includes(n)), JSON.stringify(names));
  check('Regular and Bold are not separate entries', !names.some(n => /Crimson Pro (Regular|Bold)$/.test(n)), JSON.stringify(names));
  if (haveDejaVu) {
    check('A folder inside a font\'s folder is searched too', names.includes('DejaVu Sans Light'), JSON.stringify(names));
    check('A static family\'s Regular and Bold make one entry', names.filter(n => n.startsWith('DejaVu Sans')).length === 2, JSON.stringify(names));
  }
  const faces = await page.evaluate(() => [...document.fonts].map(f => ({ family: f.family.replace(/^"|"$/g, ''), weight: f.weight, style: f.style })));
  const black = faces.filter(f => f.family === 'Crimson Pro Black');
  check('The static Black file wins over the variable font\'s Black', black.length === 1 && black[0].weight === '400', JSON.stringify(black));
  check('The variable font covers every weight of Crimson Pro', faces.some(f => f.family === 'Crimson Pro' && f.weight === '200 900'), JSON.stringify(faces));

  const width = await page.evaluate(async () => {
    const measure = async (family, weight = 'normal') => {
      await document.fonts.load(`${weight} 40px "${family}"`, 'Hamburgefonstiv');
      const span = document.createElement('span');
      span.style.cssText = `font: ${weight} 40px "${family}"; position: absolute; white-space: nowrap`;
      span.textContent = 'Hamburgefonstiv Hamburgefonstiv';
      document.body.append(span);
      const w = span.getBoundingClientRect().width;
      span.remove();
      return Math.round(w * 10) / 10;
    };
    return { light: await measure('Crimson Pro Light'), at300: await measure('Crimson Pro', '300'), regular: await measure('Crimson Pro'),
      bold: await measure('Crimson Pro', 'bold'), black: await measure('Crimson Pro Black'), at900: await measure('Crimson Pro', '900'),
      lightBold: await measure('Crimson Pro Light', 'bold') };
  });
  check('"Crimson Pro Light" is drawn at weight 300', width.light === width.at300 && width.light !== width.regular, JSON.stringify(width));
  check('Bold Crimson Pro uses the variable font\'s real bold', width.bold !== width.regular, JSON.stringify(width));
  check('"Crimson Pro Black" is drawn black', width.black !== width.regular, JSON.stringify(width));

  // Text set in a weight family keeps it.
  await page.locator('#editor .ProseMirror').click();
  await page.keyboard.type('Title words');
  await page.keyboard.press('Control+A');
  await page.locator('[data-item="fontFamily"]').first().click();
  await page.locator('[role="menu"][aria-label="Font"]:visible [role="menuitemradio"]', { hasText: /^\s*Crimson Pro Light\s*$/ }).click();
  await page.waitForTimeout(200);
  const used = await page.evaluate(() => getComputedStyle([...document.querySelectorAll('#editor .ProseMirror p *')].find(e => e.textContent === 'Title words') || document.querySelector('#editor .ProseMirror p')).fontFamily);
  check('Text can be set in a named weight', /Crimson Pro Light/.test(used), used);
  const saved = JSON.parse(readFileSync(join(profile, 'Data', 'font-check.json'), 'utf8'));
  check('The faces are remembered with the folder\'s file list', saved.version === 2 && saved.faces.length === faces.length && saved.accepted.length === faces.length,
    JSON.stringify({ saved: saved.faces.length, faces: faces.length }));
  check('No page errors', errors.length === 0, errors.join('\n'));
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});

  ({ app, page, errors } = await launch());
  const again = await menuFamilies(page);
  check('The next launch lists the same fonts from Data', JSON.stringify(again) === JSON.stringify(names), JSON.stringify(again));
  const width2 = await page.evaluate(async () => {
    await document.fonts.load('40px "Crimson Pro Light"', 'H');
    const span = document.createElement('span');
    span.style.cssText = 'font: 40px "Crimson Pro Light"; position: absolute; white-space: nowrap';
    span.textContent = 'Hamburgefonstiv Hamburgefonstiv';
    document.body.append(span);
    const w = Math.round(span.getBoundingClientRect().width * 10) / 10;
    span.remove();
    return w;
  });
  check('And draws them the same way', width2 === width.light, JSON.stringify({ width2, light: width.light }));
  check('No page errors after relaunch', errors.length === 0, errors.join('\n'));
  console.log(`${checks} font folder checks passed.`);
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}
