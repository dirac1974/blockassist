import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage, useT } from '@/i18n';
import { Button, ConfirmDialog, Notice, Text, ThemeProvider, size, space, useTheme } from '@/ui';
import { useAppFonts } from '@/ui/fonts';
import { isWeb } from '@/ui/theme';
import { useWebStyles } from '@/ui/webStyles';

interface Props { broken?: boolean; working: boolean; failures: number; onTryAgain: () => void; onStartOver: () => void }

/** Instead of the whole app, so it brings its own theme. `broken`: a page stopped working, rather than saved data that does not open. */
export function CouldNotOpen(props: Props) {
  const fonts = useAppFonts();
  const insets = useSafeAreaInsets();
  return (
    <ThemeProvider fontsLoaded={fonts === 'ready'} practice={false} topInset={insets.top}>
      <Page {...props} />
    </ThemeProvider>
  );
}

function Page({ broken = false, working, failures, onTryAgain, onStartOver }: Props) {
  const { c } = useTheme();
  const t = useT('common');
  const { lang } = useLanguage();
  const insets = useSafeAreaInsets();
  const [asking, setAsking] = useState(false);
  const title = t(broken ? 'error.title' : 'saved.title');
  useWebStyles();
  useEffect(() => {
    if (!isWeb) return;
    document.documentElement.lang = lang;
    document.title = `${title} · ${t('app.name')}`;
  }, [t, title, lang]);

  return (
    <View role="main" style={{ flex: 1, backgroundColor: c.panel }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1, justifyContent: 'center', alignSelf: 'center', width: '100%', maxWidth: size.dock, gap: space.xl,
          padding: space.page, paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xl,
        }}
      >
        <View style={{ gap: space.md }}>
          <Text variant="title" heading={1}>{title}</Text>
          <Text>{t(broken ? 'error.body' : 'saved.body')}</Text>
        </View>
        {failures > 1 && !working ? <Notice kind="warn" title={t('saved.still')} live key={failures} /> : null}
        <View style={{ gap: space.md }}>
          <Button label={t('action.tryAgain')} loading={working} onPress={onTryAgain} />
          <Button kind="secondary" label={t('saved.startOver')} onPress={() => setAsking(true)} />
        </View>
      </ScrollView>
      <ConfirmDialog
        open={asking} danger loading={working} title={t('saved.eraseTitle')} body={t('saved.eraseBody')}
        confirmLabel={t('saved.eraseYes')} cancelLabel={t('saved.eraseNo')} onConfirm={onStartOver} onClose={() => setAsking(false)}
      />
    </View>
  );
}
