import { Tabs } from 'expo-router/js-tabs';
import { router, useSegments } from 'expo-router';
import { useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Role } from '@blockassist/core';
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

export default function TabsLayout() {
  const { c, wide } = useTheme();
  const insets = useSafeAreaInsets();
  const mode = useMode();
  const [barHeight, setBarHeight] = useState(0);
  return (
    <InTabs value>
      <TabBarSpace value={wide ? barHeight : 0}>
        <Tabs
          screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.ground } }}
          tabBar={({ state }) => (
            <TabBar
              mode={mode}
              current={state.routes[state.index]?.name ?? ''}
              onGo={(path) => router.navigate(path)}
              bottomInset={insets.bottom}
              onHeight={setBarHeight}
            />
          )}
        >
          {TAB_ROUTES.map((name) => <Tabs.Screen key={name} name={name} />)}
        </Tabs>
      </TabBarSpace>
    </InTabs>
  );
}
