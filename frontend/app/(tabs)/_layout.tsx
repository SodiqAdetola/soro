// The top-level screens (T229; docs/design/README.md "Navigation"): Learn and Settings, with the
// bottom TabBar. Screens pushed from them (Account, Downloads) and lessons sit on the root stack
// above this group, so the tab bar shows on top-level screens only. Android back on Settings
// returns to Learn first, then leaves the app.
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { useT } from '../../src/i18n/index.ts';
import { TABS } from '../../src/navigation/routes.ts';
import { TabBar } from '../../src/ui/TabBar.tsx';
import { useTheme } from '../../src/ui/theme.tsx';

function AppTabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const t = useT();
  const active = state.routes[state.index]?.name ?? 'course';
  return (
    <TabBar
      tabs={TABS.map(({ name, labelKey, icon }) => ({ key: name, label: t(labelKey), icon }))}
      active={active}
      onSelect={(name) => {
        const route = state.routes.find((r) => r.name === name);
        if (!route) return;
        const event = emitter.emit({
          type: 'tabPress',
          target: route.key,
          canPreventDefault: true,
        });
        if (name !== active && !event.defaultPrevented) navigateToTab(route.key);
      }}
    />
  );
}

export default function TabsLayout() {
  const { color } = useTheme();
  return (
    <Tabs
      backBehavior="firstRoute"
      tabBar={(props) => <AppTabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: color.bg } }}
    >
      {TABS.map(({ name }) => (
        <Tabs.Screen key={name} name={name} />
      ))}
    </Tabs>
  );
}
