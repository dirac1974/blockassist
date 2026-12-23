import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import type { Place } from '@blockassist/core';
import { useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import { useMe, useMyRides, useServices } from '@/state';
import { PlaceRow, Screen, space, useTheme } from '@/ui';
import { clearDraft, goingTo } from './draft';
import { useElsewhere } from './gate';
import { useMapProps, useMapRoom } from './mapProps';
import { PlaceFinder, Rows } from './PlaceFinder';
import { lookAround, shortList, usePlaceWords } from './places';
import { SearchButton } from './SearchButton';
import { ReviewWaiting, RideWaiting } from './Waiting';

export default function WhereTo() {
  const t = useT('rider');
  const router = useRouter();
  const { wide } = useTheme();
  const { places } = useServices();
  const me = useMe();
  const rides = useMyRides('rider');
  const elsewhere = useElsewhere();
  const words = usePlaceWords();
  const map = useMapProps();
  const roomy = useMapRoom();
  const [searching, setSearching] = useState(false);
  useFocusEffect(useCallback(() => { clearDraft(); return () => setSearching(false); }, []));

  if (elsewhere || !me) return <Redirect href={elsewhere ?? '/welcome'} />;

  const go = (place: Place) => { goingTo(me, place); router.push('/ride/pickup'); };
  const near = lookAround(me.savedPlaces);
  const town = <RideMap {...map} accessibilityLabel={t('map.town')} />;

  if (searching) {
    return (
      <Screen key="find" back={{ onPress: () => setSearching(false) }} title={t('find.title')} map={wide ? town : undefined}>
        <PlaceFinder near={near} onPick={go} />
      </Screen>
    );
  }

  const home = me.savedPlaces.find((p) => p.kind === 'home');
  const list = shortList({ saved: me.savedPlaces, been: rides.map((r) => r.dropoff), known: places.suggestions(), near });
  const newHere = me.ridesCompleted === 0; // on a first visit nothing stands between a person and their first ride
  return (
    <Screen key="where" title={t('where.title')} map={roomy ? town : undefined} mapSize="small">
      <RideWaiting rides={rides} />
      {newHere ? null : <ReviewWaiting />}
      {home
        ? <PlaceRow sign place={words(home)} onPress={() => go(home)} />
        : <PlaceRow sign place={{ kind: 'home', name: t('where.addHome'), detail: t('where.addHomeDetail') }} onPress={() => router.push('/me/places')} />}
      <SearchButton label={t('where.search')} onPress={() => setSearching(true)} />
      <View style={{ marginTop: -space.sm }}><Rows places={list} onPick={go} /></View>
      {newHere ? <ReviewWaiting /> : null}
    </Screen>
  );
}
