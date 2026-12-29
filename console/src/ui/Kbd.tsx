// A keyboard hint (docs/design/README.md "Keyboard hint"): the key's name in a `kbd` element.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { createElement } from 'react';
import { StyleSheet, View } from 'react-native';

export function Kbd({ keys }: { keys: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.kbd}>
      {createElement('kbd', { style: { font: 'inherit' } }, <Text variant="label">{keys}</Text>)}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    kbd: {
      minWidth: 24,
      minHeight: 24,
      paddingHorizontal: t.space[1],
      borderRadius: t.radius.s,
      backgroundColor: t.color.surfaceSunken,
      borderColor: t.color.borderStrong,
      borderWidth: 1,
      borderBottomWidth: 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
