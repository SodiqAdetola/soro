// The system check on the dashboard (added 2026-12-29), for the maintainer: what `soro doctor` finds
// wrong or waiting, each with the command that fixes it, and whether the last changes are saved in
// the content repository. A fault of the system shows here and never as a review decision.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import type { Result } from '../gateway/bridge.ts';
import type { SavedState, SystemReport } from '../gateway/types.ts';
import { useConsoleT } from '../i18n/index.ts';
import { Action, card, fonts } from '../ui/controls.tsx';
import { Glyph } from '../ui/icons.tsx';
import { useIssueText } from '../ui/states.tsx';

export function SystemPanel() {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const issueText = useIssueText();
  const { review } = useAuth();
  const [report, setReport] = useState<Result<SystemReport>>();
  const [saved, setSaved] = useState<Result<SavedState>>();
  const [busy, setBusy] = useState(false);
  const check = useCallback(async () => {
    setBusy(true);
    await Promise.all([review.system?.().then(setReport), review.saved?.().then(setSaved)]);
    setBusy(false);
  }, [review]);
  useEffect(() => void check(), [check]);
  if (!review.system) return null;
  const data = report?.outcome.data;
  const save = saved?.outcome.data;
  // Notes need nothing from anyone: `soro doctor` lists them.
  const problems =
    data?.problems.flatMap((p) => (p.level === 'note' ? [] : [{ ...p, level: p.level }])) ?? [];
  return (
    <View role="region" aria-labelledby="system-title" style={styles.card} testID="system">
      <View style={styles.head}>
        <Text role="heading" aria-level={2} nativeID="system-title" style={styles.title}>
          {t('console.system.title')}
        </Text>
        <Action
          size="m"
          variant="link"
          label={t('console.system.again')}
          busy={busy}
          busyLabel={t('console.system.checking')}
          onPress={() => void check()}
        />
      </View>
      {!report ? (
        <Text color="textMuted">{t('console.system.checking')}</Text>
      ) : !data ? (
        <Text color="incorrect">{issueText(report.outcome.errors[0])}</Text>
      ) : (
        <Text style={styles.summary} testID="system-summary">
          {t('console.system.summary', {
            faults: data.counts.fault,
            attention: data.counts.attention,
          })}
        </Text>
      )}
      {save && save.state !== 'idle' ? (
        <Text
          style={styles.small}
          color={save.state === 'failed' ? 'incorrect' : 'textMuted'}
          testID="saved"
        >
          {t(`console.system.saved.${save.state}`, {
            reason: save.error?.message ?? save.error?.code ?? '',
          })}
        </Text>
      ) : null}
      {problems.length ? (
        <View role="list" style={styles.list}>
          {problems.map((p) => (
            <View key={`${p.code}-${p.message}`} role="listitem" style={styles.problem}>
              <Glyph
                name={p.level === 'fault' ? 'cross' : 'dash'}
                size={16}
                color={p.level === 'fault' ? 'incorrect' : 'accentText'}
              />
              <View style={styles.problemText}>
                <Text style={styles.message}>
                  {t(`console.system.level.${p.level}`)} {p.message}
                </Text>
                {p.fix ? (
                  <Text style={styles.code} {...({ dir: 'ltr' } as object)}>
                    {p.fix.startsWith('soro ') ? `pnpm ${p.fix}` : p.fix}
                  </Text>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    card: { ...card(t), padding: 28, gap: 12 },
    head: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: t.space[2],
    },
    title: { fontFamily: f.semibold, fontSize: 18, lineHeight: 24 },
    summary: { fontFamily: f.regular, fontSize: 16, lineHeight: 24 },
    small: { fontFamily: f.regular, fontSize: 14, lineHeight: 20 },
    list: { gap: t.space[3] },
    problem: { flexDirection: 'row', gap: t.space[3], alignItems: 'flex-start' },
    problemText: { flexShrink: 1, gap: 4 },
    message: { fontFamily: f.regular, fontSize: 15, lineHeight: 22 },
    code: { fontFamily: 'monospace', fontSize: 13, lineHeight: 18, color: t.color.textMuted },
  });
};
