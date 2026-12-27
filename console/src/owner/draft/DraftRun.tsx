// Draft and voice a unit (spec 002 T070; US4; FR-012 to FR-014; research D6, D7). Owner-only.
// The cost is always shown first: an estimate (no provider call, no key), then a dialog with what
// will be produced, the estimate, the cap and what is left, and an explicit Start that names the
// amount. There is no "don't ask again": every run needs a new estimate and a new confirmation,
// and an estimate that does not fit has no Start. The run's progress, outcome and actual cost
// follow. A language with no voice is not offered voicing.
import { Button, Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Issue } from '../../gateway/bridge.ts';
import type { Estimate, EstimateRequest, Job } from '../../gateway/types.ts';
import { useConsoleT, type ConsoleKey } from '../../i18n/index.ts';
import { useIssueText } from '../../ui/states.tsx';
import { useOwner } from '../context.tsx';

type Choice = 'draft.item' | 'draft.sentence' | 'synthesize' | 'redo';
const usd = (n: number) => n.toFixed(2);

export function DraftRun({
  courseId,
  unitId,
  hasAudio,
  initial,
  pollMs = 1000,
}: {
  courseId: string;
  unitId: string;
  hasAudio: boolean;
  initial?: Choice;
  pollMs?: number;
}) {
  const t = useConsoleT();
  const owner = useOwner();
  const issueText = useIssueText();
  const styles = useStyles(makeStyles);
  const choices: Choice[] = hasAudio
    ? ['draft.item', 'draft.sentence', 'synthesize', 'redo']
    : ['draft.item', 'draft.sentence'];
  const [choice, setChoice] = useState<Choice | undefined>(
    initial && choices.includes(initial) ? initial : undefined,
  );
  const [estimate, setEstimate] = useState<Estimate>();
  const [job, setJob] = useState<Job>();
  const [error, setError] = useState<Issue[]>();
  const [busy, setBusy] = useState(false);

  const request = (c: Choice): EstimateRequest =>
    c === 'synthesize' || c === 'redo'
      ? {
          operation: 'synthesize',
          courseId,
          unitId,
          ...(c === 'redo' ? { redoRequested: true } : {}),
        }
      : { operation: c, courseId, unitId };

  const ask = async () => {
    if (!choice) return;
    setBusy(true);
    setError(undefined);
    setJob(undefined);
    const r = await owner.estimate(request(choice));
    setBusy(false);
    if (!r.outcome.ok || !r.outcome.data) return setError(r.outcome.errors);
    setEstimate(r.outcome.data);
  };

  const start = async (replaceUnreviewed: boolean) => {
    if (!estimate) return;
    const id = estimate.estimateId;
    // The estimate is used once, whatever happens next.
    setEstimate(undefined);
    setBusy(true);
    const r = await owner.startJob(id, true, replaceUnreviewed);
    setBusy(false);
    if (!r.outcome.ok || !r.outcome.data) return setError(r.outcome.errors);
    setJob(r.outcome.data);
  };

  // Polling the running job (the poll's token replaces the job's: research D6).
  useEffect(() => {
    if (!job || job.state !== 'running') return;
    const timer = setTimeout(() => {
      void owner.job(job.jobId).then((r) => r.outcome.data && setJob(r.outcome.data));
    }, pollMs);
    return () => clearTimeout(timer);
  }, [job, owner, pollMs]);

  return (
    <View style={styles.page}>
      <Text variant="title" role="heading">
        {t('console.draft.title', { unitId })}
      </Text>
      <View role="radiogroup" aria-label={t('console.draft.operation')} style={styles.choices}>
        {choices.map((c) => (
          <Pressable
            key={c}
            role="radio"
            aria-checked={choice === c}
            onPress={() => setChoice(c)}
            style={[styles.choice, choice === c && styles.chosen]}
          >
            <Text>{t(`console.draft.op.${c}` as ConsoleKey)}</Text>
          </Pressable>
        ))}
      </View>
      {!hasAudio ? <Text color="textMuted">{t('console.draft.noAudio')}</Text> : null}
      <View style={styles.row}>
        <Button
          label={busy ? t('console.draft.estimating') : t('console.draft.estimate')}
          disabled={!choice || busy || job?.state === 'running'}
          onPress={() => void ask()}
        />
      </View>
      {error ? (
        <View role="alert">
          <Text color="incorrect">{issueText(error[0])}</Text>
        </View>
      ) : null}
      {job ? <JobStatus job={job} courseId={courseId} unitId={unitId} /> : null}
      {estimate ? (
        <ConfirmRun
          estimate={estimate}
          onStart={(replace) => void start(replace)}
          onCancel={() => setEstimate(undefined)}
        />
      ) : null}
    </View>
  );
}

function ConfirmRun({
  estimate: e,
  onStart,
  onCancel,
}: {
  estimate: Estimate;
  onStart: (replaceUnreviewed: boolean) => void;
  onCancel: () => void;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const kinds = e.produces.kinds.join(', ');
  const bounded = e.estimateUsd !== null;
  const earlier = e.unreviewedDraft;
  const [replace, setReplace] = useState(false);
  return (
    <View style={styles.scrim}>
      <View
        role="dialog"
        aria-modal
        aria-label={t('console.draft.confirmTitle')}
        style={styles.dialog}
      >
        <Text variant="title" role="heading">
          {t('console.draft.confirmTitle')}
        </Text>
        <Text>
          {e.produces.count !== undefined
            ? t('console.draft.producesCount', { count: e.produces.count, kinds })
            : t('console.draft.produces', { kinds })}
        </Text>
        <Text>{t('console.draft.calls', { calls: e.calls })}</Text>
        {e.cachedFree !== undefined ? (
          <Text>{t('console.draft.cached', { cached: e.cachedFree })}</Text>
        ) : null}
        <Text variant="bodyStrong">
          {bounded
            ? t('console.draft.cost', { usd: usd(e.estimateUsd!) })
            : t('console.draft.costUnknown')}
        </Text>
        <Text>
          {e.cap
            ? t('console.draft.cap', {
                tasks: e.cap.tasks.join(', '),
                limit: usd(e.cap.limitUsd),
                spent: usd(e.cap.spentUsd),
                left: usd(e.cap.leftUsd),
              })
            : t('console.draft.noCap')}
        </Text>
        {!e.fits ? (
          <View role="alert">
            <Text color="incorrect">{t('console.draft.doesNotFit')}</Text>
          </View>
        ) : null}
        {earlier ? (
          <View role="alert" style={styles.earlier} testID="unreviewed-draft">
            <Text color="incorrect">
              {t('console.draft.unreviewed', {
                time: earlier.createdAt.slice(0, 16).replace('T', ' '),
                undecided: earlier.undecided,
              })}
            </Text>
            <Pressable
              role="checkbox"
              aria-checked={replace}
              onPress={() => setReplace(!replace)}
              style={styles.choice}
            >
              <Text>{t('console.draft.replaceUnreviewed')}</Text>
            </Pressable>
          </View>
        ) : null}
        <Text variant="bodyS" color="textMuted">
          {t('console.draft.expires', { time: e.expiresAt.slice(11, 16) })}
        </Text>
        <View style={styles.actions}>
          <Button label={t('console.draft.cancel')} variant="ghost" onPress={onCancel} />
          {e.fits && bounded ? (
            <Button
              label={t('console.draft.start', { usd: usd(e.estimateUsd!) })}
              disabled={!!earlier && !replace}
              onPress={() => onStart(!!earlier && replace)}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}

function JobStatus({ job, courseId, unitId }: { job: Job; courseId: string; unitId: string }) {
  const t = useConsoleT();
  const issueText = useIssueText();
  return (
    <View role="status" aria-live="polite" testID="job-status">
      {job.state === 'running' ? (
        <Text>
          {t('console.draft.running', {
            done: job.progress?.done ?? 0,
            total: job.progress?.total ?? 3,
          })}
        </Text>
      ) : job.state === 'succeeded' ? (
        <>
          <Text>
            {t('console.draft.succeeded', {
              produced: job.result?.produced ?? 0,
              assigned: job.result?.assigned ?? 0,
              usd: usd(job.actualUsd ?? 0),
            })}
          </Text>
          <Link href={`/c/${encodeURIComponent(courseId)}/u/${encodeURIComponent(unitId)}/text`}>
            <Text color="link">{t('console.draft.openReview')}</Text>
          </Link>
        </>
      ) : (
        <Text color="incorrect">
          {t('console.draft.failed', {
            reason: issueText(job.outcome?.errors[0]),
            usd: usd(job.actualUsd ?? 0),
          })}
        </Text>
      )}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    earlier: { gap: t.space[2] },
    page: { gap: t.space[4] },
    choices: { gap: t.space[2] },
    choice: {
      padding: t.space[3],
      minHeight: 24,
      borderWidth: 2,
      borderColor: t.color.borderStrong,
      borderRadius: t.radius.m,
      backgroundColor: t.color.surface,
    },
    chosen: { borderColor: t.color.primary, backgroundColor: t.color.primarySubtle },
    row: { flexDirection: 'row', gap: t.space[3] },
    scrim: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      start: 0,
      end: 0,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.color.bg,
    },
    dialog: {
      backgroundColor: t.color.surface,
      borderRadius: t.radius.l,
      padding: t.space[5],
      gap: t.space[3],
      maxWidth: 560,
      width: '100%',
      borderWidth: 1,
      borderColor: t.color.border,
    },
    actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: t.space[2] },
  });
