import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';
import type { LngLat, Place } from '@blockassist/core';
import { useT } from '@/i18n';
import type { Places } from '@/ports';
import { useMe, useServices } from '@/state';
import { announce, Button, List, Notice, PlaceRow, Section, Skeleton, Text, TextField } from '@/ui';
import { namesHome, ownFirst, samePlace } from './match';
import { usePlaceWords } from './places';

const LETTERS = 3; // fewer say too little to search every address for
const PAUSE = 900;
const KINDS = ['medical', 'shop', 'airport', 'food', 'fun', 'worship', 'address'] as const;

type Found = Awaited<ReturnType<Places['search']>> & { text: string };

interface Props { near: LngLat; skip?: Place | null; onPick: (place: Place) => void }

/** Type to search, or look through the lists without typing anything. */
export function PlaceFinder({ near, skip, onPick }: Props) {
  const t = useT('rider');
  const { places } = useServices();
  const words = usePlaceWords();
  const own = useMe()?.savedPlaces ?? [];
  const [text, setText] = useState('');
  const [again, setAgain] = useState(0);
  const [found, setFound] = useState<Found | null>(null);
  const wanted = text.trim();
  const [lng, lat] = near;

  useEffect(() => {
    if (!wanted) { setFound(null); return; }
    let current = true;
    void places.search(wanted, [lng, lat]).then((answer) => { if (current) setFound({ ...answer, text: wanted }); });
    return () => { current = false; };
  }, [places, wanted, lng, lat, again]);

  const settled = found?.text === wanted ? found : null;
  const list = found ? ownFirst(wanted, own.map(words), found.places, t('place.home')).filter((p) => !skip || !samePlace(p, skip)) : [];
  const noHome = namesHome(wanted, t('place.home')) && !own.some((p) => p.kind === 'home');
  const short = wanted.replace(/\s/g, '').length < LETTERS;
  // Nothing found without having asked the address service: it could not be reached.
  const offline = settled !== null && list.length === 0 && !short && settled.source === 'bundled';

  const news = !settled || (noHome && list.length === 0) ? null : list.length > 0 ? t('find.found', { count: list.length }) : short ? null : offline ? t('find.offline') : t('find.none', { text: wanted });
  // Only once the typing pauses: a count after every letter talks over the letters.
  useEffect(() => {
    if (!news) return;
    const timer = setTimeout(() => announce(news), PAUSE);
    return () => clearTimeout(timer);
  }, [news, wanted]);

  return (
    <>
      <TextField
        label={t('find.label')} icon="search" value={text} onChangeText={setText} autoFocus
        inputMode="search" enterKeyHint="search" autoCorrect={false} autoComplete="off" onSubmitEditing={() => Keyboard.dismiss()}
      />
      {noHome ? <PlaceRow sign place={{ kind: 'home', name: t('where.addHome'), detail: t('where.addHomeDetail') }} to="/me/places" /> : null}
      {!wanted ? <Browse skip={skip} onPick={onPick} />
        : list.length > 0 ? <Rows places={list} onPick={onPick} />
          : !settled ? <Skeleton rows={3} />
            : noHome ? null : short ? <Text tone="soft">{t('find.more')}</Text>
              : offline ? (
                <>
                  <Notice kind="warn" title={t('find.offline')}>{t('find.offlineHelp')}</Notice>
                  <TryAgain onPress={() => { setFound(null); setAgain((n) => n + 1); }} />
                  <Browse skip={skip} onPick={onPick} />
                </>
              ) : <Notice title={t('find.none', { text: wanted })}>{t('find.noneHelp')}</Notice>}
    </>
  );
}

function TryAgain({ onPress }: { onPress: () => void }) {
  const t = useT('common');
  return <Button kind="secondary" icon="refresh" label={t('action.tryAgain')} onPress={onPress} />;
}

function Browse({ skip, onPick }: Pick<Props, 'skip' | 'onPick'>) {
  const t = useT('rider');
  const { places } = useServices();
  const me = useMe();
  const keep = (list: readonly Place[]) => list.filter((p) => !skip || !samePlace(p, skip));
  const yours = keep(me?.savedPlaces ?? []);
  const known = keep(places.suggestions());
  return (
    <>
      {yours.length > 0 ? <Section title={t('kind.yours')}><Rows places={yours} onPick={onPick} /></Section> : null}
      {KINDS.map((kind) => {
        const rows = known.filter((p) => p.kind === kind);
        return rows.length > 0 ? <Section key={kind} title={t(`kind.${kind}`)}><Rows places={rows} onPick={onPick} /></Section> : null;
      })}
    </>
  );
}

export function Rows({ places, onPick }: { places: readonly Place[]; onPick: (place: Place) => void }) {
  const words = usePlaceWords();
  return <List>{places.map((place) => <PlaceRow key={place.id} place={words(place)} onPress={() => onPick(place)} />)}</List>;
}
