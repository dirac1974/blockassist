import { Redirect, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import type { Place } from '@blockassist/core';
import { useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import { useMe, useMyRides, useServices } from '@/state';
import { announce, Busy, Button, List, ListRow, Notice, Screen, Section, Text, useBackCloses, useTheme } from '@/ui';
import { choosePickup, pickedUpAt, useDraft } from './draft';
import { useElsewhere } from './gate';
import { useMapProps, useMapRoom } from './mapProps';
import { PlaceFinder, Rows } from './PlaceFinder';
import { samePlace } from './match';
import { lookAround, shortList, usePlaceWords } from './places';
import { PickOnMap } from './PickOnMap';

type View = 'here' | 'choose' | 'search' | 'map'; // here: the place we suggest, or the wait for it
type Trouble = 'denied' | 'unavailable' | 'stillNot' | 'outside';

export default function Pickup() {
  const draft = useDraft();
  const elsewhere = useElsewhere();
  if (elsewhere) return <Redirect href={elsewhere} />;
  if (!draft) return <Screen back />;
  if (!draft.to) return <Redirect href="/ride" />;
  return <Choosing to={draft.to} from={draft.from} byHand={draft.byHand} />;
}

function Choosing({ to, from, byHand }: { to: Place; from: Place | null; byHand: boolean }) {
  const t = useT('rider');
  const common = useT('common');
  const router = useRouter();
  const { wide, height, short } = useTheme();
  const map = useMapProps();
  const roomy = useMapRoom();
  const words = usePlaceWords();
  const me = useMe();
  const [picked, setView] = useState<View>('here');
  const view = picked === 'here' && !from && byHand ? 'choose' : picked;
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const asked = useRef(false); // the person tapped, so a second failure needs an answer of its own
  const saved = me?.savedPlaces;

  const suggest = (place: Place) => { asked.current = false; pickedUpAt(place); setTrouble(null); setView('here'); };
  const failed = (what: Trouble) => { setTrouble(what === 'unavailable' && asked.current ? 'stillNot' : what); choosePickup(); setView('here'); };
  useLocation(view === 'here' && !from, saved ?? [], suggest, failed);
  const next = () => router.push('/ride/price');
  const up = view === 'choose' ? 'here' : 'choose';
  useBackCloses(view === 'search' || view === 'map' || (view === 'choose' && from !== null), () => setView(up));

  const near = from?.at ?? lookAround(saved);
  const area = <RideMap {...map} accessibilityLabel={t('map.town')} />;

  switch (view) {
    case 'search':
      return (
        <Screen key="search" back={{ onPress: () => setView('choose') }} title={t('pickup.choose')} map={wide ? area : undefined}>
          <PlaceFinder near={near} skip={to} onPick={suggest} />
        </Screen>
      );
    case 'map':
      return <PickOnMap start={from} onBack={() => setView('choose')} onPick={(place) => { pickedUpAt(place); setView('here'); next(); }} />;
    case 'choose':
      return (
        <Screen key="choose" back={from ? { onPress: () => setView('here') } : true} title={t('pickup.choose')} map={wide ? area : undefined}>
          {trouble ? <TroubleNotice what={trouble} /> : null}
          <List>
            <ListRow icon="search" title={t('pickup.search')} onPress={() => setView('search')} />
            <ListRow icon="pin" title={t('pickup.move')} onPress={() => setView('map')} />
            {trouble === 'outside' || trouble === 'denied' ? null : <ListRow icon="locate" title={t('pickup.here')} onPress={() => { asked.current = true; pickedUpAt(null); setView('here'); }} />}
          </List>
          <Familiar to={to} onPick={suggest} />
        </Screen>
      );
    default:
      if (!from) {
        return (
          <Screen
            key="here" back title={t('pickup.finding')} map={roomy ? area : undefined}
            footer={<Button kind="secondary" label={t('pickup.other')} onPress={choosePickup} />}
          >
            <Busy label={common('state.oneMoment')} />
            <Text>{t('pickup.why')}</Text>
          </Screen>
        );
      }
      return (
        <Screen
          key="here" back title={t('pickup.confirm')} mapSize={height < 720 ? 'small' : short ? 'medium' : 'large'}
          map={roomy ? <RideMap {...map} pickup={from} accessibilityLabel={t('map.pickup', { place: words(from).name })} /> : undefined}
          footer={(
            <>
              <Button label={t('pickup.yes')} onPress={next} />
              <Button kind="secondary" label={t('pickup.other')} onPress={() => setView('choose')} />
            </>
          )}
        >
          <Address place={from} />
        </Screen>
      );
  }
}

/** Asks the phone once each time it is needed. An answer that comes after the person moved on is not used. */
function useLocation(needed: boolean, saved: readonly Place[], onFound: (place: Place) => void, onTrouble: (what: Trouble) => void) {
  const t = useT('rider');
  const { locator, places } = useServices();
  useEffect(() => {
    if (!needed) return;
    let wanted = true;
    void (async () => {
      const spot = await locator.current();
      if (!wanted) return;
      if (spot.status !== 'ok') return onTrouble(spot.status);
      if (!places.inServiceArea(spot.at)) return onTrouble('outside');
      const known = saved.find((p) => samePlace(p, spot));
      const place = known ?? await places.describe(spot.at);
      if (!wanted) return;
      onFound(place);
      announce(t('pickup.confirm'));
    })();
    return () => { wanted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needed]);
}

export function Address({ place }: { place: Place }) {
  const { name, detail } = usePlaceWords()(place);
  return (
    <Section gap={4}>
      <Text variant="placeBig">{name}</Text>
      {detail ? <Text tone="soft">{detail}</Text> : null}
    </Section>
  );
}

function TroubleNotice({ what }: { what: Trouble }) {
  const t = useT('rider');
  return <Notice live title={t(`pickup.${what}`)}>{t(what === 'outside' ? 'pickup.outsideHelp' : what === 'denied' ? 'pickup.deniedHelp' : 'pickup.unavailableHelp')}</Notice>;
}

function Familiar({ to, onPick }: { to: Place; onPick: (place: Place) => void }) {
  const { places } = useServices();
  const me = useMe();
  const rides = useMyRides('rider');
  const saved = me?.savedPlaces ?? [];
  const homes = saved.filter((p) => p.kind === 'home');
  const list = shortList({ saved, been: rides.flatMap((r) => [r.pickup, r.dropoff]), known: places.suggestions(), near: lookAround(saved) });
  return <Rows places={[...homes, ...list].filter((p) => !samePlace(p, to))} onPick={onPick} />;
}
