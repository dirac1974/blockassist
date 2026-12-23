import { Overpass_700Bold } from '@expo-google-fonts/overpass/700Bold';
import { Overpass_800ExtraBold } from '@expo-google-fonts/overpass/800ExtraBold';
import { useFonts } from 'expo-font';
import { useEffect, useState } from 'react';
import AtkinsonPlainZero_400Regular from '../../assets/fonts/AtkinsonPlainZero_400Regular.ttf';
import AtkinsonPlainZero_700Bold from '../../assets/fonts/AtkinsonPlainZero_700Bold.ttf';
import AtkinsonPlainZero_800ExtraBold from '../../assets/fonts/AtkinsonPlainZero_800ExtraBold.ttf'; // made by scripts/make-fonts.mjs

const PATIENCE = 3000; // ms before we show the app in the phone's own type

/** 'waiting' shows the opening sign; 'fallback' is a slow or broken download, and the app still works. */
export function useAppFonts(): 'waiting' | 'ready' | 'fallback' {
  const [loaded, error] = useFonts({
    AtkinsonPlainZero_400Regular, AtkinsonPlainZero_700Bold, AtkinsonPlainZero_800ExtraBold, Overpass_700Bold, Overpass_800ExtraBold,
  });
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), PATIENCE);
    return () => clearTimeout(timer);
  }, []);
  if (loaded) return 'ready';
  return error || late ? 'fallback' : 'waiting';
}
