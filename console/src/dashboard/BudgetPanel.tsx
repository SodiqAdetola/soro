// This month's spend against each cap (spec 002 T061; FR-011; research D11), for the maintainer:
// one meter per cap, named by what it pays for, from `soro budget status`.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useIntl } from 'react-intl';
import { StyleSheet, View } from 'react-native';
import type { BudgetStatus } from '../gateway/types.ts';
import { useConsoleT } from '../i18n/index.ts';
import { card, fonts, Meter } from '../ui/controls.tsx';

const usd = (n: number) => n.toFixed(2);

/** "Drafting text" or "Voice audio" where a cap covers only those calls; else its task names. */
export function capName(tasks: string[], t: ReturnType<typeof useConsoleT>) {
  if (tasks.length && tasks.every((k) => k.startsWith('draft.'))) return t('console.spend.draft');
  if (tasks.length && tasks.every((k) => k.startsWith('tts.') || k === 'synthesize'))
    return t('console.spend.voice');
  if (tasks.length && tasks.every((k) => k.startsWith('check.'))) return t('console.spend.check');
  return tasks.join(', ');
}

/** "2026-12" as "December 2026" in the interface language. */
function monthName(month: string, locale: string) {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  return new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function BudgetPanel({ budget }: { budget: BudgetStatus }) {
  const t = useConsoleT();
  const { locale } = useIntl();
  const styles = useStyles(makeStyles);
  return (
    <View role="region" aria-labelledby="spend-title" style={styles.card} testID="budget">
      <View style={styles.head}>
        <Text role="heading" aria-level={2} nativeID="spend-title" style={styles.title}>
          {t('console.spend.title')}
        </Text>
        <Text style={styles.small} color="textMuted">
          {monthName(budget.month, locale)}
        </Text>
      </View>
      {budget.caps.length ? (
        budget.caps.map((c) => {
          const name = capName(c.tasks, t) + (c.env ? ` (${c.env})` : '');
          const amount = t(c.reached ? 'console.spend.reached' : 'console.spend.amount', {
            spent: usd(c.spentUsd),
            limit: usd(c.limitUsd),
          });
          return (
            <View key={c.tasks.join(',') + (c.env ?? '')} style={styles.cap} testID="spend-cap">
              <View style={styles.capLine}>
                <Text style={styles.capName}>{name}</Text>
                <Text style={styles.capAmount} color={c.reached ? 'incorrect' : 'textMuted'}>
                  {amount}
                </Text>
              </View>
              <View aria-hidden>
                <Meter
                  value={c.limitUsd > 0 ? c.spentUsd / c.limitUsd : 1}
                  color={c.reached ? 'incorrect' : 'primary'}
                />
              </View>
            </View>
          );
        })
      ) : (
        <Text style={styles.capName} color="textMuted">
          {t('console.spend.none')}
        </Text>
      )}
      <Text style={styles.small} color="textMuted">
        {t('console.spend.note')}
      </Text>
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    card: {
      ...card(t),
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 280,
      padding: 28,
      gap: 18,
    },
    head: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      gap: t.space[2],
    },
    title: { fontFamily: f.semibold, fontSize: 18, lineHeight: 24 },
    small: { fontFamily: f.regular, fontSize: 13, lineHeight: 18 },
    cap: { gap: t.space[2] },
    capLine: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      gap: t.space[2],
    },
    capName: { fontFamily: f.semibold, fontSize: 15, lineHeight: 20 },
    capAmount: { fontFamily: f.regular, fontSize: 15, lineHeight: 20 },
  });
};
