import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { router, Stack, usePathname, useSegments, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LanguageProvider, useLanguage, useT, type Lang } from '@/i18n';
import { NotSaved, ServicesProvider, useServices } from '@/state';
import { CouldNotOpen } from '@/state/CouldNotOpen';
import { opener } from '@/state/services';
import { Announcer, PracticeRibbon, ThemeProvider, useTheme } from '@/ui';
import { useAppFonts } from '@/ui/fonts';
import { Opening } from '@/ui/Opening';
import { pageTitleKey } from '@/ui/pageTitles';
import { isWeb } from '@/ui/theme';
import { useWebStyles } from '@/ui/webStyles';

void SplashScreen.preventAutoHideAsync().catch(() => {});

const LANGUAGE_KEY = 'blockassist.language';
const phoneLanguage = (): Lang => (getLocales()[0]?.languageCode === 'es' ? 'es' : 'en');
/** Kept outside React for the page that shows when React breaks. */
let language: Lang = phoneLanguage();

export default function RootLayout() {
  const fonts = useAppFonts();
  const [lang, setLang] = useStoredLanguage();
  const ready = fonts !== 'waiting' && lang !== null;
  useEffect(() => { if (ready) void SplashScreen.hideAsync().catch(() => {}); }, [ready]);
  if (!ready) return isWeb ? <Opening /> : null; // phones still show the splash screen here
  return (
    <SafeAreaProvider>
      <LanguageProvider lang={lang} onChange={setLang}>
        <ServicesProvider fallback={isWeb ? <Opening /> : null}>
          <Shell fontsLoaded={fonts === 'ready'} />
        </ServicesProvider>
      </LanguageProvider>
    </SafeAreaProvider>
  );
}

function Shell({ fontsLoaded }: { fontsLoaded: boolean }) {
  const insets = useSafeAreaInsets();
  const { practice } = useServices().network.capabilities();
  return (
    <ThemeProvider fontsLoaded={fontsLoaded} practice={practice} topInset={practice ? 0 : insets.top}>
      <Pages topInset={insets.top} />
    </ThemeProvider>
  );
}

function Pages({ topInset }: { topInset: number }) {
  const { c, dark, practice, reducedMotion } = useTheme();
  useWebStyles();
  usePageTitle();
  useEffect(() => { if (!isWeb) void SystemUI.setBackgroundColorAsync(c.ground); }, [c.ground]);
  return (
    <View style={{ flex: 1, backgroundColor: c.ground }}>
      <StatusBar style={practice || dark ? 'light' : 'dark'} />
      {practice ? <PracticeRibbon inset={topInset} /> : null}
      <NotSaved />
      <View style={{ flex: 1 }}>
        <Stack screenOptions={{ headerShown: false, animation: reducedMotion ? 'none' : 'default', contentStyle: { backgroundColor: c.ground } }} />
      </View>
      <Announcer />
    </View>
  );
}

function usePageTitle() {
  const t = useT('common');
  const { lang } = useLanguage();
  const segments = useSegments();
  const path = usePathname();
  useEffect(() => {
    if (!isWeb) return;
    document.documentElement.lang = lang;
    document.title = `${t(pageTitleKey(segments))} · ${t('app.name')}`;
  }, [t, lang, segments, path]);
}

function useStoredLanguage(): [Lang | null, (lang: Lang) => void] {
  const [lang, setLang] = useState<Lang | null>(null);
  useEffect(() => {
    AsyncStorage.getItem(LANGUAGE_KEY)
      .then((stored) => setLang(stored === 'en' || stored === 'es' ? stored : phoneLanguage()))
      .catch(() => setLang(phoneLanguage()));
  }, []);
  useEffect(() => { if (lang) language = lang; }, [lang]);
  const change = useCallback((next: Lang) => {
    setLang(next);
    AsyncStorage.setItem(LANGUAGE_KEY, next).catch(() => {}); // still changes for this visit
  }, []);
  return [lang, change];
}

/** If a page breaks: plain words in the person's language and two ways on, outside the providers that may have broken. */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  const [working, setWorking] = useState(false);
  const startOver = () => {
    setWorking(true);
    opener.startOver().then(
      () => { if (isWeb) window.location.assign('/'); else { router.replace('/'); void retry(); } },
      () => setWorking(false),
    );
  };
  return (
    <SafeAreaProvider>
      <LanguageProvider lang={language} onChange={() => {}}>
        <CouldNotOpen broken working={working} failures={0} onTryAgain={() => void retry()} onStartOver={startOver} />
      </LanguageProvider>
    </SafeAreaProvider>
  );
}
