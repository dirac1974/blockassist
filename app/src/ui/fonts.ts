import { AtkinsonHyperlegibleNext_400Regular } from '@expo-google-fonts/atkinson-hyperlegible-next/400Regular';
import { AtkinsonHyperlegibleNext_700Bold } from '@expo-google-fonts/atkinson-hyperlegible-next/700Bold';
import { AtkinsonHyperlegibleNext_800ExtraBold } from '@expo-google-fonts/atkinson-hyperlegible-next/800ExtraBold';
import { Overpass_700Bold } from '@expo-google-fonts/overpass/700Bold';
import { Overpass_800ExtraBold } from '@expo-google-fonts/overpass/800ExtraBold';
import { useFonts } from 'expo-font';
import { useEffect, useState } from 'react';

const PATIENCE = 3000; // ms before we show the app in the phone's own type

/** 'waiting' shows the opening sign; 'fallback' is a slow or broken download, and the app still works. */
export function useAppFonts(): 'waiting' | 'ready' | 'fallback' {
  const [loaded, error] = useFonts({
    AtkinsonHyperlegibleNext_400Regular, AtkinsonHyperlegibleNext_700Bold, AtkinsonHyperlegibleNext_800ExtraBold, Overpass_700Bold, Overpass_800ExtraBold,
  });
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), PATIENCE);
    return () => clearTimeout(timer);
  }, []);
  if (loaded) return 'ready';
  return error || late ? 'fallback' : 'waiting';
}
