import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useT } from '@/i18n';
import type { Account } from '@/ports';
import { useMe, useServices } from '@/state';
import { Button, ConfirmDialog, EmptyState, List, ListRow, Notice, Screen, Text, TextField, announce } from '@/ui';
import { SignInFirst } from './SignInFirst';
import { dialable, formatPhone, phoneProblem } from './phone';
import { SaveFailed, useSave } from './saving';

type Contact = { name: string; phone: string };
const MOST = 3;
/** People have no id of their own; a number is saved once. */
const keyOf = (person: Contact) => dialable(person.phone);

/** Reads the list again at the moment of saving. If it cannot be read, nothing is written over it. */
async function changePeople(account: Account, change: (people: Contact[]) => Contact[]): Promise<boolean> {
  const me = account.me();
  if (!me) return false;
  await account.update({ people: change(me.people).slice(0, MOST) });
  return true;
}

/** The list; ?add=1 adds somebody, ?edit=2 changes the second one. An address is kept by the browser, so no phone number in it. */
export default function MyPeople() {
  const me = useMe();
  const { add, edit } = useLocalSearchParams<{ add?: string; edit?: string }>();
  if (!me?.onboarded) return <SignInFirst />;
  if (add && me.people.length < MOST) return <EditPerson />;
  if (edit) return <ChangePerson key={edit} person={me.people[Number(edit) - 1]} />;
  return <PeopleList people={me.people} />;
}

function PeopleList({ people }: { people: Contact[] }) {
  const t = useT('account');
  const router = useRouter();
  const full = people.length >= MOST;
  return (
    <Screen
      back={{ to: '/me' }} title={t('people.title')} lead={t('people.lead')}
      footer={full ? undefined : <Button icon="plus" label={t('people.add')} onPress={() => router.push('/me/people?add=1')} />}
    >
      {people.length === 0 ? <EmptyState title={t('people.none')} body={t('people.noneBody')} /> : (
        <List>
          {people.map((person, i) => (
            <ListRow key={keyOf(person)} icon="user" title={person.name} detail={person.phone} to={{ pathname: '/me/people', params: { edit: i + 1 } }} />
          ))}
        </List>
      )}
      {full ? <Text tone="soft">{t('people.full')}</Text> : null}
      <Notice title={t('people.useTitle')}>{t('people.use')}</Notice>
    </Screen>
  );
}

function ChangePerson({ person: listed }: { person: Contact | undefined }) {
  // Kept as it was when the page opened, so saving or removing does not flash "not on your list" on the way out.
  const [person] = useState(listed);
  return person ? <EditPerson person={person} /> : <Gone />;
}

function EditPerson({ person }: { person?: Contact }) {
  const t = useT('account');
  const router = useRouter();
  const { account } = useServices();
  const [name, setName] = useState(person?.name ?? '');
  const [phone, setPhone] = useState(person?.phone ?? '');
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const { save: keep, failed, forget } = useSave();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/me/people'));

  const taken = (account.me()?.people ?? []).some((p) => keyOf(p) !== (person && keyOf(person)) && keyOf(p) === dialable(phone));
  const wrong = phoneProblem(phone);
  const nameError = name.trim() ? null : t('people.nameMissing');
  const phoneError = wrong === 'short' ? t('people.phoneShort') : wrong === 'wrong' ? t('people.phoneWrong') : taken ? t('people.phoneTaken') : null;

  const save = async () => {
    setTried(true);
    setPhone(formatPhone);
    if (nameError || phoneError) return;
    const next = { name: name.trim(), phone: formatPhone(phone) };
    if (!await keep(() => changePeople(account, (all) => (person ? all.map((p) => (keyOf(p) === keyOf(person) ? next : p)) : [...all, next])))) return;
    announce(t('people.saved', { name: next.name }));
    back();
  };
  const remove = async (gone: Contact) => {
    setAsking(false);
    if (!await keep(() => changePeople(account, (all) => all.filter((p) => keyOf(p) !== keyOf(gone))))) return;
    announce(t('people.removed', { name: gone.name }));
    back();
  };

  return (
    <>
      <Screen back={{ onPress: back }} title={person ? t('people.editTitle', { name: person.name }) : t('people.addTitle')} footer={<Button label={t('people.save')} onPress={() => void save()} />}>
        <TextField label={t('people.name')} value={name} onChangeText={setName} maxLength={30} autoCapitalize="words" autoCorrect={false} autoComplete="off" error={tried ? nameError : null} />
        <TextField
          label={t('people.phone')} hint={t('people.phoneHint')} icon="phone" value={phone} onChangeText={setPhone} onBlur={() => setPhone(formatPhone)}
          keyboardType="phone-pad" inputMode="tel" autoComplete="off" maxLength={24} returnKeyType="done" onSubmitEditing={() => void save()} error={tried ? phoneError : null}
        />
        {person ? <Button kind="quiet" icon="trash" label={t('people.remove')} onPress={() => setAsking(true)} /> : null}
      </Screen>
      {person ? (
        <ConfirmDialog
          open={asking} danger title={t('people.removeTitle', { name: person.name })} body={t('people.removeBody')}
          confirmLabel={t('people.removeYes')} cancelLabel={t('people.removeNo', { name: person.name })} onConfirm={() => void remove(person)} onClose={() => setAsking(false)}
        />
      ) : null}
      <SaveFailed open={failed} onClose={forget} />
    </>
  );
}

function Gone() {
  const t = useT('account');
  const router = useRouter();
  return (
    <Screen back={{ to: '/me/people' }} title={t('people.title')}>
      <EmptyState title={t('people.gone')} action={<Button label={t('people.back')} onPress={() => router.replace('/me/people')} />} />
    </Screen>
  );
}
