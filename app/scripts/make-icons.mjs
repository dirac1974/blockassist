// Draws the app icon, splash mark and favicon from one drawing. Usage: node scripts/make-icons.mjs
// The mark: a blank street sign on its post with a marigold arrow, "this way". Keep in step with src/ui/Opening.tsx.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const GREEN = '#0B5943', MARIGOLD = '#FFC21A', METAL = '#C3CCC8';
const mark = `
  <rect x="45" y="4" width="10" height="94" rx="2.5" fill="${METAL}"/>
  <rect x="2" y="14" width="96" height="58" rx="10" fill="#FFFFFF"/>
  <rect x="6.5" y="18.5" width="87" height="49" rx="6.5" fill="${GREEN}"/>
  <path d="M26 43H72M60 31L72 43L60 55" fill="none" stroke="${MARIGOLD}" stroke-width="9.5" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="50" cy="26" r="2.8" fill="${METAL}"/><circle cx="50" cy="60" r="2.8" fill="${METAL}"/>`;
const small = `
  <rect x="2" y="18" width="96" height="64" rx="14" fill="${GREEN}"/>
  <path d="M24 50H74M54 30L74 50L54 70" fill="none" stroke="${MARIGOLD}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>`;

/** `share` of the square that the drawing fills; Android crops up to a third of the foreground, so it stays small there. */
const picture = (size, share, ground, drawing = mark) => {
  const side = size * share, at = (size - side) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${ground ? `<rect width="${size}" height="${size}" fill="${ground}"/>` : ''}<svg x="${at}" y="${at}" width="${side}" height="${side}" viewBox="0 0 100 100">${drawing}</svg></svg>`;
};
const FILES = {
  'icon.png': [1024, picture(1024, 0.74, GREEN)],
  'android-icon-foreground.png': [1024, picture(1024, 0.5, null)],
  'splash-icon.png': [512, picture(512, 1, null)],
  'favicon.png': [96, picture(96, 1, null, small)],
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
for (const [name, [size, svg]] of Object.entries(FILES)) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}svg{display:block}</style>${svg}`);
  writeFileSync(fileURLToPath(new URL(`../assets/images/${name}`, import.meta.url)), await page.screenshot({ omitBackground: true }));
}
await browser.close();
