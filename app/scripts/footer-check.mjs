// The main action must stay where it is and take a tap, whatever the window height.
// Usage, with a gallery build served: node scripts/footer-check.mjs http://localhost:8201
import { chromium } from 'playwright-core';

const base = process.argv[2] ?? 'http://localhost:8201';
const HEIGHTS = [740, ...Array.from({ length: 21 }, (_, i) => 500 + i * 20)];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let bad = 0;
for (const text of [200, 100]) {
  for (const scene of ['price', 'searching', 'done', 'problem']) {
    const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
    await page.addInitScript((pct) => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${pct}%`; }), text);
    await page.goto(`${base}/ui-gallery?scene=${scene}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[role=main]');
    for (const height of HEIGHTS) {
      await page.setViewportSize({ width: 360, height });
      await page.waitForTimeout(150);
      const moves = await page.evaluate(() => new Promise((done) => {
        let count = 0;
        const watch = new MutationObserver((list) => { count += list.length; });
        watch.observe(document.querySelector('[role=main]'), { childList: true, subtree: true });
        setTimeout(() => { watch.disconnect(); done(count); }, 200);
      }));
      const tapped = await page.getByRole('button').last().click({ trial: true, timeout: 5000 }).then(() => true, () => false);
      if (moves || !tapped) { bad += 1; console.log(`FAIL ${scene} ${text}% 360x${height}: ${moves} changes at rest, button ${tapped ? 'can' : 'cannot'} be tapped`); }
    }
    await page.close();
  }
}
await browser.close();
console.log(bad ? `${bad} problems` : `Footer stays put and takes a tap at ${HEIGHTS.length} heights, 4 pages, 100% and 200% text`);
process.exitCode = bad ? 1 : 0;
