import { useEffect } from 'react';
import { isWeb, useTheme } from './theme';

/** Page ground, native control colours and one focus ring for the whole web app. */
export function useWebStyles() {
  const { c, dark } = useTheme();
  useEffect(() => {
    if (!isWeb) return;
    let el = document.getElementById('ui-styles') as HTMLStyleElement | null;
    if (!el) { el = document.createElement('style'); el.id = 'ui-styles'; document.head.appendChild(el); }
    el.textContent = `
      :root { color-scheme: ${dark ? 'dark' : 'light'}; }
      html, body { background: ${c.ground}; -webkit-text-size-adjust: 100%; }
      [dir=auto] { text-wrap-style: pretty; }
      [role=heading] { text-wrap-style: balance; }
      :focus { outline: none; }
      :focus-visible { outline: 4px solid ${c.focus} !important; outline-offset: 3px; box-shadow: 0 0 0 3px ${c.focusGap}; }
      [role=heading]:focus-visible, main:focus-visible, [data-focus=none]:focus-visible { outline: none !important; box-shadow: none; }
      [data-focus=inside]:focus-visible { outline-offset: -4px; box-shadow: none; }
      input::placeholder, textarea::placeholder { color: ${c.soft}; opacity: 1; }
      textarea { field-sizing: content; }
      ::selection { background: ${c.you}; color: ${c.onYou}; }
    `;
  }, [c, dark]);
}
