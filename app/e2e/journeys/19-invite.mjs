import assert from 'node:assert/strict';
import { moveIn, rideHome, signOut } from '../lib/ways.mjs';

/** The build for journeys has this address: EXPO_PUBLIC_APP_LINK (app/README.md). Nobody can own a name that ends in .example. */
const LINK = 'https://blockassist.example';
const WORDS = {
  en: {
    row: 'Invite a friend', title: 'Invite a friend', send: 'Send the link', copy: 'Copy the link', copied: /^Copied$/, noWindow: 'The window for sending did not open', refused: 'The link was not copied', field: 'Link to this app',
    square: 'Square code with the link to this app', none: 'There is no link to send yet',
    message: `I am trying BlockAssist, an app for rides. It is only for practice: no real cars or money. You can open it here: ${LINK}`,
  },
  es: {
    row: 'Invitar a alguien', title: 'Invitar a alguien', send: 'Enviar el enlace', copy: 'Copiar el enlace', copied: /^Copiado$/, noWindow: 'No se abrió la ventana para enviar', refused: 'El enlace no se copió', field: 'Enlace a esta aplicación',
    square: 'Código cuadrado con el enlace a esta aplicación', none: 'Todavía no hay un enlace para enviar',
    message: `Estoy probando BlockAssist, una aplicación para pedir viajes. Es solo de práctica: sin autos ni dinero reales. Se abre aquí: ${LINK}`,
  },
};

/** Stands in for the share window and the clipboard of this computer, which belong to whoever runs the journeys. */
function phoneParts({ share, clipboard }) {
  window.handed = [];
  const answers = { sent: () => Promise.resolve(), closed: () => Promise.reject(new DOMException('closed', 'AbortError')), broken: () => Promise.reject(new DOMException('no', 'NotAllowedError')) };
  window.answer = share;
  Object.defineProperty(navigator, 'share', { configurable: true, value: share && ((data) => { window.handed.push(JSON.parse(JSON.stringify(data))); return answers[window.answer](); }) });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (text) => (clipboard ? (window.handed.push(text), Promise.resolve()) : Promise.reject(new DOMException('no', 'NotAllowedError'))) } });
}

async function visitor(run, { share = null, clipboard = true, published = true, ...how } = {}) {
  const p = await run.person({ ...(published ? { home: LINK } : null), ...how });
  await p.context.addInitScript(phoneParts, { share, clipboard });
  return p;
}

/** Moves in, in either language, and opens the page from Me. */
async function openInvite(p, w) {
  await moveIn(p);
  if (p.lang === 'es') await p.page.evaluate(() => localStorage.setItem('blockassist.language', 'es'));
  await p.open('/me');
  await p.tap(w.row);
  await p.heading(w.title).waitFor();
  assert.ok(!(await p.text(w.none).count()), `this build has no address. Build with EXPO_PUBLIC_APP_LINK=${LINK}`);
}
const handed = (p) => p.page.evaluate(() => window.handed);
const kept = (p) => p.page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));

export default [
  ...['en', 'es'].map((lang) => ({
    name: `Inviting a friend: the share window and copying, ${lang === 'en' ? 'in English' : 'in Spanish'}`,
    async go(run) {
      const w = WORDS[lang];
      const p = await visitor(run, { lang, share: 'closed', names: ['Ana'] });
      await openInvite(p, w);
      const before = await kept(p);
      await p.see('invite', w.title);
      await p.inSight({ [w.send]: p.control(w.send), [w.copy]: p.control(w.copy) });

      await p.tap(w.send);
      await p.still();
      assert.equal(await p.page.getByRole('alert').filter({ hasText: /./ }).count(), 0, 'a closed share window looks like an error');
      assert.equal(await p.text(w.noWindow).count(), 0);
      await p.page.evaluate(() => { window.answer = 'broken'; });
      await p.tap(w.send);
      await p.reads(w.noWindow);
      await p.inspect('invite-no-window');
      await p.page.evaluate(() => { window.answer = 'sent'; });
      await p.tap(w.send);
      await p.text(w.noWindow).waitFor({ state: 'hidden' });
      await p.tap(w.copy);
      await p.text(w.copied).waitFor();
      await p.inspect('invite-copied');

      const [first, second, third, copied] = await handed(p);
      for (const shared of [first, second, third]) assert.deepEqual(shared, { text: w.message }, 'the share window got something else');
      assert.equal(copied, LINK);
      assert.equal(await kept(p), before, 'the app kept something about an invitation');
    },
  })),
  {
    name: 'Inviting a friend: the same link whoever sends it, and the friend starts at the welcome page',
    async go(run) {
      const w = WORDS.en;
      const p = await visitor(run);
      await openInvite(p, w);
      await p.tap(w.copy);
      await p.reads(w.copied);
      const [first] = await handed(p);
      await p.open('/ride');
      await rideHome(p);
      await signOut(p);
      await p.context.clearCookies();
      await p.page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      await openInvite(p, w); // as good as another phone
      await p.tap(w.copy);
      await p.reads(w.copied);
      assert.deepEqual([first, ...await handed(p)], [LINK, LINK]);

      const friend = await run.person({ home: LINK });
      await friend.page.goto(first);
      await friend.at('/welcome');
      await friend.control('Continue in English').waitFor();
      assert.deepEqual(new URL(friend.page.url()).search, '');
      assert.ok(!/invit|friend/i.test(await friend.allText()), 'the welcome page speaks of an invitation');
    },
  },
  ...['wide', 'dark', 'small'].map((way) => ({
    name: `Inviting a friend without a share window: copying is the main button, ${way}`,
    async go(run) {
      const w = WORDS.en;
      const p = await visitor(run, { way });
      await openInvite(p, w);
      assert.equal(await p.has(w.send), false);
      await p.see('invite-copy-only', w.title);
      await p.inSight({ [w.copy]: p.control(w.copy) });
      await p.pressOn(w.copy);
      await p.reads(w.copied);
      const square = p.page.getByRole('img', { name: w.square });
      await square.scrollIntoViewIfNeeded();
      const { x, width } = await square.boundingBox();
      assert.ok(width >= 200 && x >= 0 && x + width <= p.page.viewportSize().width, `the square is ${width} wide at ${x}`);
      await p.inspect('invite-square');
    },
  })),
  ...['en', 'es'].map((lang) => ({
    name: `Inviting a friend where copying is refused: the link is marked, ${lang === 'en' ? 'in English' : 'in Spanish'}`,
    async go(run) {
      const w = WORDS[lang];
      const p = await visitor(run, { lang, clipboard: false, names: ['Ana'] });
      await openInvite(p, w);
      await p.tap(w.copy);
      await p.reads(w.refused);
      assert.equal(await p.text(w.copied).count(), 0);
      const field = p.page.getByLabel(w.field, { exact: true });
      const marked = () => field.evaluate((el) => (document.activeElement === el ? el.value.slice(el.selectionStart, el.selectionEnd) : null));
      await p.still();
      assert.equal(await marked(), LINK, 'the link is not marked, ready to copy');
      assert.ok(await field.evaluate((el) => el.readOnly), 'the link can be changed, and a phone opens its keyboard over it');
      await p.see('invite-refused', w.title);
    },
  })),
  ...['en', 'es'].map((lang) => ({
    name: `Inviting a friend while the app has no address: no link, but a way to try it here, ${lang === 'en' ? 'in English' : 'in Spanish'}`,
    async go(run) {
      const w = WORDS[lang];
      const p = await visitor(run, { lang, published: false, share: 'sent', names: ['Ana'] }); // at 127.0.0.1, as on anybody's own computer
      await moveIn(p);
      if (lang === 'es') await p.page.evaluate(() => localStorage.setItem('blockassist.language', 'es'));
      await p.open('/me');
      await p.tap(w.row);
      await p.reads(w.none);
      await p.see('invite-no-link', w.title);
      assert.ok(!(await p.has(w.send)) && !(await p.has(w.copy)) && !(await p.page.getByRole('img', { name: w.square }).count()), 'there is something to hand out');
      assert.ok(!/https?:|localhost|127\.0|blockassist\.example/.test(await p.page.evaluate(() => document.body.innerText)), 'the page shows an address');
      await p.tap(lang === 'en' ? 'Go to “Me”' : 'Ir a “Yo”');
      await p.at('/me');
      await p.control(lang === 'en' ? 'Sign out' : 'Salir de la cuenta').waitFor();
    },
  })),
];
