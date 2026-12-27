// This month's spend against each cap (spec 002 T061; FR-011; research D11), for the maintainer.
import { InfoCard, Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { StyleSheet, View } from 'react-native';
import type { BudgetStatus } from '../gateway/types.ts';
import { useConsoleT } from '../i18n/index.ts';

const usd = (n: number) => n.toFixed(2);

export function BudgetPanel({ budget }: { budget: BudgetStatus }) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  return (
    <View
      role="region"
      aria-label={t('console.dashboard.budgetTitle', { month: budget.month })}
      testID="budget"
    >
      <InfoCard title={t('console.dashboard.budgetTitle', { month: budget.month })}>
        <View style={styles.caps}>
          {budget.caps.length ? (
            budget.caps.map((c) => (
              <Text
                key={c.tasks.join(',') + (c.env ?? '')}
                color={c.reached ? 'incorrect' : 'text'}
              >
                {t(c.reached ? 'console.dashboard.capReached' : 'console.dashboard.cap', {
                  tasks: c.tasks.join(', '),
                  spent: usd(c.spentUsd),
                  limit: usd(c.limitUsd),
                  left: usd(c.leftUsd),
                })}
              </Text>
            ))
          ) : (
            <Text color="textMuted">{t('console.dashboard.noCaps')}</Text>
          )}
        </View>
      </InfoCard>
    </View>
  );
}

const makeStyles = (t: Theme) => StyleSheet.create({ caps: { gap: t.space[1] } });
