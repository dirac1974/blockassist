import { Link, useRouter, type Href } from 'expo-router';
import { Pressable, type GestureResponderEvent, type PressableProps } from 'react-native';
import { isWeb } from './theme';

export interface PressLinkProps extends Omit<PressableProps, 'role' | 'accessibilityRole' | 'onPress'> {
  to: Href;
  /** `navigate` goes back to a page that is already open instead of opening it again: for tabs. */
  how?: 'push' | 'navigate';
}

/**
 * Anything that opens a page. On web it is a real <a href>, so Enter, a new tab, copying the link and screen readers all work.
 * A Pressable with role="link" and no href does nothing on Enter: react-native-web leaves that key to the browser.
 */
export function PressLink({ to, how = 'push', ...rest }: PressLinkProps) {
  const router = useRouter();
  const go = (e: GestureResponderEvent) => {
    if (isWeb) {
      const click = e as unknown as MouseEvent;
      if (click.ctrlKey || click.metaKey || click.shiftKey || click.button > 0) return; // the browser opens it in a new tab or window
      click.preventDefault();
    }
    router[how](to);
  };
  return <Pressable {...rest} {...(isWeb ? { href: Link.resolveHref(to) } : null)} role="link" onPress={go} />;
}
