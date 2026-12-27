// Learners' problem reports (spec 002 T081; US6; FR-027, FR-028, FR-028a). Grouped by exercise:
// how many, why, and the answers typed (nothing identifying a learner). Any reviewer can dismiss
// with a note. The maintainer can accept an answer (pre-filled with the typed answer, marks added
// as needed): its checks show here, and only when none failed or errored is Approve offered on the
// same screen, a normal decision that resolves the reports; otherwise it waits in the review queue
// and the reports stay open. The maintainer can also correct or withdraw an item, with a reason,
// which resolves the reports.
import { Button, InfoCard, Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider.tsx';
import type { Result } from '../../gateway/bridge.ts';
import type { AcceptedAnswer, ReportGroup } from '../../gateway/types.ts';
import { useConsoleT, type ConsoleKey } from '../../i18n/index.ts';
import { useAnnounce } from '../../ui/LiveRegion.tsx';
import { Empty, ErrorState, Loading, useIssueText } from '../../ui/states.tsx';
import { ReasonDialog } from '../text/dialogs.tsx';

const REASONS = ['wrongAccepted', 'correctRejected', 'audioWrong', 'other'];

export function Reports() {
  const t = useConsoleT();
  const auth = useAuth();
  const styles = useStyles(makeStyles);
  const [groups, setGroups] = useState<Result<ReportGroup[]>>();
  const load = useCallback(() => void auth.review.reports().then(setGroups), [auth.review]);
  useEffect(load, [load]);
  if (!groups) return <Loading />;
  if (!groups.outcome.ok || !groups.outcome.data)
    return <ErrorState errors={groups.outcome.errors} onRetry={load} />;
  return (
    <View style={styles.page}>
      <Text variant="title" role="heading">
        {t('console.reports.title')}
      </Text>
      {!groups.outcome.data.length ? (
        <Empty message={t('console.reports.empty')} />
      ) : (
        <View role="list" aria-label={t('console.reports.listLabel')} style={styles.page}>
          {groups.outcome.data.map((g) => (
            <View role="listitem" key={g.exerciseId}>
              <Group group={g} onChanged={load} />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

type Dialog = 'dismiss' | 'correct' | 'withdraw' | undefined;

function Group({ group: g, onChanged }: { group: ReportGroup; onChanged: () => void }) {
  const t = useConsoleT();
  const auth = useAuth();
  const announce = useAnnounce();
  const issueText = useIssueText();
  const styles = useStyles(makeStyles);
  const review = auth.review;
  const isMaintainer = auth.state.kind === 'signedIn' && auth.state.session.isMaintainer;
  const [accepting, setAccepting] = useState(false);
  const [answer, setAnswer] = useState(g.answers[0]?.typedAnswer ?? '');
  const [accepted, setAccepted] = useState<AcceptedAnswer>();
  const [dialog, setDialog] = useState<Dialog>();
  const [item, setItem] = useState(g.itemIds[0] ?? '');
  const [newText, setNewText] = useState('');
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const total = g.reportIds.length;
  const clean = (a: AcceptedAnswer) =>
    !!a.validation &&
    !a.validation.checks.some(
      (c) => !c.informational && (c.verdict === 'fail' || c.verdict === 'error'),
    );

  const submit = async () => {
    if (!review.acceptAnswer || !answer.trim()) return;
    setBusy(true);
    const r = await review.acceptAnswer(g.courseId, g.exerciseId, g.reportIds, answer);
    setBusy(false);
    if (!r.outcome.ok || !r.outcome.data) return setMessage(issueText(r.outcome.errors[0]));
    setAccepted(r.outcome.data);
  };
  const approve = async () => {
    if (!accepted) return;
    setBusy(true);
    const r = await review.decide({
      courseId: g.courseId,
      target: { item: accepted.itemId },
      version: accepted.version,
      pass: 'text',
      decision: 'approve',
    });
    setBusy(false);
    if (!r.outcome.ok) return setMessage(issueText(r.outcome.errors[0]));
    // Said once, in the live region, after the bridge recorded it.
    announce(t('console.reports.approved'));
    setAccepting(false);
    onChanged();
  };
  const dismiss = async (note: string) => {
    setBusy(true);
    const r = await review.dismissReports(g.exerciseId, g.reportIds, note);
    setBusy(false);
    setDialog(undefined);
    if (!r.outcome.ok) return setMessage(issueText(r.outcome.errors[0]));
    announce(t('console.reports.dismissed', { exerciseId: g.exerciseId }));
    onChanged();
  };
  const change = async (kind: 'correct' | 'withdraw', reason: string) => {
    setBusy(true);
    const r =
      kind === 'correct'
        ? await review.correctContent!(item, newText, reason, g.exerciseId, g.reportIds)
        : await review.withdrawContent!(item, reason, g.exerciseId, g.reportIds);
    setBusy(false);
    setDialog(undefined);
    if (!r.outcome.ok) return setMessage(issueText(r.outcome.errors[0]));
    setMessage(t(kind === 'correct' ? 'console.reports.corrected' : 'console.reports.withdrawn'));
    onChanged();
  };

  return (
    <View
      role="region"
      aria-label={t('console.reports.groupLabel', { exerciseId: g.exerciseId })}
      style={styles.group}
    >
      <Text variant="bodyStrong" role="heading" aria-level={2}>
        {t('console.reports.groupLabel', { exerciseId: g.exerciseId })}
      </Text>
      <Text>{t('console.reports.count', { count: total })}</Text>
      <Text variant="bodyS" color="textMuted">
        {t('console.reports.lesson', { courseId: g.courseId, lessonId: g.lessonId })}
      </Text>
      {g.exercise ? (
        <>
          <Text>{t('console.reports.prompt', { prompt: g.exercise.prompt.join(' / ') })}</Text>
          <Text>
            {t('console.reports.expected', { expected: g.exercise.expected.join(' / ') })}
          </Text>
        </>
      ) : null}
      {REASONS.filter((r) => g.reasons[r]).map((r) => (
        <Text key={r} variant="bodyS">
          {t('console.reports.reasonCount', {
            reason: t(`console.reports.reason.${r}` as ConsoleKey),
            count: g.reasons[r]!,
          })}
        </Text>
      ))}
      <Text variant="label">{t('console.reports.typed')}</Text>
      {g.answers.length ? (
        g.answers.map((a, i) => (
          <Text key={i} variant="targetBody">
            {a.typedAnswer}
          </Text>
        ))
      ) : (
        <Text color="textMuted">{t('console.reports.noTyped')}</Text>
      )}
      {g.pendingAnswer ? (
        <Text color="accentText">
          {t('console.reports.pending', {
            itemId: g.pendingAnswer.itemId,
            status: g.pendingAnswer.status,
          })}
        </Text>
      ) : null}
      <View style={styles.actions}>
        {isMaintainer && review.acceptAnswer ? (
          <Button
            label={t('console.reports.accept')}
            variant="secondary"
            onPress={() => setAccepting(true)}
          />
        ) : null}
        {isMaintainer && review.correctContent ? (
          <Button
            label={t('console.reports.correct')}
            variant="secondary"
            onPress={() => setDialog('correct')}
          />
        ) : null}
        {isMaintainer && review.withdrawContent ? (
          <Button
            label={t('console.reports.withdraw')}
            variant="secondary"
            onPress={() => setDialog('withdraw')}
          />
        ) : null}
        <Button
          label={t('console.reports.dismiss')}
          variant="secondary"
          onPress={() => setDialog('dismiss')}
        />
      </View>
      {accepting ? (
        <View style={styles.panel}>
          <Text variant="label">{t('console.reports.acceptField')}</Text>
          <textarea
            aria-label={t('console.reports.acceptField')}
            value={answer}
            rows={2}
            maxLength={200}
            onChange={(e) => setAnswer(e.target.value)}
            style={styles.textarea as never}
          />
          <View style={styles.actions}>
            <Button
              label={busy ? t('console.reports.submitting') : t('console.reports.acceptSubmit')}
              disabled={busy || !answer.trim() || !!accepted}
              onPress={() => void submit()}
            />
          </View>
          {accepted ? (
            <>
              <Text>
                {t('console.reports.checks', {
                  itemId: accepted.itemId,
                  score: accepted.validation?.score ?? 0,
                  verdict: accepted.validation?.verdict ?? '',
                })}
              </Text>
              {accepted.validation?.checks.map((c) => (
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
              {clean(accepted) ? (
                <Button
                  label={busy ? t('console.reports.approving') : t('console.reports.approve')}
                  disabled={busy}
                  onPress={() => void approve()}
                />
              ) : (
                <View role="status">
                  <InfoCard title={t('console.reports.queued')} />
                </View>
              )}
            </>
          ) : null}
        </View>
      ) : null}
      {message ? (
        <View role="status">
          <Text>{message}</Text>
        </View>
      ) : null}
      {dialog === 'dismiss' ? (
        <ReasonDialog
          title={t('console.reports.dismissTitle', { exerciseId: g.exerciseId })}
          body={t('console.reports.dismissBody')}
          confirmLabel={t('console.reports.dismissConfirm')}
          busy={busy}
          onConfirm={(note) => void dismiss(note)}
          onCancel={() => setDialog(undefined)}
        />
      ) : null}
      {dialog === 'correct' || dialog === 'withdraw' ? (
        <View style={styles.panel}>
          <Text variant="label">{t('console.reports.item')}</Text>
          <select
            aria-label={t('console.reports.item')}
            value={item}
            onChange={(e) => setItem(e.target.value)}
          >
            {g.itemIds.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
          {dialog === 'correct' ? (
            <>
              <Text variant="label">{t('console.reports.newText')}</Text>
              <textarea
                aria-label={t('console.reports.newText')}
                value={newText}
                rows={2}
                onChange={(e) => setNewText(e.target.value)}
                style={styles.textarea as never}
              />
            </>
          ) : null}
          <ReasonDialog
            title={t(
              dialog === 'correct'
                ? 'console.reports.correctTitle'
                : 'console.reports.withdrawTitle',
              { exerciseId: g.exerciseId },
            )}
            body=""
            confirmLabel={t('console.reports.save')}
            busy={busy || (dialog === 'correct' && !newText.trim())}
            onConfirm={(reason) => void change(dialog, reason)}
            onCancel={() => setDialog(undefined)}
          />
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: { gap: t.space[4] },
    group: {
      gap: t.space[2],
      padding: t.space[4],
      backgroundColor: t.color.surface,
      borderRadius: t.radius.m,
      borderWidth: 1,
      borderColor: t.color.border,
    },
    actions: { flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' },
    panel: {
      gap: t.space[2],
      padding: t.space[3],
      backgroundColor: t.color.surfaceSunken,
      borderRadius: t.radius.m,
    },
    textarea: {
      ...t.type.targetBody,
      padding: t.space[3],
      borderRadius: t.radius.m,
      borderWidth: 2,
      borderColor: t.color.borderStrong,
      backgroundColor: t.color.surface,
      color: t.color.text,
    },
  });
