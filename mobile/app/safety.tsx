import { ScrollView, View, Text, StyleSheet, Switch, Pressable, AppState } from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'expo-router';
import { Card } from '../components/Card';
import { Button } from '../components/Button';
import { SafetySession, SafetyStatus, safetyTimings } from '../services/night-mode';
import { useNightTheme } from '../hooks/useNightTheme';
import {
  UpdateResult,
  checkInSafetySession,
  endSafetySession,
  loadPersistedSafetySession,
  startSafetySession,
  tickSafetySession,
  triggerSafetySos,
} from '../services/safety-background';

// LV-005 safety screen. The persisted session is the source of truth: every
// action goes through the race-protected helpers in services/safety-background
// and the screen adopts whatever they return, so a foreground tick can never
// resurrect a session that was ended or overwrite a newer check-in.

const FOREGROUND_TICK_MS = 30_000;

export default function SafetyScreen(): JSX.Element {
  const { theme, night } = useNightTheme();
  const [session, setSession] = useState<SafetySession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const endingRef = useRef(false);

  const adopt = useCallback((r: UpdateResult): void => {
    if (endingRef.current) return;
    setSession(r.session);
  }, []);

  const fail = useCallback((what: string) => (e: unknown): void => {
    setError(`${what} failed: ${e instanceof Error ? e.message : String(e)}`);
  }, []);

  const refresh = useCallback((): void => {
    if (endingRef.current) return;
    tickSafetySession().then(adopt).catch(fail('Safety update'));
  }, [adopt, fail]);

  useEffect(() => {
    loadPersistedSafetySession()
      .then((s) => {
        if (!endingRef.current) setSession(s);
      })
      .then(refresh)
      .catch(fail('Loading the safety session'));
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh, fail]);

  const active = session !== null;
  useEffect(() => {
    if (!active) return;
    const id = setInterval(refresh, FOREGROUND_TICK_MS);
    return () => clearInterval(id);
  }, [active, refresh]);

  const onStart = (): void => {
    setError(null);
    endingRef.current = false;
    startSafetySession().then(setSession).catch(fail('Starting the session'));
  };
  const onCheckIn = (): void => {
    checkInSafetySession().then(adopt).catch(fail('Check-in'));
  };
  const onSOS = (): void => {
    triggerSafetySos().then(adopt).catch(fail('SOS'));
  };
  const onEnd = (): void => {
    endingRef.current = true;
    endSafetySession()
      .then(() => setSession(null))
      .catch(fail('Ending the session'))
      .finally(() => {
        endingRef.current = false;
      });
  };

  const timings = useMemo(() => (session ? safetyTimings(session) : null), [session]);
  const status: SafetyStatus = session?.status ?? 'inactive';

  return (
    <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.background }]}>
      <Text style={[styles.heading, { color: theme.text }]}>Safety</Text>
      <Text style={[styles.muted, { color: theme.textMuted }]}>
        {night ? 'Night window active — extra availability boost is on.' : 'Daytime.'}
      </Text>

      {error && <Text style={styles.error}>{error}</Text>}

      <Card title="Route sharing">
        <View style={styles.row}>
          <Text style={[styles.label, { color: theme.text }]}>Share live route with selected contacts</Text>
          <Switch value={false} disabled />
        </View>
        <Text style={[styles.note, { color: theme.textMuted }]}>
          Coming soon. Route sharing is not built yet; nothing is shared.
        </Text>
      </Card>

      <Card title="Buddy check-in">
        {session ? (
          <ActiveSession theme={theme} status={status} timings={timings} onCheckIn={onCheckIn} onEnd={onEnd} onSOS={onSOS} />
        ) : (
          <View>
            <Text style={[styles.note, { color: theme.textMuted }]}>
              Starts a 20-minute check-in cycle. Miss a check-in by 10 minutes and the session goes to SOS: this phone
              shows a notification naming your emergency contacts. Contacts are not messaged automatically yet; you
              need to call or text them.
            </Text>
            <Button label="Start buddy session" onPress={onStart} />
          </View>
        )}
      </Card>

      <Card title="Emergency contacts">
        <Text style={[styles.note, { color: theme.textMuted }]}>
          Add up to 3 trusted contacts. They're stored only on this device (via expo-secure-store) until you opt to share.
        </Text>
        <Link href="/safety-contacts" asChild>
          <Button label="Manage contacts" variant="secondary" />
        </Link>
      </Card>

      <Card title="Late-night venues">
        <Text style={[styles.note, { color: theme.textMuted }]}>
          24-hour casinos and late-night spots are tagged in the marketplace so you don't get sent to a place that just closed.
        </Text>
      </Card>
    </ScrollView>
  );
}

function ActiveSession({
  theme,
  status,
  timings,
  onCheckIn,
  onEnd,
  onSOS,
}: {
  theme: ReturnType<typeof useNightTheme>['theme'];
  status: SafetyStatus;
  timings: ReturnType<typeof safetyTimings> | null;
  onCheckIn: () => void;
  onEnd: () => void;
  onSOS: () => void;
}): JSX.Element {
  return (
    <View>
      <View style={[styles.statusPill, statusStyle(status)]}>
        <Text style={styles.statusText}>{status.toUpperCase()}</Text>
      </View>
      {timings && (
        <View>
          <Text style={{ color: theme.textMuted }}>
            Last check-in {timings.minutesSinceCheckIn.toFixed(0)}m ago
          </Text>
          <Text style={{ color: theme.textMuted }}>
            Next prompt in {timings.minutesUntilLate.toFixed(0)}m · auto-escalate to SOS in {timings.minutesUntilSos.toFixed(0)}m
          </Text>
        </View>
      )}
      <Button label="I'm OK (check in)" onPress={onCheckIn} />
      <Button label="End session" variant="secondary" onPress={onEnd} />
      <Pressable onPress={onSOS} style={styles.sosButton} accessibilityRole="button">
        <Text style={styles.sosText}>Trigger SOS</Text>
      </Pressable>
      {status === 'sos' && (
        <Text style={[styles.sosNote, { color: theme.text }]}>
          SOS is on. Your contacts have NOT been messaged: call or text them yourself, or call 911.
        </Text>
      )}
    </View>
  );
}

function statusStyle(status: SafetyStatus): object {
  switch (status) {
    case 'active': return { backgroundColor: '#16a34a' };
    case 'late':   return { backgroundColor: '#f59e0b' };
    case 'sos':    return { backgroundColor: '#dc2626' };
    case 'inactive':
    default:       return { backgroundColor: '#6b7280' };
  }
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12, flexGrow: 1 },
  heading: { fontSize: 24, fontWeight: '700' },
  muted: { fontSize: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  label: { flexShrink: 1, fontSize: 14 },
  note: { fontSize: 12, marginVertical: 8 },
  statusPill: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, marginBottom: 8 },
  statusText: { color: '#fff', fontWeight: '700', fontSize: 11 },
  sosButton: { backgroundColor: '#dc2626', paddingVertical: 14, borderRadius: 8, marginTop: 8, alignItems: 'center' },
  sosText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  sosNote: { fontSize: 13, fontWeight: '600', marginTop: 8 },
  error: { color: '#b00020', fontSize: 12 },
});
