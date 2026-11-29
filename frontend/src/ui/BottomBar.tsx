// BottomBar (T222; docs/design/screens.md "Exercise screens share a bottom bar"): a hairline
// `border` on top, `space-4` sides, holding the screen's one primary action. Its background runs
// under the home indicator and its content is padded by the bottom inset (FR-076).
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useBottomInset } from './Screen.tsx';
import { useStyles, type Theme } from './theme.tsx';

export function BottomBar({ children, testID }: { children: ReactNode; testID?: string }) {
  const styles = useStyles(makeStyles);
  const bottom = useBottomInset();
  return (
    <View testID={testID} style={[styles.bar, { paddingBottom: styles.bar.paddingTop + bottom }]}>
      {children}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    bar: {
      paddingTop: t.space[4],
      paddingHorizontal: t.space[4],
      gap: t.space[2],
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.color.border,
      backgroundColor: t.color.bg,
    },
  });
