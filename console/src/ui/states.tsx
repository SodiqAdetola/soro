// The states every data screen shows (spec 002 T036; contracts/console-ui.md "Required states";
// FR-038): loading, empty, an error in plain words with what to do next, and a partial result that
// lists which parts were recorded and which were not (FR-017).
import { Button, InfoCard, Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import type { Issue } from '../gateway/bridge.ts';
import { useConsoleT, type ConsoleKey } from '../i18n/index.ts';

export function Loading() {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.center} role="status" aria-live="polite" testID="state-loading">
      <ActivityIndicator accessibilityLabel={t('console.loading')} />
      <Text color="textMuted">{t('console.loading')}</Text>
    </View>
  );
}

export function Empty({ message }: { message?: string }) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.center} testID="state-empty">
      <Text color="textMuted">{message ?? t('console.states.empty')}</Text>
    </View>
  );
}

const ERROR_KEYS = new Set([
  'BRIDGE_UNREACHABLE',
  'NETWORK',
  'SIGN_IN',
  'NOT_A_REVIEWER',
  'MAINTAINER_ONLY',
  'LANGUAGE_NOT_ALLOWED',
  'CONFLICT',
  'VALIDATION',
  'CONFIRMATION_REQUIRED',
  'ESTIMATE_STALE',
  'OVER_CAP',
  'JOB_RUNNING',
  'SESSION_EXPIRING',
  'KEY_UNAVAILABLE',
  'NO_TTS_PROVIDER',
  'RUN_RECORD_MISSING',
  'RUN_NOT_SUBMITTED',
  'NOTHING_PRODUCED',
  'JOB_NOT_FOUND',
  'UNREVIEWED_DRAFT',
  'APPROVED_DRAFT',
  'POLICY_MISMATCH',
  'CONSOLE_OUTDATED',
  'BUNDLE_INVALID',
  'COURSE_NOT_FOUND',
  'UNIT_NOT_FOUND',
  'PLAN_NOT_FOUND',
  'DESIGN_NOT_APPROVED',
  'NAMES_NOT_APPROVED',
  'SENTENCE_TARGET_MET',
  'NO_APPROVED_ITEMS',
]);

/** Plain words for a refusal: the known codes have their own; any other gives the command's own
 * reason (2026-12-28: a general sentence used to stand in for it and hid the cause). */
export function useIssueText() {
  const t = useConsoleT();
  return (issue: Issue | undefined) => {
    if (!issue) return t('console.errors.default');
    const reason = issue.message || issue.code;
    return ERROR_KEYS.has(issue.code)
      ? t(`console.errors.${issue.code}` as ConsoleKey, { reason })
      : t('console.errors.reason', { reason });
  };
}

export function ErrorState({ errors, onRetry }: { errors: Issue[]; onRetry?: () => void }) {
  const t = useConsoleT();
  const text = useIssueText();
  const first = errors[0];
  return (
    <View role="alert" testID="state-error">
      <InfoCard title={t('console.states.errorTitle')} body={text(first)}>
        {first ? (
          <Text variant="bodyS" color="textMuted">
            {t('console.states.code', { code: first.code })}
          </Text>
        ) : null}
        {onRetry ? <Button label={t('console.states.retry')} onPress={onRetry} /> : null}
      </InfoCard>
    </View>
  );
}

export type PartResult = { label: string; recorded: boolean; code?: string };

/** A decision that went through for some parts and not others (FR-017). */
export function PartialResult({ parts }: { parts: PartResult[] }) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const text = useIssueText();
  // What to do, once per known reason (several parts usually share one).
  const reasons = [...new Set(parts.map((p) => p.code).filter((c): c is string => !!c))].filter(
    (c) => ERROR_KEYS.has(c),
  );
  return (
    <View role="alert" testID="state-partial" style={styles.partial}>
      <Text variant="bodyStrong">{t('console.states.partialTitle')}</Text>
      {parts.map((p) => (
        <View key={p.label} style={styles.part}>
          <Text>{p.label}</Text>
          <Text color={p.recorded ? 'correct' : 'incorrect'} variant="label">
            {p.recorded ? t('console.states.decided') : t('console.states.undecided')}
          </Text>
          {p.code ? (
            <Text variant="bodyS" color="textMuted">
              {t('console.states.code', { code: p.code })}
            </Text>
          ) : null}
        </View>
      ))}
      {reasons.map((c) => (
        <Text key={c} testID={`partial-reason-${c}`}>
          {text({ code: c })}
        </Text>
      ))}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    center: { padding: t.space[6], gap: t.space[3], alignItems: 'center' },
    partial: {
      gap: t.space[2],
      padding: t.space[4],
      backgroundColor: t.color.surface,
      borderRadius: t.radius.m,
    },
    part: { flexDirection: 'row', gap: t.space[3], alignItems: 'center' },
  });
