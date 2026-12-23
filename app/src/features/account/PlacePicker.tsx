import { useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { LngLat, Place } from '@blockassist/core';
import { useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import { useServices } from '@/state';
import { Busy, Button, Icon, Screen, Text, TextField, space, useTheme } from '@/ui';
import { PlaceSearch } from './PlaceSearch';
import { describeSpot } from './savedPlaces';

export interface PlacePickerProps {
  title: string;
  lead?: string;
  fieldLabel: string;
  top?: ReactNode; // over the search field and over the confirmation
  confirm: { title: string; label: string; naming?: boolean };
  start?: { place: Place; name: string }; // a saved place to change
  skip?: { label: string; note: string; onPress: () => void };
  extra?: ReactNode; // under a saved place: remove it
  onDone: (place: Place, name: string) => void;
  onBack: () => void;
}

/** Find a place, or point to it on a map, look at it, and confirm it. */
export function PlacePicker({ title, lead, fieldLabel, top, confirm, start, skip, extra, onDone, onBack }: PlacePickerProps) {
  const t = useT('account');
  const [view, setView] = useState<'search' | 'pin' | 'confirm'>(start ? 'confirm' : 'search');
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<Place | null>(start?.place ?? null);
  const [name, setName] = useState(start?.name ?? '');
  const [nameMissing, setNameMissing] = useState(false);

  const pick = (place: Place) => {
    setPicked(place);
    if (!start) setName(place.kind === 'pin' ? '' : place.name);
    setView('confirm');
  };

  if (view === 'pin') return <PinPicker onBack={() => setView('search')} onPick={pick} />;

  if (view === 'confirm' && picked) {
    const untouched = start && picked === start.place;
    const done = () => {
      if (confirm.naming && !name.trim()) { setNameMissing(true); return; }
      onDone(picked, name.trim());
    };
    return (
      <Screen
        key="confirm"
        back={{ onPress: untouched ? onBack : () => setView('search') }}
        help={false}
        title={confirm.title}
        map={<RideMap accessibilityLabel={t('search.map', { place: picked.name })} dropoff={{ at: picked.at, name: name.trim() || picked.name }} padding={{ bottom: 22 }} />}
        footer={<Button label={confirm.label} onPress={done} />}
      >
        {top}
        <PickedPlace place={picked} addressOnly={Boolean(start && confirm.naming && untouched)} />
        {confirm.naming ? (
          <TextField
            label={t('places.nameLabel')} hint={t('places.nameHint')} value={name} maxLength={40} autoCapitalize="sentences" returnKeyType="done"
            onChangeText={(next) => { setName(next); setNameMissing(false); }} onSubmitEditing={done} error={nameMissing ? t('places.nameMissing') : null}
          />
        ) : null}
        <Button kind="secondary" icon="search" label={t('search.another')} onPress={() => setView('search')} />
        {extra}
      </Screen>
    );
  }

  return (
    <Screen
      key="search"
      back={{ onPress: start ? () => setView('confirm') : onBack }}
      help={false}
      title={title}
      lead={lead}
      footer={skip ? <Button kind="secondary" label={skip.label} onPress={skip.onPress} /> : undefined}
    >
      {top}
      <PlaceSearch label={fieldLabel} text={text} onText={setText} onPick={pick} onMap={() => setView('pin')} />
      {skip && !text.trim() ? <Text variant="small" tone="soft">{skip.note}</Text> : null}
    </Screen>
  );
}

function PickedPlace({ place, addressOnly = false }: { place: Place; addressOnly?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' }}>
      <Icon name="pin" color="goText" top={2} />
      <View style={{ flex: 1 }}>
        {addressOnly ? null : <Text variant="place">{place.name}</Text>}
        {place.detail ? <Text variant={addressOnly ? 'body' : 'small'} tone={addressOnly ? 'ink' : 'soft'}>{place.detail}</Text> : null}
      </View>
    </View>
  );
}

type Spot = 'none' | 'moving' | 'locating' | 'no' | 'far' | Place;

function PinPicker({ onBack, onPick }: { onBack: () => void; onPick: (place: Place) => void }) {
  const { places, locator } = useServices();
  const { wide } = useTheme();
  const t = useT('account');
  const [spot, setSpot] = useState<Spot>('none');
  const [start, setStart] = useState<LngLat | null>(null);
  const newest = useRef(0);

  const rest = (at: LngLat) => {
    const mine = ++newest.current;
    setSpot('moving');
    void places.describe(at).then((place) => { if (mine === newest.current) setSpot(describeSpot(place, t)); });
  };
  const locate = async () => {
    const mine = ++newest.current;
    setSpot('locating');
    const here = await locator.current();
    if (mine !== newest.current) return; // the map was moved by hand meanwhile
    if (here.status !== 'ok') { setSpot('no'); return; }
    if (!places.inServiceArea(here.at)) { setSpot('far'); return; }
    setStart(here.at);
    rest(here.at);
  };
  const place = typeof spot === 'object' ? spot : null;
  return (
    <Screen
      key="pin"
      back={{ onPress: onBack }}
      help={false}
      title={t('pin.title')}
      mapSize="large"
      map={
        <RideMap
          accessibilityLabel={t('pin.map')}
          pickup={start ? { at: start } : null}
          onPickPoint={rest}
          onPickMove={() => { newest.current += 1; setSpot('moving'); }}
          padding={wide ? undefined : { top: 72, bottom: 22 }}
          words={{ pickHere: t('pin.here'), zoomIn: t('pin.zoomIn'), zoomOut: t('pin.zoomOut'), wholeRide: t('pin.reset'), moveHint: t('pin.keys') }}
        />
      }
      footer={<Button label={t('pin.use')} disabledReason={place ? null : t('pin.wait')} onPress={() => { if (place) onPick(place); }} />}
    >
      <View role="status" aria-live="polite">
        {spot === 'moving' ? <Busy label={t('pin.looking')} /> : null}
        {spot === 'locating' ? <Busy label={t('pin.locating')} /> : null}
        {spot === 'no' || spot === 'far' ? <Text>{t(spot === 'no' ? 'pin.locateNo' : 'pin.locateFar')}</Text> : null}
        {place ? <PickedPlace place={place} /> : null}
      </View>
      {spot === 'none' ? <Button kind="secondary" icon="locate" label={t('pin.locate')} onPress={() => void locate()} /> : null}
    </Screen>
  );
}
