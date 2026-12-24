import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { formatUsd, type Needs } from '@blockassist/core';
import { LANGUAGES, useLanguage, useT, type Lang } from '@/i18n';
import { translator } from '@/i18n/dictionary';
import { account as words } from '@/i18n/account';
import { useActiveRide, useMe, useMoney, useReviewCases, useServices, useSession } from '@/state';
import { Button, ChoiceGroup, ConfirmDialog, List, ListRow, Screen, Section, Sheet, Text, TextField, announce, radius, space, useTheme } from '@/ui';
import { SignInFirst } from './SignInFirst';
import { PracticePanel } from './PracticePanel';
import { changePlaces, inWords } from './savedPlaces';
import { SaveFailed, useSave } from './saving';

export default function Me() {
  const t = useT('account');
  const common = useT('common');
  const router = useRouter();
  const { c } = useTheme();
  const { account, practice, signIn } = useServices();
  const me = useMe();
  const session = useSession();
  const { free } = useMoney();
  const { lang, setLang } = useLanguage();
  const cases = useReviewCases();
  const waiting = cases.filter((c) => c.myVote === null && c.result === null).length;
  const riding = useActiveRide(me?.mode ?? 'rider');
  const [sheet, setSheet] = useState<'name' | 'language' | 'signOut' | null>(null);
  const { save, failed, forget } = useSave();

  if (!me?.onboarded) return <SignInFirst />;

  const driver = me.mode === 'driver';
  const changeLanguage = (next: Lang) => {
    setLang(next);
    // Only the saved word for Home. If that fails, nothing is lost: pages say it in the language of the app anyway.
    changePlaces(account, (all) => all.map((p) => inWords(p, translator(words, next)))).catch(() => {});
  };
  const switchSide = async () => {
    if (await save(() => account.update({ mode: driver ? 'rider' : 'driver' }))) router.navigate(driver ? '/ride' : '/drive');
  };

  return (
    <>
      <Screen title={me.firstName || t('me.fallback')}>
        {waiting > 0 ? (
          <View style={{ borderWidth: 2, borderColor: c.goEdge, borderRadius: radius.control, paddingHorizontal: space.lg, paddingVertical: space.xs }}>
            <ListRow icon="decide" title={t('me.review')} detail={t('me.reviewDetail', { count: waiting })} to="/review" />
          </View>
        ) : null}
        <List><ListRow icon="money" title={t('balance.title')} detail={t('balance.free')} value={formatUsd(free)} to="/me/balance" /></List>
        <Section title={t('me.about')} gap={0}>
          <List>
            <ListRow icon="user" title={t('me.name')} value={me.firstName} onPress={() => setSheet('name')} />
            <ListRow icon="language" title={t('me.language')} value={LANGUAGES.find((l) => l.id === lang)!.name} onPress={() => setSheet('language')} />
            {driver
              ? <ListRow icon="car" title={t('me.car')} detail={me.car?.summary} to="/drive-setup" />
              : <ListRow icon="home" title={t('me.places')} detail={placesInShort(me.savedPlaces, t)} to="/me/places" />}
            <ListRow icon="people" title={t('me.people')} detail={me.people.map((p) => p.name).join(', ') || t('me.peopleNone')} to="/me/people" />
            {driver ? null : <ListRow icon="wheelchair" title={t('me.needs')} detail={needsInShort(me.needs, t)} to="/me/needs" />}
          </List>
        </Section>
        <Section title={t('me.app')} gap={0}>
          <List>
            <ListRow icon="help" title={t('me.money')} detail={practice ? t('me.moneyDetail') : undefined} to="/me/money" />
            <ListRow icon="community" title={t('me.community')} detail={t('me.communityDetail')} to="/community" />
            <ListRow icon="invite" title={t('me.invite')} to="/me/invite" />
          </List>
        </Section>
        <Button kind="secondary" icon={driver ? 'user' : 'car'} label={t(driver ? 'me.toRiding' : 'me.toDriving')} onPress={() => void switchSide()} />
        {riding ? <Text variant="small" tone="soft" align="center">{t('me.rideGoesOn')}</Text> : null}
        <Section title={t('me.account')} gap={space.sm}>
          <View>
            <Text>{t('me.signedIn')}</Text>
            <Text variant="bodyBold">{session?.contact}</Text>
          </View>
          <Button kind="secondary" label={t('me.signOut')} onPress={() => setSheet('signOut')} />
        </Section>
        {practice ? <PracticePanel /> : null}
      </Screen>
      <SaveFailed open={failed} onClose={forget} />
      <ConfirmDialog
        open={sheet === 'signOut'} title={t('me.signOutTitle')} body={[t('me.signOutKeeps'), riding ? t('me.signOutRiding') : '', cases.some((c) => c.phoneMustSend) ? t('me.signOutAnswer') : ''].filter(Boolean).join(' ')}
        confirmLabel={t('me.signOutYes')} cancelLabel={t('me.signOutNo')} onClose={() => setSheet(null)}
        onConfirm={() => { setSheet(null); void save(() => signIn.signOut()); }}
      />
      {sheet === 'name' ? <NameSheet onClose={() => setSheet(null)} /> : null}
      <Sheet open={sheet === 'language'} onClose={() => setSheet(null)} title={t('me.language')} closeLabel={common('nav.close')}>
        <ChoiceGroup label={t('me.language')} showLabel={false} value={lang} onChange={changeLanguage} options={LANGUAGES.map((l) => ({ value: l.id, label: l.name, lang: l.id }))} />
      </Sheet>
    </>
  );
}

function NameSheet({ onClose }: { onClose: () => void }) {
  const t = useT('account');
  const common = useT('common');
  const { account } = useServices();
  const [name, setName] = useState(() => account.me()?.firstName ?? '');
  const [missing, setMissing] = useState(false);
  const { save, failed, forget } = useSave();
  const done = async () => {
    const firstName = name.trim();
    if (!firstName) { setMissing(true); return; }
    if (!await save(() => account.update({ firstName }))) return;
    announce(t('me.nameSaved'));
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={t('me.name')} closeLabel={common('action.cancel')} footer={<Button label={common('action.save')} onPress={() => void done()} />}>
      <TextField
        label={t('name.label')} value={name} maxLength={24} autoComplete="given-name" autoCapitalize="words" autoCorrect={false} returnKeyType="done"
        onChangeText={(next) => { setName(next); setMissing(false); forget(); }} onSubmitEditing={() => void done()}
        error={missing ? t('name.missing') : failed ? `${t('save.failed')}. ${t('save.failedHelp')}` : null}
      />
    </Sheet>
  );
}

type T = ReturnType<typeof useT<'account'>>;

function placesInShort(places: { kind: string }[], t: T): string {
  const others = places.filter((p) => p.kind !== 'home').length;
  if (places.length === 0) return t('me.placesNone');
  if (others === places.length) return t('me.placesOther', { count: others });
  return others ? t('me.placesMore', { count: others }) : t('me.placesHome');
}

function needsInShort(needs: Needs, t: T): string {
  const chosen = (['wheelchair', 'walker', 'doorHelp', 'serviceAnimal'] as const).filter((k) => needs[k]);
  return chosen.map((k) => t(`needs.${k}Short`)).join(', ') || t('me.needsNone');
}
