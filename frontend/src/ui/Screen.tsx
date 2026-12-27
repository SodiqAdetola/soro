// Screen (T220; FR-076): the root view of every screen. It paints `bg` and pads the screen by the
// device's safe-area insets (react-native-safe-area-context), so nothing sits under the status
// bar, the Dynamic Island or notch, or the home indicator. Insets are physical (left/right),
// because the hardware is. `edges` leaves an edge to the screen itself: bottom sheets and bars
// (the feedback panel, the lesson bottom bar) run their background under the home indicator and
// pad their own content by the inset (docs/design/README.md "Spacing, layout and shape").
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from './theme.tsx';

export type Edge = 'top' | 'bottom' | 'left' | 'right';
export const ALL_EDGES: readonly Edge[] = ['top', 'bottom', 'left', 'right'];
/** A top-level screen above the TabBar, which owns the bottom edge and pads the home indicator. */
export const TAB_EDGES: readonly Edge[] = ['top', 'left', 'right'];

export function Screen({
  children,
  edges = ALL_EDGES,
  style,
  testID = 'screen',
}: {
  children: ReactNode;
  edges?: readonly Edge[];
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const insets = useSafeAreaInsets();
  const { color } = useTheme();
  const on = (e: Edge) => (edges.includes(e) ? insets[e] : 0);
  return (
    <View
      testID={testID}
      style={[
        styles.screen,
        { backgroundColor: color.bg },
        style,
        {
          paddingTop: on('top'),
          paddingBottom: on('bottom'),
          paddingLeft: on('left'),
          paddingRight: on('right'),
        },
      ]}
    >
      {children}
    </View>
  );
}

/** The bottom inset a sheet or bar that runs under the home indicator pads its content by. */
export const useBottomInset = () => useSafeAreaInsets().bottom;

const styles = StyleSheet.create({ screen: { flex: 1 } });
