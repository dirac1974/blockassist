import { useState } from 'react';
import { View } from 'react-native';
import { SignInFirst } from '@/features/account/SignInFirst';
import { streetOf } from '@/features/account/tellThem';
import { areaOf } from '@/features/driver/areas';
import { useT } from '@/i18n';
import type { SafetyNote } from '@/ports';
import { useMe, useNotes, useServices } from '@/state';
import { announce, Button, ConfirmDialog, EmptyState, FactRow, Screen, Section, Text } from '@/ui';
import { useStamp, useWhen } from './when';

/** The only page that shows what somebody noted. The way here looks the same whether there is a note or not. */
export default function Notes() {
  const t = useT('problem');
  const notes = useNotes();
  const service = useServices().notes;
  const [asking, setAsking] = useState<string | null>(null);
  if (!useMe()?.onboarded) return <SignInFirst />;
  const remove = async () => {
    if (asking) await service.remove(asking);
    setAsking(null);
    announce(t('notes.deleted'));
  };
  return (
    <Screen back help={false} title={t('notes.title')} lead={notes.length > 0 ? t('notes.who') : undefined}>
      {notes.length === 0 ? <EmptyState title={t('notes.none')} body={t('notes.noneBody')} /> : null}
      {notes.map((note) => <Note key={note.id} note={note} onDelete={() => setAsking(note.id)} />)}
      <ConfirmDialog
        open={asking !== null} danger title={t('notes.deleteAsk')} body={t('notes.deleteBody')}
        confirmLabel={t('notes.delete')} cancelLabel={t('notes.deleteKeep')} onConfirm={() => void remove()} onClose={() => setAsking(null)}
      />
    </Screen>
  );
}

function Note({ note, onDelete }: { note: SafetyNote; onDelete: () => void }) {
  const t = useT('problem');
  const driver = useT('driver');
  const account = useT('account');
  const common = useT('common');
  const stamp = useStamp();
  const when = useWhen();
  const { at, startedAt, endedAt, car, pickup, dropoff, side } = note;
  const mine = side === 'driver';
  return (
    <Section title={t('notes.at', { when: when(at) })}>
      <View>
        {startedAt === null ? <FactRow label={t('notes.ride')} value={t('notes.notYet')} /> : <FactRow label={t('notes.began')} value={stamp(startedAt)} />}
        {endedAt === null ? null : <FactRow label={t('notes.ended')} value={stamp(endedAt)} />}
        <FactRow label={t(mine ? 'notes.myCar' : 'notes.car')} value={common('car.name', { color: car.colorName, make: car.make, model: car.model })} />
        <FactRow label={t('notes.plate')} value={car.plate} strong />
        {note.driver ? <FactRow label={t('notes.driver')} value={note.driver} /> : null}
        <FactRow label={t(mine ? 'notes.area' : 'notes.pickup')} value={mine ? driver(areaOf(pickup.at).key) : streetOf(pickup, account)} />
        {dropoff ? <FactRow label={t('notes.dropoff')} value={streetOf(dropoff, account)} /> : null}
      </View>
      {mine ? <Text variant="small">{t('notes.noRider')}</Text> : null}
      <Button kind="secondary" label={t('notes.delete')} onPress={onDelete} />
    </Section>
  );
}
