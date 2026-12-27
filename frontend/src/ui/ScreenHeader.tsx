// ScreenHeader (T228; docs/design/README.md "Navigation", bundle.css `.so-header`): the header of
// every screen pushed from a tab. A back button at the start (chevron and the word "Back", or the
// previous screen's title, in `link`, at least `size-touch`), the screen title in `title`, and
// optionally one action at the end. The title may be left out when the page sets its own
// heading, so a screen never has two. Lessons do not use it: they are modal, with a close button.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { Icon } from './Icon.tsx';
import { Text } from './Text.tsx';
import { useStyles, type Theme } from './theme.tsx';

/** bundle.css `.so-header__spacer`: keeps the title centred when there is no end action. */
const END_SLOT = 88;

export function ScreenHeader({
  title,
  onBack,
  backLabel,
  action,
  testID = 'screen-header',
}: {
  title?: string;
  onBack: () => void;
  /** The previous screen's title; "Back" by default. */
  backLabel?: string;
  action?: ReactNode;
  testID?: string;
}) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const label = backLabel ?? t('nav.back');
  return (
    <View style={styles.header} testID={testID}>
      <Pressable
        testID={`${testID}-back`}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onBack}
        hitSlop={4}
        style={styles.back}
      >
        <Icon name="back" color="link" testID={`${testID}-back-icon`} />
        <Text variant="bodyStrong" color="link" numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
      <View style={styles.titleSlot}>
        {title ? (
          <Text variant="title" accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
        ) : null}
      </View>
      <View style={styles.end}>{action}</View>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[2],
      minHeight: t.size.touch,
      paddingHorizontal: t.space[2],
    },
    back: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[1],
      minHeight: t.size.touch,
      minWidth: t.size.touch,
      paddingStart: t.space[1],
      paddingEnd: t.space[3],
      borderRadius: t.radius.m,
    },
    titleSlot: { flex: 1 },
    title: { textAlign: 'center' },
    end: { minWidth: END_SLOT, alignItems: 'flex-end' },
  });
