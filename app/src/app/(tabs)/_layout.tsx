import { Tabs } from 'expo-router/js-tabs';
import { useSegments } from 'expo-router';
import { useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Role } from '@blockassist/core';
import { useBusyDriving } from '@/features/driver/useBusyDriving';
import { useMe } from '@/state';
import { TabBar, useTheme } from '@/ui';
import { TAB_SETS } from '@/ui/TabBar';
import { InTabs, TabBarSpace } from '@/ui/Screen';

// The router shows only the pages named here; both sets, because a person can switch to driving.
const TAB_ROUTES = [...new Set([...TAB_SETS.rider, ...TAB_SETS.driver].map((tab) => tab.route))];

/** An opened rider or driver page decides which tabs show; on Me, the person's own side does. */
function useMode(): Role {
  const section = (useSegments() as string[])[1];
  const me = useMe();
  if (section === 'drive') return 'driver';
  if (section === 'ride' || section === 'rides') return 'rider';
  return me?.mode ?? 'rider';
}

/** Like a live ride of a rider: during an offer or a drive the whole page is about that one thing. */
function useNoTabs(): boolean {
  const [, section, page] = useSegments() as string[];
  const busy = useBusyDriving();
  return busy && section === 'drive' && page !== 'earnings';
}

export default function TabsLayout() {
  const { c, wide } = useTheme();
  const insets = useSafeAreaInsets();
  const mode = useMode();
  const noTabs = useNoTabs();
  const [barHeight, setBarHeight] = useState(0);
  return (
    <InTabs value={!noTabs}>
      <TabBarSpace value={wide && !noTabs ? barHeight : 0}>
        <Tabs
          screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.ground } }}
          tabBar={({ state }) => (noTabs ? null : (
            <TabBar
              mode={mode}
              current={state.routes[state.index]?.name ?? ''}
              bottomInset={insets.bottom}
              onHeight={setBarHeight}
            />
          ))}
        >
          {TAB_ROUTES.map((name) => <Tabs.Screen key={name} name={name} />)}
        </Tabs>
      </TabBarSpace>
    </InTabs>
  );
}
