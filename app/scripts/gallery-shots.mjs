// Photographs the component gallery and its sample pages, and fails on console errors or axe violations.
//   EXPO_PUBLIC_UI_GALLERY=1 npx expo export --platform web --output-dir <build>
//   node scripts/serve.mjs 8201 <build>
//   node scripts/gallery-shots.mjs http://localhost:8201 <folder for pictures> [scene,scene]
import { AxeBuilder } from '@axe-core/playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const [base = 'http://localhost:8201', out = 'gallery-shots', only] = process.argv.slice(2);
const SCENES = only?.split(',') ?? ['all', 'ride', 'price', 'searching', 'found', 'arrived', 'done', 'pin', 'problem', 'stands', 'receipt', 'me', 'empty', 'dialog', 'loading'];
const VIEWS = [
  { name: '390', width: 390, height: 844 },
  { name: '390-dark', width: 390, height: 844, dark: true },
  { name: '768', width: 768, height: 1024, pages: ['all', 'ride', 'price', 'dialog'] },
  { name: '1280', width: 1280, height: 800 },
  { name: '1280-dark', width: 1280, height: 800, dark: true, pages: ['all', 'ride', 'arrived', 'dialog'] },
  { name: '360-200pct', width: 360, height: 740, text: 200 },
];

const PART = 2000;

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let problems = 0;
const complain = (where, what) => { problems += 1; console.log(`FAIL ${where}: ${what}`); };

for (const view of VIEWS) {
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, colorScheme: view.dark ? 'dark' : 'light', deviceScaleFactor: view.width < 1000 ? 2 : 1, locale: 'en-US' });
  if (view.text) await context.addInitScript((text) => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${text}%`; }); }, view.text);
  for (const scene of SCENES.filter((s) => !view.pages || view.pages.includes(s))) {
    const where = `${scene} at ${view.name}`;
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') complain(where, `console ${m.type()}: ${m.text()}`); });
    page.on('pageerror', (e) => complain(where, `page error: ${e.message}`));
    await page.goto(`${base}/ui-gallery${scene === 'all' ? '' : `?scene=${scene}`}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[role=main]');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1300); // the sign turns once
    // Everything must fit the width: nothing cut off, no sideways scrolling.
    const cut = await page.evaluate(() => [...document.querySelectorAll('[role=main] *, [role=navigation] *, [role=dialog] *')].filter((el) => {
      if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return false;
      const box = el.getBoundingClientRect();
      if (box.width <= 1 || box.width === 0) return false;
      return box.left < -1 || box.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'hidden';
    }).map((el) => el.textContent.slice(0, 40)));
    if (cut.length) complain(where, `cut off: ${cut.join(' | ')}`);
    const broken = await page.evaluate(() => {
      const found = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        if (!node.parentElement?.offsetParent || node.parentElement.offsetWidth <= 1) continue;
        for (const m of node.textContent.matchAll(/[\p{L}\d’']+/gu)) {
          const range = document.createRange();
          range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
          if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) found.push(m[0]);
        }
      }
      return found;
    });
    if (broken.length) complain(where, `words broken in two: ${broken.join(', ')}`);
    const small = await page.evaluate(() => [...document.querySelectorAll('[role=button],[role=link],[role=radio],[role=switch],input,textarea')].filter((el) => {
      const box = (el.closest('[data-target]') ?? el).getBoundingClientRect();
      return box.width > 0 && (Math.round(box.height) < 56 || Math.round(box.width) < 56);
    }).map((el) => `${el.getAttribute('aria-label') ?? el.textContent} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`));
    if (small.length) complain(where, `smaller than 56: ${small.join(' | ')}`);
    const { violations } = await new AxeBuilder({ page }).analyze();
    for (const v of violations) complain(where, `axe ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.html.slice(0, 160)).join('\n     ')}`);
    await page.screenshot({ path: join(out, `${scene}-${view.name}.png`) });
    if (scene === 'all' || view.text) {
      const height = await page.evaluate(() => {
        const inner = [...document.querySelectorAll('*')].filter((el) => ['auto', 'scroll'].includes(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1);
        return inner.reduce((h, el) => h + el.scrollHeight - el.clientHeight, innerHeight);
      });
      await page.setViewportSize({ width: view.width, height });
      await page.waitForTimeout(300);
      // Chrome cannot photograph more than about 8000 px at double density in one go.
      for (let part = 0, y = 0; y < height; part += 1, y += PART) {
        await page.screenshot({ path: join(out, `${scene}-${view.name}-part${part + 1}.png`), clip: { x: 0, y, width: view.width, height: Math.min(PART, height - y) } });
      }
    }
    await page.close();
  }
  await context.close();
}

console.log(problems ? `${problems} problems` : 'No console messages, no axe violations, nothing cut off, all targets 56 or more');
process.exit(problems ? 1 : 0); // ends Chrome too; browser.close() sometimes never answers
