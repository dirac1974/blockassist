import { useRef, useState } from 'react';
import { View } from 'react-native';
import type { LngLat, Place } from '@blockassist/core';
import { useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import { useServices } from '@/state';
import { Button, Screen, Text } from '@/ui';
import { useMapProps, useMapRoom } from './mapProps';
import { usePlaceWords } from './places';

/** The map moves under a sign that stands still in the middle. The address follows in words. */
export function PickOnMap({ start, onBack, onPick }: { start: Place | null; onBack: () => void; onPick: (place: Place) => void }) {
  const t = useT('rider');
  const { places } = useServices();
  const words = usePlaceWords();
  const map = useMapProps();
  const roomy = useMapRoom();
  const [place, setPlace] = useState<Place | null>(start);
  const [looking, setLooking] = useState(false);
  const question = useRef(0);
  // A tap while the map still glides or the address is looked up counts: it takes the next answer.
  const wanted = useRef(false);
  const [waiting, setWaiting] = useState(false);
  const want = (on: boolean) => { wanted.current = on; setWaiting(on); };

  const rested = (at: LngLat) => {
    const mine = (question.current += 1);
    void places.describe(at).then((found) => {
      if (mine !== question.current) return;
      setPlace(found);
      setLooking(false);
      if (wanted.current) { want(false); onPick(found); }
    });
  };
  const moving = () => { question.current += 1; setLooking(true); };

  const shown = place && !looking ? words(place) : null;
  const picker = (
    // Touching the map again means: not that spot after all.
    <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} onPointerDown={() => want(false)}>
      <RideMap {...map} pickup={place} onPickPoint={rested} onPickMove={moving} accessibilityLabel={t('map.choose')} />
    </View>
  );
  return (
    <Screen
      key="map" back={{ onPress: onBack }} title={t('pickup.mapTitle')} mapSize="large"
      map={roomy ? picker : undefined}
      footer={(
        <Button
          label={t('pickup.mapUse')} loading={waiting} onPress={() => { if (looking) want(true); else if (place) onPick(place); }}
          disabledReason={place || looking ? null : t('pickup.mapFirst')}
        />
      )}
    >
      {roomy ? null : <View style={{ height: 300 }}>{picker}</View>}
      <View role="status" aria-live="polite" style={{ minHeight: 62 }}>
        {shown ? <><Text variant="place">{shown.name}</Text><Text variant="small" tone="soft">{shown.detail}</Text></>
          : looking ? <Text tone="soft">{t('pickup.mapLooking')}</Text> : null}
      </View>
    </Screen>
  );
}
