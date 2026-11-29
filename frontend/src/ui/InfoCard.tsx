// InfoCard (Phase 5; docs/design/README.md "InfoCard", bundle.css `.so-card`): a card with a
// title, body text and actions. The `brand` variant, on `brand-field`, is the account
// invitation (screens.md 7). Never a modal.
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { useStyles, type Theme } from './theme.tsx';

export function InfoCard({
  title,
  body,
  children,
  variant = 'surface',
  testID,
}: {
  title: string;
  body?: ReactNode;
  children?: ReactNode;
  variant?: 'surface' | 'brand';
  testID?: string;
}) {
  const styles = useStyles(makeStyles);
  const brand = variant === 'brand';
  return (
    <View testID={testID} style={[styles.card, brand ? styles.brand : styles.surface]}>
      <View accessible>
        <Text variant="title" color={brand ? 'onBrand' : 'text'} accessibilityRole="header">
          {title}
        </Text>
        {typeof body === 'string' ? (
          <Text color={brand ? 'onBrandMuted' : 'textMuted'}>{body}</Text>
        ) : (
          body
        )}
      </View>
      {children}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    card: { borderRadius: t.radius.l, padding: t.space[4], gap: t.space[3] },
    surface: { backgroundColor: t.color.surface, boxShadow: t.shadow.raised },
    brand: { backgroundColor: t.color.brandField },
  });
