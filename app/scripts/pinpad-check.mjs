// The driver types the rider's number: the whole pad must be on the screen, and its keys must not move when a number is wrong.
// Usage, with a build served: node scripts/pinpad-check.mjs http://localhost:8201 [folder for pictures]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { signIn } from './sign-in.mjs';

const [base = 'http://localhost:8201', out] = process.argv.slice(2);
if (out) mkdirSync(out, { recursive: true });
const WORDS = {
  en: { hello: 'Continue in English', name: 'First name', next: 'Continue', role: 'I drive', start: 'Start practicing', online: 'Go online', accept: 'Accept this ride', skip: 'Skip ahead', here: 'I’m here', isHere: /is here$/, wrong: /did not match/, erase: 'Erase' },
  es: { hello: 'Seguir en español', name: 'Nombre', next: 'Continuar', role: 'Yo manejo', start: 'Empezar a practicar', online: 'Conectarme', accept: 'Aceptar este viaje', skip: 'Adelantar', here: 'Ya llegué', isHere: /ya está aquí$/, wrong: /^No coincidió/, erase: 'Borrar' },
};
const SIZES = [[390, 844], [360, 740], [390, 700], [360, 640]];
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const problems = [];

for (const [lang, w] of Object.entries(WORDS)) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: lang === 'es' ? 'es-US' : 'en-US', reducedMotion: 'reduce', deviceScaleFactor: 2 });
  context.setDefaultTimeout(60_000);
  await context.route((to) => to.origin !== new URL(base).origin, (route) => route.abort());
  const page = await context.newPage();
  const button = (name) => page.getByRole('button', { name }).filter({ visible: true }).first();
  await page.goto(base);
  await button(w.hello).click();
  await signIn(page, lang);
  await page.getByRole('textbox', { name: w.name }).fill('Rosa');
  for (const name of [w.next, w.role, w.start, w.online, w.accept, w.skip, w.here, w.isHere]) await button(name).click();

  // Where every key is, and whether the finger would hit it and not the tab bar.
  const keys = () => page.evaluate((erase) => [...document.querySelectorAll('[role=button], button')]
    .filter((el) => el.checkVisibility() && (/^\d$/.test(el.getAttribute('aria-label') ?? '') || el.innerText.trim() === erase))
    .map((el) => {
      const { left, top, right, bottom } = el.getBoundingClientRect();
      const free = [[left + 8, top + 3], [right - 8, bottom - 3]].every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
      return { name: el.getAttribute('aria-label') ?? erase, top: Math.round(top), height: Math.round(bottom - top), free };
    }), w.erase);
  const look = async (when, size, before) => {
    const now = await keys();
    const wrong = (what, keys) => { if (keys.length) problems.push(`${lang} ${size} ${when}: ${what} ${keys.map((k) => k.name).join(' ')}`); };
    if (now.length !== 11) wrong('not 11 keys but', now);
    wrong('partly covered:', now.filter((k) => !k.free));
    wrong('lower than 56:', now.filter((k) => k.height < 56));
    wrong('moved:', now.filter((k) => before && before.find((was) => was.name === k.name)?.top !== k.top));
    if (out) await page.screenshot({ path: join(out, `pad-${lang}-${size}-${when.replaceAll(' ', '-')}.png`) });
    return now;
  };
  await button('1').waitFor();
  const shown = page.locator('[role=img]').filter({ visible: true, hasText: /\d{4}/ }).first();
  const pin = (await shown.innerText()).match(/\d{4}/)[0]; // the simulated rider reads it out
  const wrong = pin === '1234' ? '4321' : '1234';
  for (const [width, height] of SIZES) {
    const size = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    const rest = await look('at rest', size);
    for (const digit of wrong.slice(0, 2)) await button(digit).click();
    await look('typing', size, rest);
    for (const digit of wrong.slice(2)) await button(digit).click();
    await page.getByRole('alert').filter({ hasText: w.wrong }).waitFor();
    await page.waitForTimeout(300);
    await look('wrong', size, rest);
    await button('1').click();
    await look('typing again', size, rest);
    await button(w.erase).click();
  }
  await context.close();
}
await browser.close();
for (const problem of problems) console.log(`FAIL ${problem}`);
console.log(problems.length ? `${problems.length} problems` : `The number pad is whole and still at ${SIZES.map((s) => s.join('x')).join(' and ')}, in English and Spanish`);
process.exitCode = problems.length ? 1 : 0;
