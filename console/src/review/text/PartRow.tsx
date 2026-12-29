// One part of an entry in review (FR-015, FR-019), under Details (ChecksSummary.tsx): its role and
// direction, its status in words, its item and version, and its check results, each named in plain
// words from the locale file (`console.text.checkLabel.<checkId>`, the raw ID for a check with no
// label) and marked passed or failed by an icon and in words. Its text is shown above, exactly as
// stored (TextReview.tsx).
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useIntl } from 'react-intl';
import { StyleSheet, View } from 'react-native';
import type { Part } from '../../gateway/types.ts';
import { useConsoleT, type ConsoleKey } from '../../i18n/index.ts';
import { fonts } from '../../ui/controls.tsx';
import { Glyph } from '../../ui/icons.tsx';
import { StateChip } from '../StateChip.tsx';

const failed = (verdict: string) => verdict === 'fail' || verdict === 'error';

/** A check's name in plain words, or its ID where the locale file has no label for it. */
export function useCheckLabel() {
  const t = useConsoleT();
  const { messages } = useIntl();
  return (checkId: string) => {
    const key = `console.text.checkLabel.${checkId}`;
    return Object.hasOwn(messages, key) ? t(key as ConsoleKey) : checkId;
  };
}

export function PartRow({ part }: { part: Part }) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const label = useCheckLabel();
  const v = part.validation;
  return (
    <View style={styles.part} testID={`part-${part.itemId}`}>
      <View style={styles.head}>
        <Text style={styles.role}>{t(`console.text.role.${part.role}`)}</Text>
        {part.direction ? (
          <Text style={styles.meta} color="textMuted">
            {t(`console.text.direction.${part.direction}`)}
          </Text>
        ) : null}
        <StateChip status={part.status} />
        <Text style={styles.meta} color="textMuted">
          {t('console.text.partVersion', { itemId: part.itemId, version: part.version })}
        </Text>
        {v ? (
          <Text style={styles.meta} color="textMuted">
            {t('console.text.checks', { score: v.score, verdict: v.verdict })}
          </Text>
        ) : null}
      </View>
      {v ? (
        <>
          <View style={styles.checkList}>
            {v.checks.map((c) => (
              <View key={c.checkId} style={styles.check}>
                <Glyph
                  name={failed(c.verdict) ? 'cross' : c.verdict === 'pass' ? 'check' : 'dash'}
                  size={18}
                  color={
                    failed(c.verdict) ? 'incorrect' : c.verdict === 'pass' ? 'correct' : 'textMuted'
                  }
                />
                <Text
                  style={styles.checkText}
                  color={
                    failed(c.verdict) ? 'incorrect' : c.verdict === 'pass' ? 'text' : 'textMuted'
                  }
                >
                  {t('console.text.checkResult', { label: label(c.checkId), verdict: c.verdict })}
                </Text>
              </View>
            ))}
          </View>
        </>
      ) : (
        <Text style={styles.meta} color="textMuted">
          {t('console.text.noChecks')}
        </Text>
      )}
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    part: { gap: 6, paddingTop: t.space[1] },
    head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space[2] },
    role: { fontFamily: f.semibold, fontSize: 14, lineHeight: 20 },
    meta: { fontFamily: f.regular, fontSize: 13, lineHeight: 18 },
    checkList: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 6, columnGap: t.space[4] },
    check: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    checkText: { fontFamily: f.regular, fontSize: 15, lineHeight: 20 },
  });
};
