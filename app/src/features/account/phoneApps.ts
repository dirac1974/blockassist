import { Linking } from 'react-native';
import { isWeb } from '@/ui/theme';
import { dialable } from './phone';

export const EMERGENCY = 'tel:911';

/** "?&body=" is the one form that both iPhones and Android phones read. */
export const smsUrl = (phone: string | null, message: string) => `sms:${phone ? dialable(phone) : ''}?&body=${encodeURIComponent(message)}`;

/** Hands over to the phone or messages app. Nobody can tell from here whether it opened, so pages always say what to do if not. */
export function openPhoneApp(url: string): void {
  if (isWeb) window.location.href = url;
  else void Linking.openURL(url).catch(() => {});
}
