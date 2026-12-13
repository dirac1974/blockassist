import { useEffect, useMemo, useState } from 'react';
import { View, Text, FlatList, Switch, StyleSheet, Platform } from 'react-native';
import { SafeAreaView } from 'react-native';
import {
  Event,
  fetchUpcomingEvents,
} from '../services/events';
import EventCard from '../components/EventCard';
import {
  getZoneAt,
} from '../services/hot-zones';
import { useNightTheme } from '../hooks/useNightTheme';
import ZoneIndicator from '../components/ZoneIndicator';
import { useUserLocation, resolveLocation } from '../hooks/useUserLocation';
import { computeAssistantMatching } from '../services/assistant-matching';

export default function EventsScreen(): JSX.Element {
  const { theme, night } = useNightTheme();
  const [events, setEvents] = useState<Event[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [eventBoostEnabled, setEventBoostEnabled] = useState(true);
  const { location } = useUserLocation();
  const loc = resolveLocation(location);

  useEffect(() => {
    fetchUpcomingEvents()
      .then(setEvents)
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : 'Could not load events.'));
  }, []);

  const matching = useMemo(() => {
    return computeAssistantMatching({
      userLat: loc.lat,
      userLng: loc.lng,
      events: eventBoostEnabled ? events : [],
    });
  }, [events, eventBoostEnabled, loc.lat, loc.lng]);

  const zone = getZoneAt(loc.lat, loc.lng);
  const eventBoost = matching.components.eventBoost;
  const zoneSurge = matching.components.zone;
  const nightSurge = matching.components.night;
  const combinedSurge = matching.effectiveSurge;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <View style={[styles.root, Platform.OS === 'android' && { paddingTop: 8 }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: theme.text }]}>Las Vegas events</Text>
          <View style={styles.toggleRow}>
            <Text style={{ color: theme.text }}>Event boost</Text>
            <Switch value={eventBoostEnabled} onValueChange={setEventBoostEnabled} />
          </View>
        </View>

        <View style={styles.surgeRow}>
          <ZoneIndicator zone={zone} multiplier={zoneSurge} />
          <View style={styles.surgePill} accessibilityLabel={`Combined effective surge ${combinedSurge.toFixed(2)}x`}>
            <Text style={styles.surgeLabel}>Effective surge</Text>
            <Text style={styles.surgeValue}>{combinedSurge.toFixed(2)}×</Text>
          </View>
        </View>

        <Text style={[styles.note, { color: theme.textMuted }]}>
          Zone {zoneSurge.toFixed(2)}× · event boost {matching.components.eventFactor.toFixed(2)}× · night {nightSurge.toFixed(2)}×{night ? ' (active)' : ''}{matching.capped ? ' · capped' : ''}
        </Text>

        {eventBoost.contributors.length > 0 && (
          <Text style={[styles.note, { color: theme.textMuted }]}>
            Top event: {eventBoost.contributors[0].eventTitle} ({(eventBoost.contributors[0].contribution * 100).toFixed(0)}%)
          </Text>
        )}

        <FlatList
          data={events}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <EventCard event={item} />}
          ListEmptyComponent={<Text style={{ color: theme.textMuted }}>{loadError ? `Could not load events: ${loadError}` : 'No events found.'}</Text>}
          contentContainerStyle={{ paddingBottom: 24 }}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 22, fontWeight: 'bold' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  surgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  surgePill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: '#1a73e8' },
  surgeLabel: { color: '#dfe9ff', fontSize: 10, fontWeight: '600' },
  surgeValue: { color: '#fff', fontWeight: '800' },
  note: { fontSize: 12, marginBottom: 4 },
});
