import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { Place } from '@blockassist/core';
import { useT } from '@/i18n';
import { useServices } from '@/state';
import { Busy, Button, List, PlaceRow, Text, TextField, space } from '@/ui';
import { TOWN } from './savedPlaces';

interface Props { label: string; text: string; onText: (text: string) => void; onPick: (place: Place) => void; onMap: () => void }

/** Type, then tap the right line. If it is not there, point to it on the map instead. */
export function PlaceSearch({ label, text, onText, onPick, onMap }: Props) {
  const { places } = useServices();
  const t = useT('account');
  const [found, setFound] = useState<{ text: string; places: Place[] } | null>(null);
  const asked = text.trim();

  useEffect(() => {
    if (!asked) { setFound(null); return; }
    let latest = true;
    places.search(asked, TOWN)
      .then((answer) => answer.places, () => [])
      .then((list) => { if (latest) setFound({ text: asked, places: list }); });
    return () => { latest = false; };
  }, [asked, places]);

  const waiting = asked !== '' && found?.text !== asked;
  const nothing = !waiting && found !== null && found.places.length === 0;
  return (
    <View style={{ gap: space.lg }}>
      <TextField
        label={label} hint={t('search.privacy')} icon="search" value={text} onChangeText={onText}
        autoCorrect={false} autoCapitalize="words" autoComplete="street-address" returnKeyType="search" maxLength={120}
      />
      <View role="status" aria-live="polite">
        {waiting && !found?.places.length ? <Busy label={t('search.looking')} /> : null}
        {!waiting && found && found.places.length > 0 ? <Text variant="small" tone="soft">{t('search.found', { count: found.places.length })}</Text> : null}
        {nothing ? (
          <View style={{ gap: space.xs }}>
            <Text variant="bodyBold">{t('search.none', { text: found.text })}</Text>
            <Text variant="small" tone="soft">{t('search.noneBody')}</Text>
          </View>
        ) : null}
      </View>
      {asked && found && found.places.length > 0 ? (
        <List>{found.places.map((place) => <PlaceRow key={place.id} place={place} onPress={() => onPick(place)} />)}</List>
      ) : null}
      {found && !waiting ? <Button kind="secondary" icon="pin" label={t('search.useMap')} onPress={onMap} /> : null}
    </View>
  );
}
