import { useEffect, useRef, type RefObject } from 'react';
import { AccessibilityInfo, type AccessibilityState, type HostInstance, type KeyDownEvent } from 'react-native';
import { isWeb } from './theme';

type Listener = (text: string, urgent: boolean) => void;
let listener: Listener | null = null;
export const onAnnounce = (next: Listener | null) => { listener = next; };

/** Read something out without moving the reader. For changes that are not already in a live region. */
export function announce(text: string, options: { urgent?: boolean } = {}) {
  if (isWeb) listener?.(text, options.urgent ?? false);
  else AccessibilityInfo.announceForAccessibility(text);
}

/**
 * "Unavailable" for a control that stays focusable, so people can find out why.
 * On web it sets the attribute itself: react-native-web would add the native `disabled`,
 * which removes the button from the keyboard order.
 */
export function useUnavailable(off: boolean): { ref: RefObject<HostInstance | null>; accessibilityState: AccessibilityState } {
  const ref = useRef<HostInstance>(null);
  useEffect(() => {
    if (!isWeb) return;
    const node = ref.current as unknown as HTMLElement | null;
    if (off) node?.setAttribute('aria-disabled', 'true');
    else node?.removeAttribute('aria-disabled');
  }, [off]);
  return { ref, accessibilityState: { disabled: off } };
}

/** Space activates radios and switches too; react-native-web only does it for buttons. */
export const onSpace = (act: () => void) => (e: KeyDownEvent) => {
  if (isWeb && e.nativeEvent.key === ' ') { e.preventDefault(); act(); }
};
