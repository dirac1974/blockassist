import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { onAnnounce } from './a11y';
import { isWeb } from './theme';

/** Two hidden live regions for announce() on web. Mounted once by the root layout. */
export function Announcer() {
  const [polite, setPolite] = useState('');
  const [urgent, setUrgent] = useState('');
  useEffect(() => {
    onAnnounce((text, isUrgent) => {
      const set = isUrgent ? setUrgent : setPolite;
      set('');
      setTimeout(() => set(text), 60); // emptied first, so the same words are read twice
    });
    return () => onAnnounce(null);
  }, []);
  if (!isWeb) return null;
  return (
    <>
      <Text role="status" aria-live="polite" style={styles.hidden}>{polite}</Text>
      <Text role="alert" aria-live="assertive" style={styles.hidden}>{urgent}</Text>
    </>
  );
}

const styles = StyleSheet.create({ hidden: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 } });
