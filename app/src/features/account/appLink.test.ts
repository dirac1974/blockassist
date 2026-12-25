import { expect, it } from 'vitest';
import { encodeQR } from 'qr';
import { decodeQR } from 'qr/decode.js';
import { account } from '../../i18n/account';
import { translator } from '../../i18n/dictionary';
import { appLink, nothingWrong } from './appLink';

const LINK = 'https://blockassist.example';

it('is the plain address from the setting', () => {
  for (const host of ['blockassist.example', null]) expect(appLink(LINK, host)).toBe(LINK);
  expect(appLink(` ${LINK}/ `, null)).toBe(LINK);
  expect(appLink('https://example.com/ride-app/', null)).toBe('https://example.com/ride-app/');
});

it('is nothing while no address is set, or a wrong one', () => {
  const wrong = [
    undefined, '', ' ', 'blockassist.example', 'http://blockassist.example', 'javascript:alert(1)', 'https://',
    `${LINK}?from=ana`, `${LINK}/?`, `${LINK}#ana`, `${LINK}/#`, 'https://ana@blockassist.example', 'https://ana:1@blockassist.example', `${LINK}/a b`,
    'https://localhost', 'https://localhost:8080', 'https://app.localhost', 'https://127.0.0.1', 'https://192.168.1.20', 'https://[::1]', 'https://my-computer', 'https://my-computer.local',
  ];
  for (const setting of wrong) expect(appLink(setting, null), String(setting)).toBeNull();
});

it('is nothing while the page runs on somebody’s own computer', () => {
  for (const host of ['localhost', 'app.localhost', '127.0.0.1', '192.168.1.20', '[::1]', 'my-computer', 'my-computer.local', '']) expect(appLink(LINK, host), host).toBeNull();
});

it('takes a closed share window for what it is, and everything else for a failure', () => {
  const named = (name: string) => Object.assign(new Error('x'), { name });
  expect([named('AbortError'), named('InvalidStateError')].map(nothingWrong)).toEqual([true, true]);
  expect([named('NotAllowedError'), named('DataError'), new Error('x'), null, undefined].map(nothingWrong)).toEqual([false, false, false, false, false]);
});

it('puts the link and nothing else into the square', () => {
  const rows = encodeQR(LINK, 'raw', { ecc: 'medium', border: 4 });
  const [scale, side] = [4, rows.length * 4];
  const data = new Uint8Array(side * side * 4).fill(255);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) if (rows[Math.floor(y / scale)]![Math.floor(x / scale)]) data.fill(0, (y * side + x) * 4, (y * side + x) * 4 + 3);
  expect(decodeQR({ width: side, height: side, data })).toBe(LINK);
});

const REWARD = {
  en: /reward|earn|bonus|credit|free|gift|win\b|points\b|discount|\$|money for|get paid/i,
  es: /recompensa|gana|premio|cr[eé]dito|gratis|regalo|bono|puntos?\b|descuento|\$/i,
};
it.each(['en', 'es'] as const)('promises nothing for an invitation, and tells the friend that it is practice (%s)', (lang) => {
  const lines = Object.entries(account[lang]).filter(([key]) => key.startsWith('invite.') || key === 'me.invite');
  expect(lines.length).toBeGreaterThan(10);
  expect(lines.filter(([, text]) => REWARD[lang].test(String(text)))).toEqual([]);
  const message = translator(account, lang)('invite.message', { link: LINK });
  expect(message).toContain(lang === 'en' ? 'only for practice: no real cars or money' : 'solo de práctica: sin autos ni dinero reales');
  expect(message.endsWith(` ${LINK}`)).toBe(true); // no dot after it, which some apps would take for a part of the link
});
