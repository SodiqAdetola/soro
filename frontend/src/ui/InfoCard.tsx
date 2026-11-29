// InfoCard (Phase 5, T232; docs/design/README.md "InfoCard", bundle.css `.so-card`): a card on
// `surface` with a title, body text and actions, such as the account invitation on the
// lesson-complete screen. Never a modal, and never on `brand-field`: calls to action do not use it
// (README "Colour").
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { useStyles, type Theme } from './theme.tsx';

export function InfoCard({
  title,
  body,
  children,
  testID,
}: {
  title: string;
  body?: ReactNode;
  children?: ReactNode;
  testID?: string;
}) {
  const styles = useStyles(makeStyles);
  return (
    <View testID={testID} style={styles.card}>
      <View accessible>
        <Text variant="title" accessibilityRole="header">
          {title}
        </Text>
        {typeof body === 'string' ? <Text color="textMuted">{body}</Text> : body}
      </View>
      {children}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    card: {
      borderRadius: t.radius.l,
      padding: t.space[4],
      gap: t.space[3],
      backgroundColor: t.color.surface,
      boxShadow: t.shadow.raised,
    },
  });
