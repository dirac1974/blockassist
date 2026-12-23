// Runs inside the page: measures what is on the screen now and returns a list of what is wrong.

/** Controls that may be smaller than 56x56, each with its reason. Nothing else may. */
export const SMALL_ON_PURPOSE = [
  { selector: '[data-testid="ride-map"] a[href*="openstreetmap.org"], [data-testid="ride-map"] a[href*="openmaptiles.org"], [data-testid="ride-map"] a[href*="openfreemap.org"]', reason: 'map credit: the license asks for the link, nobody needs it to ride' },
];

export function look({ small, large }) {
  const wrong = [];
  const say = (kind, what) => wrong.push(`${kind}: ${what}`);
  const short = (text) => { const t = text.replace(/\s+/g, ' ').trim(); return t.length > 60 ? `${t.slice(0, 60)}...` : t; };
  const seen = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const alpha = (color) => { const n = color.match(/[\d.]+/g) ?? []; return color === 'transparent' ? 0 : n.length > 3 ? Number(n[3]) : 1; };
  const width = document.documentElement.clientWidth;

  // --- Nothing scrolls sideways ---
  for (const el of document.querySelectorAll('*')) {
    if (el.scrollWidth <= el.clientWidth + 1 || !el.clientWidth) continue;
    const how = getComputedStyle(el).overflowX;
    if ((el === document.documentElement || el === document.body || how === 'auto' || how === 'scroll') && seen(el)) say('scrolls sideways', `<${el.tagName.toLowerCase()}> is ${el.clientWidth} wide with ${el.scrollWidth} inside`);
  }

  // --- Controls: big enough, on the screen, and with a name ---
  const controls = 'a[href], button, input, textarea, select, [role=button], [role=link], [role=radio], [role=switch], [role=tab], [role=checkbox]';
  for (const el of document.querySelectorAll(controls)) {
    if (!seen(el) || el.closest('[aria-hidden=true]')) continue;
    const box = el.getBoundingClientRect();
    const name = short(el.getAttribute('aria-label') || el.textContent || el.tagName);
    if (box.left < -1 || box.right > width + 1) say('control off the side', `"${name}" from ${Math.round(box.left)} to ${Math.round(box.right)} of ${width}`);
    if (small.some((s) => el.matches(s))) continue;
    if (box.width < 55.5 || box.height < 55.5) say('small control', `"${name}" is ${box.width.toFixed(0)}x${box.height.toFixed(0)}`);
  }

  // --- No words cut off ---
  const decoration = '[data-testid="ride-map"] [aria-hidden=true], svg';
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    if (!node.data.trim() || !el || !seen(el) || el.closest(decoration)) continue;
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    const at = getComputedStyle(el);
    const words = short(node.data);
    if (at.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) say('words cut off', `"${words}" ends in dots`);
    if (at.webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 2) say('words cut off', `"${words}" does not fit in ${at.webkitLineClamp} lines`);
    let sideways = false;
    let upright = false;
    for (let up = el; up && up !== document.documentElement; up = up.parentElement) {
      const box = up.getBoundingClientRect();
      if (box.width <= 2 && box.height <= 2) { sideways = upright = true; break; } // only for screen readers
      const { overflowX, overflowY } = getComputedStyle(up);
      if (overflowY === 'auto' || overflowY === 'scroll') upright = true; // can be scrolled to
      const cutX = !sideways && (overflowX === 'hidden' || overflowX === 'clip') && lines.some((r) => r.left < box.left - 2 || r.right > box.right + 2);
      const cutY = !upright && (overflowY === 'hidden' || overflowY === 'clip') && lines.some((r) => r.top < box.top - r.height * 0.25 || r.bottom > box.bottom + r.height * 0.25);
      if (cutX || cutY) { say('words cut off', `"${words}" at the ${cutX ? 'side' : 'top or bottom'} of its box`); sideways = upright = true; break; }
    }
    if (!sideways && lines.some((r) => r.left < -1 || r.right > width + 1)) say('words cut off', `"${words}" runs off the screen`);
  }
  for (const el of document.querySelectorAll('textarea')) {
    if (seen(el) && el.scrollHeight > el.clientHeight + 3) say('words cut off', `the text box "${el.getAttribute('aria-label')}" shows ${el.clientHeight} of ${el.scrollHeight} pixels of what is in it`);
  }

  // --- The practice label ---
  const label = document.querySelector('[role=region][aria-label="Practice mode"], [role=region][aria-label="Modo de práctica"]');
  const box = label?.getBoundingClientRect();
  if (!label || !seen(label) || !label.textContent.trim()) say('practice label', 'is not there');
  else if (box.top < 0 || box.left < 0 || box.right > width + 1 || box.bottom > innerHeight) say('practice label', 'is not completely on the screen');
  else {
    const covered = [0.25, 0.5, 0.75].some((x) => [0.3, 0.7].some((y) => {
      for (const el of document.elementsFromPoint(box.left + box.width * x, box.top + box.height * y)) {
        if (label.contains(el)) return false;
        if (alpha(getComputedStyle(el).backgroundColor) > 0.9) return true;
      }
      return true;
    }));
    if (covered) say('practice label', 'is covered by something');
  }

  if (!document.title.trim()) say('page title', 'is empty');
  return large ? wrong.map((w) => `at 360 wide with 200% text, ${w}`) : wrong;
}

/** Every word a person sees or hears on this screen: text, names of controls, pictures and boxes, and the page title. */
export function wordsOnScreen() {
  const said = new Set([document.title]);
  const seen = (el) => el.checkVisibility({ visibilityProperty: true });
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.data.trim() && node.parentElement && !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(node.parentElement.tagName) && seen(node.parentElement)) said.add(node.data.trim());
  }
  for (const el of document.querySelectorAll('[aria-label], [placeholder], [alt], [title]')) {
    if (!seen(el)) continue;
    const names = el.closest('[aria-hidden=true]') ? ['placeholder', 'title'] : ['aria-label', 'placeholder', 'alt', 'title']; // nobody hears the others
    for (const name of names) if (el.getAttribute(name)?.trim()) said.add(el.getAttribute(name).trim());
  }
  for (const el of document.querySelectorAll('input, textarea')) if (seen(el) && el.value.trim()) said.add(el.value.trim());
  return [...said];
}

/** Resolves when nothing that can be pressed or read has moved for this many frames. */
export function still(frames) {
  const picture = () => [...document.querySelectorAll('h1, h2, h3, button, a, input, textarea, [role=button], [role=link], [role=radio], [role=switch], [role=img]')].map((el) => {
    if (el.closest('[aria-hidden=true], [data-testid="ride-map"]')) return '';
    const r = el.getBoundingClientRect();
    const turning = el.role === 'img' ? getComputedStyle(el.firstElementChild ?? el).transform : ''; // the street sign flips once
    return `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}${turning}`;
  }).join('|');
  return new Promise((resolve) => {
    const end = performance.now() + 3000;
    let before = '';
    let same = 0;
    const frame = () => {
      const after = picture();
      same = after === before ? same + 1 : 0;
      before = after;
      if (same >= frames || performance.now() > end) resolve(); else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
