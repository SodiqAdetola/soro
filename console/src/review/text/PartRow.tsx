// One part of an entry in review (FR-015, FR-019): its role and direction, its text exactly as
// stored with its language's `lang` and writing direction, its status, and its check results.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { StyleSheet, View } from 'react-native';
import type { Part } from '../../gateway/types.ts';
import { useConsoleT } from '../../i18n/index.ts';
import { StateChip } from '../StateChip.tsx';

export function PartRow({ part }: { part: Part }) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const v = part.validation;
  return (
    <View style={styles.row}>
      <View style={styles.meta}>
        <Text variant="label">{t(`console.text.role.${part.role}`)}</Text>
        {part.direction ? (
          <Text variant="bodyS" color="textMuted">
            {t(`console.text.direction.${part.direction}`)}
          </Text>
        ) : null}
        <StateChip status={part.status} />
      </View>
      <View style={styles.text}>
        <Text
          variant={
            part.languageCode === part.lang || part.writingDirection === 'ltr'
              ? 'body'
              : 'targetBody'
          }
          {...({ lang: part.lang, dir: part.writingDirection } as object)}
        >
          {part.text}
        </Text>
      </View>
      <View style={styles.checks}>
        {v ? (
          <>
            <Text variant="bodyS">
              {t('console.text.checks', { score: v.score, verdict: v.verdict })}
            </Text>
            {v.checks.map((c) => (
              <Text
                key={c.checkId}
                variant="bodyS"
                color={c.verdict === 'fail' || c.verdict === 'error' ? 'incorrect' : 'textMuted'}
              >
                {t('console.text.check', {
                  checkId: c.checkId,
                  verdict: c.verdict,
                  score: c.score,
                })}
              </Text>
            ))}
          </>
        ) : (
          <Text variant="bodyS" color="textMuted">
            {t('console.text.noChecks')}
          </Text>
        )}
      </View>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      gap: t.space[4],
      padding: t.space[3],
      backgroundColor: t.color.surface,
      borderRadius: t.radius.m,
      borderWidth: 1,
      borderColor: t.color.border,
    },
    meta: { width: 160, gap: t.space[1] },
    text: { flex: 1 },
    checks: { width: 260, gap: 2 },
  });
