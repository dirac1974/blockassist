import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { Needs } from '@blockassist/core';
import { LANGUAGES, useLanguage, useT, type Lang } from '@/i18n';
import { translator } from '@/i18n/dictionary';
import { account as words } from '@/i18n/account';
import { useActiveRide, useMe, useReviewCases, useServices } from '@/state';
import { Button, ChoiceGroup, List, ListRow, Screen, Section, Sheet, Text, TextField, announce, radius, space, useTheme } from '@/ui';
import { PracticePanel } from './PracticePanel';
import { changePlaces, inWords } from './savedPlaces';

export default function Me() {
  const t = useT('account');
  const common = useT('common');
  const router = useRouter();
  const { c } = useTheme();
  const { account, practice } = useServices();
  const me = useMe();
  const { lang, setLang } = useLanguage();
  const waiting = useReviewCases().filter((c) => c.myVote === null && c.result === null).length;
  const riding = useActiveRide(me?.mode ?? 'rider');
  const [sheet, setSheet] = useState<'name' | 'language' | null>(null);

  if (!me?.onboarded) return <Redirect href="/welcome" />;

  const driver = me.mode === 'driver';
  const changeLanguage = (next: Lang) => {
    setLang(next);
    void changePlaces(account, (all) => all.map((p) => inWords(p, translator(words, next))));
  };
  const switchSide = async () => {
    await account.update({ mode: driver ? 'rider' : 'driver' });
    router.navigate(driver ? '/ride' : '/drive');
  };

  return (
    <>
      <Screen title={me.firstName || t('me.fallback')}>
        {waiting > 0 ? (
          <View style={{ borderWidth: 2, borderColor: c.goEdge, borderRadius: radius.control, paddingHorizontal: space.lg, paddingVertical: space.xs }}>
            <ListRow icon="decide" title={t('me.review')} detail={t('me.reviewDetail', { count: waiting })} onPress={() => router.push('/review')} />
          </View>
        ) : null}
        <Section title={t('me.about')} gap={0}>
          <List>
            <ListRow icon="user" title={t('me.name')} value={me.firstName} role="button" onPress={() => setSheet('name')} />
            <ListRow icon="language" title={t('me.language')} value={LANGUAGES.find((l) => l.id === lang)!.name} role="button" onPress={() => setSheet('language')} />
            {driver
              ? <ListRow icon="car" title={t('me.car')} detail={me.car?.summary} onPress={() => router.push('/drive-setup')} />
              : <ListRow icon="home" title={t('me.places')} detail={placesInShort(me.savedPlaces, t)} onPress={() => router.push('/me/places')} />}
            <ListRow icon="people" title={t('me.people')} detail={me.people.map((p) => p.name).join(', ') || t('me.peopleNone')} onPress={() => router.push('/me/people')} />
            {driver ? null : <ListRow icon="wheelchair" title={t('me.needs')} detail={needsInShort(me.needs, t)} onPress={() => router.push('/me/needs')} />}
          </List>
        </Section>
        <Section title={t('me.app')} gap={0}>
          <List>
            <ListRow icon="money" title={t('me.money')} detail={practice ? t('me.moneyDetail') : undefined} onPress={() => router.push('/me/money')} />
            <ListRow icon="community" title={t('me.community')} detail={t('me.communityDetail')} onPress={() => router.push('/community')} />
          </List>
        </Section>
        <Button kind="secondary" icon={driver ? 'user' : 'car'} label={t(driver ? 'me.toRiding' : 'me.toDriving')} onPress={() => void switchSide()} />
        {riding ? <Text variant="small" tone="soft" align="center">{t('me.rideGoesOn')}</Text> : null}
        {practice ? <PracticePanel /> : null}
      </Screen>
      {sheet === 'name' ? <NameSheet onClose={() => setSheet(null)} /> : null}
      <Sheet open={sheet === 'language'} onClose={() => setSheet(null)} title={t('me.language')} closeLabel={common('nav.close')}>
        <ChoiceGroup label={t('me.language')} showLabel={false} value={lang} onChange={changeLanguage} options={LANGUAGES.map((l) => ({ value: l.id, label: l.name }))} />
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
  const save = () => {
    const firstName = name.trim();
    if (!firstName) { setMissing(true); return; }
    void account.update({ firstName }).then(() => { announce(t('me.nameSaved')); onClose(); });
  };
  return (
    <Sheet open onClose={onClose} title={t('me.name')} closeLabel={common('action.cancel')} footer={<Button label={common('action.save')} onPress={save} />}>
      <TextField
        label={t('name.label')} value={name} maxLength={24} autoComplete="given-name" autoCapitalize="words" autoCorrect={false} returnKeyType="done"
        onChangeText={(next) => { setName(next); setMissing(false); }} onSubmitEditing={save} error={missing ? t('name.missing') : null}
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
