import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import type { Place } from '@blockassist/core';
import { useT } from '@/i18n';
import { useMe, useServices } from '@/state';
import { Button, ConfirmDialog, EmptyState, List, ListRow, PlaceRow, Screen, announce } from '@/ui';
import { SignInFirst } from './SignInFirst';
import { PlacePicker } from './PlacePicker';
import { asHome, asSaved, changePlaces, homeFirst, inWords, newId } from './savedPlaces';
import { SaveFailed, useSave } from './saving';

/** The list; ?add=home or ?add=place adds one, ?edit=2 changes the second one. An address is kept by the browser, so no id in it: older ones hold coordinates. */
export default function MyPlaces() {
  const t = useT('account');
  const me = useMe();
  const { add, edit } = useLocalSearchParams<{ add?: string; edit?: string }>();
  if (!me?.onboarded) return <SignInFirst />;
  if (add) return <EditPlace key={add} home={add === 'home'} />;
  const places = homeFirst(me.savedPlaces).map((place) => inWords(place, t));
  if (edit) return <ChangePlace key={edit} place={places[Number(edit) - 1]} />;
  return <PlaceList places={places} />;
}

function PlaceList({ places }: { places: Place[] }) {
  const t = useT('account');
  const router = useRouter();
  const [home, others] = [places.find((p) => p.kind === 'home'), places.filter((p) => p.kind !== 'home')];
  const editing = (place: Place) => ({ pathname: '/me/places', params: { edit: places.indexOf(place) + 1 } }) as const;
  return (
    <Screen back={{ to: '/me' }} title={t('places.title')} lead={places.length > 0 ? t('places.leadEdit') : undefined} footer={<Button icon="plus" label={t('places.add')} onPress={() => router.push('/me/places?add=place')} />}>
      {home
        ? <PlaceRow sign place={home} to={editing(home)} />
        : <ListRow icon="home" title={t('places.addHome')} detail={t('places.addHomeDetail')} to="/me/places?add=home" />}
      {others.length > 0 ? <List>{others.map((place) => <PlaceRow key={place.id} place={place} to={editing(place)} />)}</List> : null}
    </Screen>
  );
}

function ChangePlace({ place: listed }: { place: Place | undefined }) {
  // Kept as it was when the page opened, so saving or removing it does not flash "not on your list" on the way out.
  const [place] = useState(listed);
  return place ? <EditPlace home={place.kind === 'home'} place={place} /> : <Gone />;
}

function EditPlace({ home, place }: { home: boolean; place?: Place }) {
  const t = useT('account');
  const router = useRouter();
  const { account } = useServices();
  const [asking, setAsking] = useState(false);
  const { save: keep, failed, forget } = useSave();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/me/places'));

  const save = async (found: Place, name: string) => {
    const saved = found === place
      ? { ...found, name: home ? found.name : name }
      : home ? asHome(found, t) : asSaved(found, name, place?.id ?? newId());
    const done = await keep(() => changePlaces(account, (all) => {
      const known = all.some((p) => p.id === (place?.id ?? saved.id));
      return known ? all.map((p) => (p.id === (place?.id ?? saved.id) ? saved : p)) : [...all.filter((p) => !(home && p.kind === 'home')), saved];
    }));
    if (!done) return;
    announce(t('places.saved'));
    back();
  };
  const remove = async (gone: Place) => {
    setAsking(false);
    if (!await keep(() => changePlaces(account, (all) => all.filter((p) => p.id !== gone.id)))) return;
    announce(t('places.removed'));
    back();
  };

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
        onDone={(found, name) => void save(found, name)}
        onBack={back}
      />
      {place ? (
        <ConfirmDialog
          open={asking} danger title={t('places.removeTitle', { place: place.name })} body={t('places.removeBody')} confirmLabel={t('places.removeYes')} cancelLabel={t('places.removeNo')}
          onClose={() => setAsking(false)} onConfirm={() => void remove(place)}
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
    <Screen back={{ to: '/me/places' }} title={t('places.title')}>
      <EmptyState title={t('places.gone')} action={<Button label={t('places.back')} onPress={() => router.replace('/me/places')} />} />
    </Screen>
  );
}
