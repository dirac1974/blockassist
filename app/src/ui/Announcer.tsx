import { usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { onAnnounce } from './a11y';
import { isWeb } from './theme';

const GAP = 60; // the region is emptied first, so the same words are read twice
const STAYS = 5000; // long enough to be picked up; after that, old news would be found by someone reading the page

/** Two hidden live regions for announce() on web. Mounted once by the root layout. */
export function Announcer() {
  const polite = useRegion();
  const urgent = useRegion();
  const path = usePathname();
  useEffect(() => {
    onAnnounce((text, isUrgent) => (isUrgent ? urgent : polite).say(text));
    return () => onAnnounce(null);
  }, [polite.say, urgent.say]);
  useEffect(() => { polite.leave(); urgent.leave(); }, [path, polite.leave, urgent.leave]);
  if (!isWeb) return null;
  return (
    <>
      <Text role="status" aria-live="polite" style={styles.hidden}>{polite.text}</Text>
      <Text role="alert" aria-live="assertive" style={styles.hidden}>{urgent.text}</Text>
    </>
  );
}

function useRegion() {
  const [text, setText] = useState('');
  const waiting = useRef<string[]>([]);
  const saidAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const actions = useRef({
    /** Things said at the same moment are read one after the other. */
    say(next: string) {
      waiting.current.push(next);
      saidAt.current = Date.now();
      setText('');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        setText(waiting.current.join(' '));
        waiting.current = [];
        timer.current = setTimeout(() => setText(''), STAYS);
      }, GAP);
    },
    /** On a new page only what was said on the way there stays. */
    leave() { if (Date.now() - saidAt.current > 1000) setText(''); },
  }).current;
  return { text, ...actions };
}

const styles = StyleSheet.create({ hidden: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 } });
