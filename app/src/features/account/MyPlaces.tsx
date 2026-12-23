import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import type { Place } from '@blockassist/core';
import { useT } from '@/i18n';
import { useMe, useServices } from '@/state';
import { Button, ConfirmDialog, EmptyState, List, ListRow, PlaceRow, Screen, announce } from '@/ui';
import { PlacePicker } from './PlacePicker';
import { asHome, asSaved, changePlaces, homeFirst } from './savedPlaces';

/** The list; ?add=home or ?add=place adds one, ?edit=<id> changes one. */
export default function MyPlaces() {
  const me = useMe();
  const { add, edit } = useLocalSearchParams<{ add?: string; edit?: string }>();
  if (!me?.onboarded) return <Redirect href="/welcome" />;
  if (add) return <EditPlace key={add} home={add === 'home'} />;
  if (edit) return <ChangePlace key={edit} places={me.savedPlaces} id={edit} />;
  return <PlaceList places={homeFirst(me.savedPlaces)} />;
}

function PlaceList({ places }: { places: Place[] }) {
  const t = useT('account');
  const router = useRouter();
  const [home, others] = [places.find((p) => p.kind === 'home'), places.filter((p) => p.kind !== 'home')];
  const open = (place: Place) => router.push({ pathname: '/me/places', params: { edit: place.id } });
  const add = (what: 'home' | 'place') => router.push({ pathname: '/me/places', params: { add: what } });
  return (
    <Screen back={{ to: '/me' }} title={t('places.title')} lead={places.length > 0 ? t('places.leadEdit') : undefined} footer={<Button icon="plus" label={t('places.add')} onPress={() => add('place')} />}>
      {home
        ? <PlaceRow sign place={home} onPress={() => open(home)} />
        : <ListRow icon="home" title={t('places.addHome')} detail={t('places.addHomeDetail')} onPress={() => add('home')} />}
      {others.length > 0 ? <List>{others.map((place) => <PlaceRow key={place.id} place={place} onPress={() => open(place)} />)}</List> : null}
    </Screen>
  );
}

function ChangePlace({ places, id }: { places: Place[]; id: string }) {
  // Kept as it was when the page opened, so saving or removing it does not flash "not on your list" on the way out.
  const [place] = useState(() => places.find((p) => p.id === id));
  return place ? <EditPlace home={place.kind === 'home'} place={place} /> : <Gone />;
}

function EditPlace({ home, place }: { home: boolean; place?: Place }) {
  const t = useT('account');
  const router = useRouter();
  const { account } = useServices();
  const [asking, setAsking] = useState(false);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/me/places'));

  const save = (found: Place, name: string) => {
    const saved = found === place
      ? { ...found, name: home ? found.name : name }
      : home ? asHome(found, t) : asSaved(found, name, place?.id ?? `saved-${found.id}`);
    void changePlaces(account, (all) => {
      const known = all.some((p) => p.id === (place?.id ?? saved.id));
      return known ? all.map((p) => (p.id === (place?.id ?? saved.id) ? saved : p)) : [...all.filter((p) => !(home && p.kind === 'home')), saved];
    }).then(() => { announce(t('places.saved')); back(); });
  };
  const remove = () => void changePlaces(account, (all) => all.filter((p) => p.id !== place!.id)).then(() => { announce(t('places.removed')); back(); });

  return (
    <>
      <PlacePicker
        title={home ? t('home.title') : t('places.addTitle')}
        lead={home ? t('home.lead') : t('places.addLead')}
        fieldLabel={t('home.label')}
        start={place ? { place, name: place.name } : undefined}
        confirm={home
          ? { title: place ? t('places.editHome') : t('home.confirmTitle'), label: place ? t('places.save') : t('home.confirm') }
          : { title: t(place ? 'places.edit' : 'places.nameTitle'), label: t('places.save'), naming: true }}
        extra={place ? <Button kind="quiet" icon="trash" label={t('places.remove')} onPress={() => setAsking(true)} /> : undefined}
        onDone={save}
        onBack={back}
      />
      {place ? (
        <ConfirmDialog
          open={asking} danger title={t('places.removeTitle', { place: place.name })} body={t('places.removeBody')} confirmLabel={t('places.removeYes')} cancelLabel={t('places.removeNo')}
          onClose={() => setAsking(false)} onConfirm={remove}
        />
      ) : null}
    </>
  );
}

function Gone() {
  const t = useT('account');
  const router = useRouter();
  return (
    <Screen back={{ to: '/me/places' }} title={t('places.title')}>
      <EmptyState title={t('places.gone')} action={<Button label={t('places.back')} onPress={() => router.replace('/me/places')} />} />
    </Screen>
  );
}
