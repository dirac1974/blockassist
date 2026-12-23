/** Opens the phone's dialer. The person still has to press the call button there. */
export const CALL_911 = 'tel:911';

/** A message the person can edit before sending. iPhones and other phones write several receivers differently. */
export function textLink(phones: readonly string[], words: string, isApple: boolean): string {
  const to = phones.map((p) => p.replace(/[^\d+]/g, '')).filter(Boolean);
  const body = `body=${encodeURIComponent(words)}`;
  if (isApple) return to.length > 1 ? `sms:/open?addresses=${to.join(',')}&${body}` : `sms:${to[0] ?? ''}&${body}`;
  return `sms:${to.join(',')}?${body}`;
}
