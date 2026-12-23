import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

const KEY = 'blockassist.driver.seen';
let known: string | null | undefined; // undefined: not read yet

/**
 * The last finished ride whose closing page the driver has left. Kept on the phone, so the page with the earnings,
 * or the news that the rider cancelled, is still there after the app was closed.
 */
export function useSeen(): { seen: string | null | undefined; markSeen: (rideId: string) => void } {
  const [seen, setSeen] = useState(known);
  useEffect(() => {
    if (known !== undefined) return;
    let here = true;
    void AsyncStorage.getItem(KEY).catch(() => null).then((stored) => {
      known ??= stored;
      if (here) setSeen(known);
    });
    return () => { here = false; };
  }, []);
  return {
    seen,
    markSeen(rideId) {
      known = rideId;
      setSeen(rideId);
      AsyncStorage.setItem(KEY, rideId).catch(() => {}); // still remembered for this visit
    },
  };
}
