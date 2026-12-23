import { Redirect, type Href } from 'expo-router';
import type { Role } from '@blockassist/core';

interface Gate { onboarded: boolean; activeRideId: string | null; mode: Role }

// Until the services are connected: a first visit.
const gate: Gate = { onboarded: false, activeRideId: null, mode: 'rider' };

export default function Index() {
  return <Redirect href={next(gate)} />;
}

function next({ onboarded, activeRideId, mode }: Gate): Href {
  if (!onboarded) return '/welcome';
  if (mode === 'driver') return '/drive';
  return activeRideId ? { pathname: '/ride/live/[id]', params: { id: activeRideId } } : '/ride';
}
