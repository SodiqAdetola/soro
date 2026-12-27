// WordResults (T118; FR-023, FR-030, FR-031; docs/design/README.md "WordResults"): a spoken
// answer's words, each recognised or not, with an icon and the state in words, never colour
// alone. Each row is read as "word: Recognised"; the summary is read first. Words are approved
// target-language text, shown exactly as authored (FR-011).
import type { LanguageProfile } from '@soro/content-schema';
import type { WordResult } from '@soro/engine';
import { StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { Icon } from './Icon.tsx';
import { Text } from './Text.tsx';
import { useStyles, useTheme, type Theme } from './theme.tsx';

export function WordResults({
  words,
  profile,
}: {
  words: readonly WordResult[];
  profile: Pick<LanguageProfile, 'screenReaderLang' | 'direction'>;
}) {
  const t = useT();
  const { color: c } = useTheme();
  const styles = useStyles(makeStyles);
  const recognised = words.filter((w) => w.status === 'recognised').length;
  return (
    <View style={styles.list} testID="word-results">
      <Text variant="bodyStrong" accessibilityRole="header">
        {t('speaking.words.summary', { recognised, total: words.length })}
      </Text>
      {words.map((w) => {
        const ok = w.status === 'recognised';
        const status = t(ok ? 'speaking.words.recognised' : 'speaking.words.notRecognised');
        return (
          <View
            key={w.index}
            accessible
            accessibilityRole="text"
            accessibilityLabel={t('speaking.words.a11y', { word: w.expected, status })}
            accessibilityLanguage={profile.screenReaderLang}
            style={styles.row}
            testID={`word-${w.index}-${w.status}`}
          >
            <Icon
              name={ok ? 'check' : 'notRecognised'}
              size={20}
              color={ok ? 'correct' : 'textMuted'}
            />
            <Text
              variant="targetTile"
              style={[
                { writingDirection: profile.direction },
                ok && { ...styles.underline, textDecorationColor: c.correct },
              ]}
            >
              {w.expected}
            </Text>
            <Text variant="label" color="textMuted">
              {status}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    list: { gap: t.space[2] },
    row: { flexDirection: 'row', alignItems: 'center', gap: t.space[2] },
    underline: { textDecorationLine: 'underline', textDecorationStyle: 'solid' },
  });
