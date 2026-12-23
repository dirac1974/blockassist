const digitsOf = (text: string) => text.replace(/\D/g, '');
const abroad = (text: string) => /^\s*\+(?!1)/.test(text);
/** Ten digits without the country code, or whatever was typed so far. */
const national = (text: string) => digitsOf(text).replace(/^1(?=\d{10}$)/, '');

/** "7025550134" becomes "(702) 555-0134". Anything unfinished or from abroad stays as typed. */
export function formatPhone(text: string): string {
  if (abroad(text)) return text.trim();
  const d = national(text);
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : text.trim();
}

/** Null when a text can be sent to it. U.S. area codes and exchanges start with 2 to 9. */
export function phoneProblem(text: string): 'short' | 'wrong' | null {
  if (/[^\d\s()+.-]/.test(text)) return 'wrong';
  if (abroad(text)) return /^\d{8,15}$/.test(digitsOf(text)) ? null : 'wrong';
  const d = national(text);
  if (d.length < 10) return 'short';
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? null : 'wrong';
}

/** The form phones dial and text: +17025550134. */
export const dialable = (text: string): string => (abroad(text) ? `+${digitsOf(text)}` : `+1${national(text)}`);
