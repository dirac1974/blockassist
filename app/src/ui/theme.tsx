import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, useColorScheme, useWindowDimensions, type TextStyle } from 'react-native';
import { dark, light, OVERPASS_SHIFT, size, type Colors, type Family } from './tokens';

export const isWeb = Platform.OS === 'web';

const LOADED: Record<Family, string> = {
  sign: 'Overpass_800ExtraBold',
  signBold: 'Overpass_700Bold',
  text: 'AtkinsonHyperlegibleNext_400Regular',
  textBold: 'AtkinsonHyperlegibleNext_700Bold',
  textHeavy: 'AtkinsonHyperlegibleNext_800ExtraBold',
};
const SYSTEM_WEIGHT: Record<Family, TextStyle['fontWeight']> = { sign: '800', signBold: '700', text: '400', textBold: '700', textHeavy: '800' };

export interface Theme {
  c: Colors;
  dark: boolean;
  wide: boolean; // the map fills the window and the panel docks at its left
  width: number;
  height: number;
  narrow: boolean; // a small phone: less room for ornament,
  short: boolean; // and for air between things
  low: boolean; // a phone on its side or a page zoomed to 400%: nothing but the tabs keeps its place, the rest scrolls
  textScale: number; // the reader's own text-size setting. Layouts stack from 1.5 up.
  webScale: number; // what Text multiplies sizes by. 1 on phones, where the system does it.
  reducedMotion: boolean;
  fontsLoaded: boolean;
  practice: boolean;
  topInset: number; // space a page must still leave at the top
  font: (family: Family) => TextStyle;
  signShift: number; // how far down to move Overpass so its capitals sit in the middle, in em
}

const ThemeContext = createContext<Theme | null>(null);

/** Browsers do not apply the reader's text size to px values, so read it from the root element. */
function useRootTextScale(): number {
  const read = () => (isWeb && typeof document !== 'undefined'
    ? Math.min(3, Math.max(1, parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1)) : 1);
  const [scale, setScale] = useState(read);
  useEffect(() => {
    if (!isWeb) return;
    const update = () => setScale(read());
    update();
    window.addEventListener('resize', update);
    window.addEventListener('focus', update);
    return () => { window.removeEventListener('resize', update); window.removeEventListener('focus', update); };
  }, []);
  return scale;
}

function useReducedMotionSetting(): boolean {
  const [reduced, setReduced] = useState(() => isWeb && typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => { if (live) setReduced(on); });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => { live = false; sub?.remove(); };
  }, []);
  return reduced;
}

interface ProviderProps { fontsLoaded: boolean; practice: boolean; topInset: number; children: ReactNode; scheme?: 'light' | 'dark' }

export function ThemeProvider({ fontsLoaded, practice, topInset, children, scheme }: ProviderProps) {
  const system = useColorScheme();
  const { width, height, fontScale } = useWindowDimensions();
  const webScale = useRootTextScale();
  const reducedMotion = useReducedMotionSetting();
  const isDark = (scheme ?? system) === 'dark';
  const theme = useMemo<Theme>(() => ({
    c: isDark ? dark : light,
    dark: isDark,
    wide: width >= size.wideFrom,
    width,
    height,
    narrow: width < size.narrowBelow,
    short: height < size.shortBelow,
    low: height < size.lowBelow,
    textScale: isWeb ? webScale : fontScale,
    webScale,
    reducedMotion,
    fontsLoaded,
    practice,
    topInset,
    signShift: fontsLoaded ? OVERPASS_SHIFT : 0,
    // The font files carry their own weight: asking for a weight as well makes browsers fake a bolder one.
    font: (family) => (fontsLoaded
      ? { fontFamily: isWeb ? `${LOADED[family]}, system-ui, sans-serif` : LOADED[family] }
      : { fontFamily: isWeb ? 'system-ui, sans-serif' : undefined, fontWeight: SYSTEM_WEIGHT[family] }),
  }), [isDark, width, height, fontScale, webScale, reducedMotion, fontsLoaded, practice, topInset]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('useTheme needs the ThemeProvider from src/app/_layout.tsx');
  return theme;
}
