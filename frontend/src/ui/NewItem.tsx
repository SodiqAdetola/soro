// NewItem (T204; FR-071; docs/design/README.md "NewItem"): marks a learning item met for the first
// time and shows its meaning. "New" is said in words beside an icon, never by colour alone
// (FR-031), and screen readers read the form and meaning together (FR-030). The form is approved
// target-language text, shown in TargetText exactly as given (FR-011).
import type { LanguageProfile } from '@soro/content-schema';
import { StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { Icon } from './Icon.tsx';
import { TargetText } from './TargetText.tsx';
import { Text } from './Text.tsx';
import { useStyles, type Theme } from './theme.tsx';

export type NewItemProps = {
  /** The item's target form; absent for an item with no forms (a grammar point). */
  form?: string | undefined;
  meaning: string;
  profile: Pick<LanguageProfile, 'screenReaderLang' | 'direction'>;
  testID?: string;
};

export function NewItem({ form, meaning, profile, testID }: NewItemProps) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const label = form
    ? t('lesson.newItem.a11y', { form, meaning })
    : t('lesson.newItem.a11yMeaningOnly', { meaning });
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      style={styles.card}
      testID={testID}
    >
      <View style={styles.chip}>
        <Icon name="new" size={16} color="onPrimarySubtle" />
        <Text variant="label" color="onPrimarySubtle">
          {t('lesson.newItem.label')}
        </Text>
      </View>
      {form ? <TargetText text={form} profile={profile} variant="targetBody" /> : null}
      <Text color="textMuted">{meaning}</Text>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    card: {
      backgroundColor: t.color.primarySubtle,
      borderRadius: t.radius.m,
      paddingVertical: t.space[3],
      paddingHorizontal: t.space[4],
      gap: t.space[1],
    },
    chip: { flexDirection: 'row', alignItems: 'center', gap: t.space[1] },
  });
