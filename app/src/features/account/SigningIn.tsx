import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { HostInstance } from 'react-native';
import { useT } from '@/i18n';
import type { Contact } from '@/ports';
import { usePending, useServices } from '@/state';
import { Button, NumberPlates, PracticeBox, Screen, Text, TextField, announce } from '@/ui';
import { forgetPage } from './comeBack';
import { formatPhone } from './phone';
import { askForCode, CODE_LENGTH, codeIn, readContact, tryCode, type Trouble } from './codes';

const PHONE_LENGTH = 14; // (702) 555-0134
const written = (contact: Contact) => (contact.kind === 'phone' ? formatPhone(contact.value) : contact.value);
/** In a sentence, a number stays on one line. */
const sayContact = (contact: Contact) => written(contact).replaceAll(' ', '\u00a0');

type T = ReturnType<typeof useT<'account'>>;
/** Why no code could be asked for. */
function sayTrouble(t: T, trouble: Trouble): string {
  switch (trouble) {
    case 'short': case 'wrong': case 'often': return t(`contact.${trouble}`);
    case 'email': return t('contact.emailWrong');
    case 'phone': return t('contact.phoneTrouble');
    default: return t('contact.failed');
  }
}

export interface SigningInProps { back: () => void; progress: ReactNode; known: boolean }

/** One page for both ways, because they differ only in the question. `known`: somebody was here before. */
export function ContactPage({ kind, back, progress, known, onSent, onOther }: SigningInProps & { kind: Contact['kind']; onSent: () => void; onOther: () => void }) {
  const t = useT('account');
  const app = useT('common');
  const { signIn } = useServices();
  const pending = usePending();
  const [text, setText] = useState(() => (pending?.contact.kind === kind ? written(pending.contact) : ''));
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [asking, setAsking] = useState(false);
  const phone = kind === 'phone';
  const kept = useRef<string | null>(null);
  useEffect(() => {
    const mine = pending?.contact.kind === kind ? written(pending.contact) : null;
    if (mine === null && kept.current !== null) setText((now) => (now === kept.current ? '' : now)); // the code is gone, and this page may lie open behind another one
    kept.current = mine;
  }, [pending, kind]);
  // Leaving the question gives up, and so does choosing the other way. The page for the code lies on top of this one.
  useEffect(() => () => void signIn.cancel(), [signIn]);
  const other = () => {
    void signIn.cancel();
    onOther();
  };

  const send = async () => {
    if (asking) return;
    const contact = readContact(kind, text);
    if (typeof contact === 'string') { setTrouble(contact); return; }
    setAsking(true);
    const failed = await askForCode(signIn, contact);
    setAsking(false);
    setTrouble(failed);
    if (!failed) onSent();
  };
  const field = {
    value: text, returnKeyType: 'next' as const, autoCorrect: false, autoCapitalize: 'none' as const, onSubmitEditing: () => void send(), error: trouble ? sayTrouble(t, trouble) : null,
  };
  return (
    <Screen
      back={{ onPress: back }} help={false} title={t(phone ? 'contact.phoneTitle' : 'contact.emailTitle')} lead={t(known ? 'contact.again' : 'contact.why')}
      footer={<Button label={app('action.continue')} loading={asking} onPress={() => void send()} />}
    >
      {progress}
      {phone ? (
        <TextField
          {...field} label={t('contact.phone')} digits={PHONE_LENGTH} keyboardType="phone-pad" inputMode="tel" autoComplete="tel" textContentType="telephoneNumber" maxLength={24}
          onChangeText={(next) => { setText(next.length > text.length ? formatPhone(next) : next); setTrouble(null); }}
        />
      ) : (
        <TextField
          {...field} label={t('contact.email')} keyboardType="email-address" inputMode="email" autoComplete="email" textContentType="emailAddress" spellCheck={false} maxLength={120}
          onChangeText={(next) => { setText(next); setTrouble(null); }}
        />
      )}
      <Button kind="quiet" label={t(phone ? 'contact.useEmail' : 'contact.usePhone')} onPress={other} />
      <PracticeBox>{t(phone ? 'contact.practicePhone' : 'contact.practiceEmail')}</PracticeBox>
    </Screen>
  );
}

const CONTACT_LASTS = 2 * 60_000;

export function CodePage({ back, progress, onChange }: Omit<SigningInProps, 'known'> & { onChange: (kind: Contact['kind']) => void }) {
  const t = useT('account');
  const app = useT('common');
  const { signIn } = useServices();
  const pending = usePending();
  const [asked, setAsked] = useState(pending); // still known for a moment after the last try, so that a new code is one tap
  const triedAt = useRef(0);
  const contact = asked?.contact ?? null;
  const [code, setCode] = useState('');
  const [trouble, setTrouble] = useState<{ trouble: Trouble; left: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HostInstance>(null);
  const wait = useSecondsUntil((pending ?? asked)?.againAt ?? 0);
  useEffect(() => {
    if (pending) { setAsked(pending); return; }
    const here = Date.now() - triedAt.current < 5000; // the last try ended it, not the time: somebody is at the page
    const timer = setTimeout(() => setAsked(null), here ? CONTACT_LASTS : 0);
    return () => clearTimeout(timer);
  }, [pending]);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    triedAt.current = Date.now();
    const failed = await tryCode(signIn, code); // on success the whole page gives way
    setBusy(false);
    setTrouble(failed);
    if (!failed || failed.trouble === 'short') return;
    setCode('');
    field.current?.focus();
  };
  const sendAgain = async (to: Contact) => {
    if (busy) return;
    setBusy(true);
    const failed = await askForCode(signIn, to, true);
    setBusy(false);
    setTrouble(failed ? { trouble: failed, left: null } : null);
    if (failed) return;
    setCode('');
    announce(t('code.new'));
    field.current?.focus();
  };

  const change = <Button kind="quiet" label={t(contact?.kind === 'email' ? 'code.changeEmail' : 'code.changePhone')} onPress={() => onChange(contact?.kind ?? 'phone')} />;
  if (!pending) {
    const failed = trouble && !['old', 'code', 'short'].includes(trouble.trouble) ? trouble.trouble : null;
    return (
      <Screen
        key="old" back={{ onPress: back }} help={false} title={t('code.oldTitle')} lead={t('code.oldLead')}
        footer={contact ? <Button label={t('code.again')} loading={busy} disabledReason={wait > 0 ? t('code.wait', { count: wait }) : null} onPress={() => void sendAgain(contact)} /> : <Button label={t('code.startAgain')} onPress={() => onChange('phone')} />}
      >
        {contact ? <Text>{t('code.for', { contact: sayContact(contact) })}</Text> : null}
        {failed ? <Text role="alert" variant="smallBold" tone="danger">{sayTrouble(t, failed)}</Text> : null}
        {contact ? change : null}
      </Screen>
    );
  }

  const { practiceCode } = pending;
  const to = { contact: sayContact(pending.contact) };
  const error = !trouble ? null
    : trouble.trouble === 'short' ? t('code.short', { count: CODE_LENGTH })
      : trouble.trouble === 'code' ? (trouble.left === null ? t('code.wrong') : `${t('code.wrong')} ${t('code.left', { count: trouble.left })}`)
        : trouble.trouble === 'old' ? t('code.oldLead') : sayTrouble(t, trouble.trouble);
  return (
    <Screen
      key="code" back={{ onPress: back }} help={false} title={t('code.title')} lead={t(practiceCode ? 'code.made' : 'code.sent', to)}
      footer={<Button label={app('action.continue')} loading={busy} onPress={() => void confirm()} />}
    >
      {progress}
      {practiceCode ? (
        <PracticeBox>
          <Text variant="small">{t('code.practice')}</Text>
          <NumberPlates digits={practiceCode} height={60} label={t('code.yours', { digits: [...practiceCode].join(', ') })} />
        </PracticeBox>
      ) : null}
      <TextField
        label={t('code.label')} digits={CODE_LENGTH + 3} inputRef={field} value={code} keyboardType="number-pad" inputMode="numeric" autoComplete="one-time-code" textContentType="oneTimeCode"
        returnKeyType="next" onChangeText={(next) => { setCode(codeIn(next)); setTrouble(null); }} onSubmitEditing={() => void confirm()} error={error}
      />
      {change}
      {wait > 0 ? <Text variant="small" tone="soft" align="center">{t('code.wait', { count: wait })}</Text>
        : <Button kind="quiet" label={t('code.again')} onPress={() => void sendAgain(pending.contact)} />}
    </Screen>
  );
}

/** Real seconds, not the practice clock: a code is asked for by a person at a real phone. */
function useSecondsUntil(at: number): number {
  const read = () => Math.max(0, Math.ceil((at - Date.now()) / 1000));
  const [left, setLeft] = useState(read);
  useEffect(() => {
    setLeft(read());
    if (read() === 0) return;
    const timer = setInterval(() => { setLeft(read()); if (read() === 0) clearInterval(timer); }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);
  return left;
}

/** Somebody just signed in: the questions leave the history, so that the phone's back button does not return to them. */
export function SignedIn({ to }: { to: Href }) {
  const router = useRouter();
  const target = JSON.stringify(to);
  const left = useRef(false); // leaving takes a moment, and doing it twice would go back past the start of the app
  useFocusEffect(useCallback(() => {
    if (left.current) return;
    left.current = true;
    if (router.canDismiss()) router.dismissAll(); // the page at the bottom takes the focus, and goes on from there
    else {
      forgetPage();
      router.replace(JSON.parse(target) as Href);
    }
  }, [router, target]));
  return <Screen help={false} />;
}
