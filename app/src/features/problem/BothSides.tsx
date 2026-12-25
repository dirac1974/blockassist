import { useState } from 'react';
import { View } from 'react-native';
import { availableActions, type Ride, type Role } from '@blockassist/core';
import { capital, useT } from '@/i18n';
import { useNow } from '@/state';
import { Button, Section, Sheet, Text, TextField, radius, space, useTheme } from '@/ui';
import { nameOf, otherSide, turnOf } from './sides';
import { TroubleNotice } from './TroubleNotice';
import { useAct } from './useAct';

export const LONGEST = 300;

/** What each side wrote. Your own words can be added or changed until the neighbors start to read. */
export function BothSides({ ride, role, onlyMine = false }: { ride: Ride; role: Role; onlyMine?: boolean }) {
  const t = useT('problem');
  const now = useNow();
  const { act, busy, trouble } = useAct(ride.id);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const { statement } = ride.problem!;
  const name = nameOf(ride, otherSide(role), t);
  const mine = statement[role];
  const theirs = statement[otherSide(role)];
  const mayWrite = availableActions(ride, role, now).includes('statement');
  if (!mayWrite && !mine && theirs === null) return null;

  const save = async () => { if (await act({ type: 'statement', by: role, text })) setOpen(false); };
  return (
    <Section title={onlyMine ? t('words.sheet') : t('words.title')}>
      <Said who={t('words.you')} text={mine} />
      {mayWrite ? <Button kind="secondary" icon="edit" label={mine ? t('words.change') : t('words.add')} onPress={() => { setText(mine ?? ''); setOpen(true); }} /> : null}
      {onlyMine ? null : <Said who={capital(name)} text={theirs} />}
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={t('words.sheet')}
        closeLabel={t('words.keep')}
        footer={<Button label={t('words.save')} loading={busy} disabledReason={text.trim() ? null : t('words.empty')} onPress={() => void save()} />}
      >
        <TroubleNotice trouble={trouble} name={name} />
        {ride.state === 'agreeing' && turnOf(ride.problem!) === role ? <Text>{t('words.meansNo', { name })}</Text> : null}
        <TextField
          multiline
          label={t('words.label')}
          hint={ride.state === 'ended' ? t('flow.words.hintNote', { name }) : t('flow.words.hintPanel', { name })}
          value={text}
          onChangeText={setText}
          maxLength={LONGEST}
        />
      </Sheet>
    </Section>
  );
}

/** null: nothing was said. Empty: something was, but a driver's phone does not keep a rider's words. */
export function Said({ who, text }: { who: string; text: string | null }) {
  const { c } = useTheme();
  const t = useT('problem');
  return (
    <View style={{ gap: space.xs, padding: space.lg, borderRadius: radius.control, borderWidth: 2, borderColor: c.line }}>
      <Text variant="bodyBold">{who}</Text>
      <Text tone={text ? 'ink' : 'soft'}>{text || t(text === null ? 'words.none' : 'words.notKept')}</Text>
    </View>
  );
}
