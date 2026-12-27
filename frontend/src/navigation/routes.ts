// The route table (T229; docs/design/README.md "Navigation"). Every file in `frontend/app/` is
// classified here, and a test fails when one is added without being classified:
// - `tab`: a top-level destination, shown with the bottom TabBar (Learn, Settings);
// - `pushed`: pushed from a tab, with a ScreenHeader and its back button, the iOS swipe-back
//   gesture, and the Android back button (the native stack's default);
// - `modal`: a lesson, full screen, left only through its close button (progress is saved after
//   every answer, so leaving never loses it); Android back closes it the same way;
// - `gate`: shown before the app (the age screen), which cannot be swiped away;
// - `redirect` and `layout`: no screen of their own.
import type { IconName } from '../ui/Icon.tsx';
import type { MessageKey } from '../i18n/index.ts';

export type RouteKind = 'tab' | 'pushed' | 'modal' | 'gate' | 'redirect' | 'layout';

export const ROUTES = {
  _layout: 'layout',
  index: 'redirect',
  '(tabs)/_layout': 'layout',
  '(tabs)/course': 'tab',
  '(tabs)/settings': 'tab',
  'downloads/index': 'pushed',
  'account/index': 'pushed',
  'account/manage': 'pushed',
  'account/email': 'pushed',
  'account/sign-out': 'pushed',
  'account/delete': 'pushed',
  'lesson/[lessonId]': 'modal',
  'lesson/complete': 'modal',
  'lesson/jump-result': 'modal',
  'age-screen': 'gate',
} as const satisfies Record<string, RouteKind>;

export type RouteName = keyof typeof ROUTES;

export const routesOfKind = (kind: RouteKind): RouteName[] =>
  (Object.keys(ROUTES) as RouteName[]).filter((name) => ROUTES[name] === kind);

/** The tabs, in order. `name` is the route inside the `(tabs)` group. */
export const TABS: readonly {
  name: 'course' | 'settings';
  labelKey: MessageKey;
  icon: IconName;
}[] = [
  { name: 'course', labelKey: 'nav.learn', icon: 'learn' },
  { name: 'settings', labelKey: 'nav.settings', icon: 'settings' },
];

export type StackScreenOptions = {
  presentation: 'card' | 'fullScreenModal';
  gestureEnabled: boolean;
  animation?: 'slide_from_bottom';
};

/** How the root stack presents a route. */
export function stackScreenOptions(name: RouteName): StackScreenOptions {
  switch (ROUTES[name]) {
    case 'modal':
      return {
        presentation: 'fullScreenModal',
        gestureEnabled: false,
        animation: 'slide_from_bottom',
      };
    case 'gate':
      return { presentation: 'card', gestureEnabled: false };
    default:
      return { presentation: 'card', gestureEnabled: true };
  }
}

/** The routes the root stack declares: everything outside the tabs group, and the group. */
export const ROOT_STACK_ROUTES: readonly string[] = [
  '(tabs)',
  ...(Object.keys(ROUTES) as RouteName[]).filter(
    (name) => !name.startsWith('(tabs)/') && ROUTES[name] !== 'layout',
  ),
];
