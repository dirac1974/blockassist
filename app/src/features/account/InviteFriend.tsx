import { setStringAsync } from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Share, View } from 'react-native';
import { useT } from '@/i18n';
import { useMe } from '@/state';
import { Button, Notice, Screen, Section, Text, TextField, radius, space, useTheme } from '@/ui';
import { isWeb } from '@/ui/theme';
import { appLink, nothingWrong } from './appLink';
import { SignInFirst } from './SignInFirst';
import { SquareCode } from './SquareCode';

const LINK = appLink(process.env.EXPO_PUBLIC_APP_LINK, isWeb ? window.location.hostname : null);
// In a browser expo-clipboard says that it copied even if the browser refused, so the browser is asked directly.
const copyText = async (text: string): Promise<boolean> => (isWeb ? navigator.clipboard.writeText(text).then(() => true) : setStringAsync(text));
const canShare = (): boolean => !isWeb || typeof navigator.share === 'function';

/** Hands out the plain address of the app. It counts nothing, keeps nothing and never asks for the contact list. */
export default function InviteFriend() {
  const t = useT('account');
  const me = useMe();
  if (!me?.onboarded) return <SignInFirst />;
  return (
    <Screen back={{ to: '/me' }} title={t('invite.title')} lead={LINK ? t('invite.lead') : undefined}>
      {LINK ? <Ready link={LINK} /> : <NoLink />}
    </Screen>
  );
}

function Ready({ link }: { link: string }) {
  const t = useT('account');
  const { c } = useTheme();
  const [sharing] = useState(canShare);
  const [result, setResult] = useState<{ what: 'copied' | 'refused' | 'noWindow'; at: number } | null>(null);
  const message = t('invite.message', { link });
  const say = (what: 'copied' | 'refused' | 'noWindow') => setResult((before) => ({ what, at: (before?.at ?? 0) + 1 })); // read out again after a second tap
  const share = () => {
    setResult(null);
    // The link stands in the text: some apps drop one of the two if they come apart, and then nobody says that it is practice.
    Share.share({ message }).catch((error: unknown) => { if (!nothingWrong(error)) say('noWindow'); });
  };
  const copy = () => { copyText(link).then((done) => say(done ? 'copied' : 'refused'), () => say('refused')); };
  return (
    <>
      <View style={{ gap: space.md }}>
        {sharing ? <Button icon="send" label={t('invite.send')} onPress={share} /> : null}
        <Button kind={sharing ? 'secondary' : 'primary'} icon="copy" label={t('invite.copy')} onPress={copy} />
        {result?.what === 'copied' ? <Notice key={result.at} live title={t('invite.copied')}>{t('invite.copiedNext')}</Notice> : null}
        {result?.what === 'noWindow' ? <Notice key={result.at} live kind="warn" title={t('invite.noWindow')}>{t('invite.noWindowNext')}</Notice> : null}
        {result?.what === 'refused' ? (
          <View key={result.at} style={{ gap: space.lg }}>
            <Notice live kind="warn" title={t('invite.refused')}>{t('invite.refusedNext')}</Notice>
            <TextField label={t('invite.link')} value={link} readOnly autoFocus selectTextOnFocus />
          </View>
        ) : null}
        <Text variant="small" tone="soft">{t(sharing ? 'invite.youChoose' : 'invite.noCount')}</Text>
      </View>
      {sharing ? (
        <Section title={t('invite.reads')}>
          <View style={{ borderWidth: 2, borderColor: c.line, borderRadius: radius.control, padding: space.lg }}>
            <Text selectable>{message}</Text>
          </View>
        </Section>
      ) : null}
      <Section title={t('invite.near')}>
        <Text>{t('invite.nearHow')}</Text>
        <SquareCode text={link} label={t('invite.square')} />
      </Section>
    </>
  );
}

/** Nothing to hand out, but a friend who is here can still try it: several people can use one phone. */
function NoLink() {
  const t = useT('account');
  const router = useRouter();
  return (
    <>
      <Notice title={t('invite.none')}>{t('invite.noneWhy')}</Notice>
      <Section title={t('invite.here')}>
        <Text>{t('invite.hereHow')}</Text>
        <Button kind="secondary" icon="user" label={t('invite.toMe')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/me'))} />
      </Section>
    </>
  );
}
