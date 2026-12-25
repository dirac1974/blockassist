import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import type { Place, Role } from '@blockassist/core';
import { useLanguage, useT, type Lang } from '@/i18n';
import { useMe, useServices } from '@/state';
import { Button, Icon, Screen, Section, Text, TextField, radius, space, useTheme } from '@/ui';
import { CarDrawing } from '@/ui/CarDrawing';
import { LaneProgress } from './LaneProgress';
import { PlacePicker } from './PlacePicker';
import { Plate } from './Plate';
import { StreetCorner } from './StreetCorner';
import { asHome, changePlaces, inWords } from './savedPlaces';
import { SaveFailed, useSave } from './saving';

const RIDER_STEPS = ['language', 'name', 'role', 'home', 'how'] as const;
type Step = (typeof RIDER_STEPS)[number];
const stepsFor = (role: Role | undefined): readonly Step[] => (role === 'driver' ? RIDER_STEPS.filter((s) => s !== 'home') : RIDER_STEPS);
const isStep = (text: unknown): text is Step => RIDER_STEPS.includes(text as Step);

/**
 * Each question is its own page (?step=name), so the phone's back button and a reload both work.
 * Answers are saved one by one; without a step in the address, a second visit goes on after the last answer.
 */
export default function Welcome() {
  const me = useMe();
  const router = useRouter();
  const { step: asked } = useLocalSearchParams<{ step?: string }>();
  const [resumeAt] = useState<Step>(() => (me?.firstName ? 'role' : 'language'));
  const step = isStep(asked) ? asked : resumeAt;

  if (me?.onboarded) return <Redirect href="/" />;
  if (!me?.firstName && step !== 'language' && step !== 'name') return <Redirect href="/welcome?step=name" />;

  const go = (to: Step) => router.push({ pathname: '/welcome', params: { step: to } });
  const steps = stepsFor(me?.mode);
  const at = steps.indexOf(step);
  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/welcome', params: { step: steps[Math.max(0, at - 1)] } });
  };
  const page: PageProps = { back, progress: <LaneProgress step={at} total={steps.length - 1} /> };

  switch (step) {
    case 'language': return <LanguagePage onNext={() => go('name')} />;
    case 'name': return <NamePage {...page} onNext={() => go('role')} />;
    case 'role': return <RolePage {...page} onNext={(role) => go(role === 'driver' ? 'how' : 'home')} />;
    case 'home': return <HomePage {...page} onNext={() => go('how')} />;
    case 'how': return <HowPage {...page} role={me?.mode ?? 'rider'} />;
  }
}

interface PageProps { back: () => void; progress: ReactNode }

function LanguagePage({ onNext }: { onNext: () => void }) {
  const { setLang } = useLanguage();
  return <StreetCorner onChoose={(lang: Lang) => { setLang(lang); onNext(); }} />;
}

function NamePage({ back, progress, onNext }: PageProps & { onNext: () => void }) {
  const t = useT('account');
  const app = useT('common');
  const { textScale } = useTheme();
  const { account } = useServices();
  const [name, setName] = useState(() => account.me()?.firstName ?? '');
  const [missing, setMissing] = useState(false);
  const { save, failed, forget } = useSave();
  const done = async () => {
    const firstName = name.trim();
    if (!firstName) { setMissing(true); return; }
    if (await save(() => account.update({ firstName }))) onNext();
  };
  const sign = name.trim().toUpperCase();
  return (
    <Screen back={{ onPress: back }} help={false} title={t('name.title')} lead={t('name.lead')} footer={<Button label={app('action.continue')} onPress={() => void done()} />}>
      {progress}
      <TextField
        label={t('name.label')} value={name} maxLength={24} autoComplete="given-name" autoCapitalize="words" autoCorrect={false} returnKeyType="next"
        onChangeText={(next) => { setName(next); setMissing(false); }} onSubmitEditing={() => void done()} error={missing ? t('name.missing') : null}
      />
      {sign && textScale < 1.5 ? <Plate text={sign} tone="you" height={88} biggest={46} label={t('name.preview', { name: sign })} /> : null}
      <Text variant="small" tone="soft">{t('name.why')}</Text>
      <SaveFailed open={failed} onClose={forget} />
    </Screen>
  );
}

function RolePage({ back, progress, onNext }: PageProps & { onNext: (role: Role) => void }) {
  const t = useT('account');
  const { account } = useServices();
  const name = useMe()?.firstName ?? '';
  const { save, failed, forget } = useSave();
  const choose = async (mode: Role) => { if (await save(() => account.update({ mode }))) onNext(mode); };
  return (
    <Screen back={{ onPress: back }} help={false} title={t('role.title', { name })} lead={t('role.lead')}>
      {progress}
      <RoleCard testID="role-rider" title={t('role.rider')} detail={t('role.riderDetail')} picture={<Plate text={t('places.home').toUpperCase()} height={64} width={132} />} onPress={() => void choose('rider')} />
      <RoleCard testID="role-driver" title={t('role.driver')} detail={t('role.driverDetail')} picture={<CarDrawing color="#F4F5F2" width={150} />} onPress={() => void choose('driver')} />
      <SaveFailed open={failed} onClose={forget} />
    </Screen>
  );
}

function RoleCard({ title, detail, picture, onPress, testID }: { title: string; detail: string; picture: ReactNode; onPress: () => void; testID: string }) {
  const { c } = useTheme();
  const [hover, setHover] = useState(false);
  return (
    <Pressable
      role="button" testID={testID} onPress={onPress} onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
      style={({ pressed }) => ({ gap: space.md, padding: space.lg, borderRadius: radius.control, borderWidth: 2, borderColor: c.goEdge, backgroundColor: pressed || hover ? c.tint : c.panel })}
    >
      <View aria-hidden style={{ height: 66, justifyContent: 'center' }}>{picture}</View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ flex: 1 }}>
          <Text variant="heading">{title}</Text>
          <Text tone="soft">{detail}</Text>
        </View>
        <Icon name="next" color="goText" size={32} stroke={3} />
      </View>
    </Pressable>
  );
}

function HomePage({ back, progress, onNext }: PageProps & { onNext: () => void }) {
  const t = useT('account');
  const { account } = useServices();
  const { save, failed, forget } = useSave();
  const choose = async (place: Place) => {
    if (await save(() => changePlaces(account, (all) => [asHome(place, t), ...all.filter((p) => p.kind !== 'home')]))) onNext();
  };
  return (
    <>
      <PlacePicker
        title={t('home.title')} lead={t('home.lead')} fieldLabel={t('home.label')} top={progress}
        confirm={{ title: t('home.confirmTitle'), label: t('home.confirm') }}
        skip={{ label: t('home.skip'), note: t('home.skipNote'), onPress: onNext }}
        onBack={back}
        onDone={(place) => void choose(place)}
      />
      <SaveFailed open={failed} onClose={forget} />
    </>
  );
}

function HowPage({ back, progress, role }: PageProps & { role: Role }) {
  const t = useT('account');
  const router = useRouter();
  const { account } = useServices();
  const { unsaved } = useLocalSearchParams<{ unsaved?: string }>();
  const { save, failed, forget } = useSave(Boolean(unsaved));
  const start = async () => {
    if (!await save(() => changePlaces(account, (all) => all.map((p) => inWords(p, t))))) return;
    // The questions leave the history first, so the phone's back button does not return to them.
    if (router.canDismiss()) router.dismissAll();
    if (!await save(() => account.update({ onboarded: true }))) router.push({ pathname: '/welcome', params: { step: 'how', unsaved: '1' } });
  };
  return (
    <Screen back={{ onPress: back }} help={false} title={t('how.title')} lead={t('how.lead')} footer={<Button label={t('how.start')} onPress={() => void start()} />}>
      {progress}
      <Section title={t('how.what')} gap={space.md}>
        <Difference sign="$14.20" title={t('how.price')} detail={t('how.priceDetail')} />
        <Difference sign="HERON" title={t('how.word')} detail={t(role === 'driver' ? 'how.wordDriver' : 'how.wordDetail')} />
        <Difference sign="5" title={t('how.fair')} detail={t('how.fairDetail')} />
      </Section>
      <SaveFailed open={failed} onClose={forget} />
    </Screen>
  );
}

function Difference({ sign, title, detail }: { sign: string; title: string; detail: string }) {
  const { textScale } = useTheme();
  return (
    <View style={{ flexDirection: textScale >= 1.5 ? 'column' : 'row', alignItems: 'flex-start', gap: space.lg }}>
      <Plate text={sign} height={56} width={112} />
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: textScale >= 1.5 ? 'auto' : 0 }}>
        <Text variant="bodyBold">{title}</Text>
        <Text variant="small" tone="soft">{detail}</Text>
      </View>
    </View>
  );
}
