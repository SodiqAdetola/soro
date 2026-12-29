// Draft and voice a unit (spec 002 T070; US4; FR-012 to FR-014; research D6, D7), as the unit's
// ordered steps (redesigned 2026-12-27, after an approved unit was drafted again by mistake):
// 1 Draft words and phrases, 2 Draft sentences, 3 Voice approved text, 4 Redo requested takes.
// Accepted answers are drafted with each word and sentence, so they are no step of their own.
// Each step says where it stands in plain words (src/dashboard/steps.ts). The next step is
// pre-selected and highlighted, with its estimate and Start directly under it; a link's `?step=`
// pre-selects that step when it can start. A finished step opens only behind "Draft again", with a
// warning and an explicit confirmation, and the bridge refuses the run without it
// (APPROVED_DRAFT). Steps that wait for an earlier one, or have nothing to do, cannot be chosen.
//
// The cost is always shown first: an estimate (no provider call, no key) with what will be
// produced, the estimate, the cap and what is left, and a Start that names the amount. There is
// no "don't ask again": every run needs a new estimate and its own Start, and an estimate that
// does not fit has no Start. Before estimating sentences or voicing, approved records are brought
// into the course (`soro content pull`), since those steps read them from there. When a run
// succeeds, the step's completion state offers the next step.
//
// A run's end is never lost (2026-12-28): the page asks for the unit's runs when it opens, so one
// still going, or one that failed while the page was closed, is shown; a poll that fails is tried
// again; and a saved run that never reached review can be put there, free.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider.tsx';
import type { Issue } from '../../gateway/bridge.ts';
import type { Estimate, Job, SavedRun, UnitStatus } from '../../gateway/types.ts';
import { preselect, unitSteps, type StepId, type UnitStep } from '../../dashboard/steps.ts';
import { useConsoleT, type ConsoleKey } from '../../i18n/index.ts';
import { Action, card, fonts } from '../../ui/controls.tsx';
import { Modal } from '../../ui/Modal.tsx';
import { ErrorState, Loading, useIssueText } from '../../ui/states.tsx';
import { StepDone } from '../../ui/StepDone.tsx';
import { useOwner } from '../context.tsx';

const usd = (n: number) => n.toFixed(2);
const enc = encodeURIComponent;

/** Steps that draft text: they can be drafted again behind a confirmation. */
type TextStepId = Extract<StepId, 'items' | 'sentences'>;
const isTextStep = (id: StepId): id is TextStepId => id === 'items' || id === 'sentences';
/** The step a run belongs to; none for accepted answers. */
const stepOf = (j: Job): StepId | undefined =>
  j.operation === 'synthesize'
    ? j.redoRequested
      ? 'redo'
      : 'voice'
    : j.operation === 'draft.item'
      ? 'items'
      : j.operation === 'draft.sentence'
        ? 'sentences'
        : undefined;
/** What drafting a step again replaces: approved work, or a draft waiting for review. */
type Replaces = 'approved' | 'review';
/** Steps whose run reads approved records from the course files. */
const PULL_FIRST: ReadonlySet<StepId> = new Set(['sentences', 'voice', 'redo']);

export function DraftRun({
  courseId,
  unitId,
  hasAudio,
  initialStep,
  askAgain,
  pollMs = 1000,
}: {
  courseId: string;
  unitId: string;
  hasAudio: boolean;
  /** The step a link asked for (`?step=`); pre-selected when it can start. */
  initialStep?: string;
  /** The finished step a link asked to draft again (`?again=`): its warning opens first. */
  askAgain?: string;
  pollMs?: number;
}) {
  const t = useConsoleT();
  const owner = useOwner();
  const { review } = useAuth();
  const issueText = useIssueText();
  const styles = useStyles(makeStyles);

  const [unit, setUnit] = useState<{ status: UnitStatus; n: number }>();
  const [loadErrors, setLoadErrors] = useState<Issue[]>();
  const [selected, setSelected] = useState<StepId>();
  /** Steps the maintainer confirmed drafting again, with what the dialog said it replaces. */
  const [again, setAgain] = useState<ReadonlyMap<StepId, Replaces>>(new Map());
  /** The step whose "Draft … again" dialog is open. */
  const [asking, setAsking] = useState<StepId>();
  const [estimate, setEstimate] = useState<Estimate>();
  const [pulled, setPulled] = useState<number>();
  const [job, setJob] = useState<Job>();
  const [jobStep, setJobStep] = useState<StepId>();
  const [error, setError] = useState<Issue[]>();
  const [busy, setBusy] = useState<'estimate' | 'start'>();
  const chosen = useRef(false);
  /** Polls that failed: each is tried again. */
  const [missed, setMissed] = useState(0);

  const load = useCallback(async () => {
    const r = await review.status(courseId);
    if (!r.outcome.ok || !r.outcome.data) return setLoadErrors(r.outcome.errors);
    const at = r.outcome.data.units.findIndex((u) => u.unitId === unitId);
    if (at < 0) return setLoadErrors([{ code: 'UNIT_NOT_FOUND', message: unitId }]);
    setLoadErrors(undefined);
    setUnit({ status: r.outcome.data.units[at]!, n: at + 1 });
  }, [review, courseId, unitId]);
  useEffect(() => {
    void load();
  }, [load]);

  // The unit's last run, when the page is opened during it or after it failed.
  useEffect(() => {
    void owner.jobs(courseId, unitId).then((r) => {
      const last = r.outcome.data?.jobs?.[0];
      const step = last && stepOf(last);
      if (!step || last.state === 'succeeded') return;
      setJob((now) => now ?? last);
      setJobStep((now) => now ?? step);
    });
  }, [owner, courseId, unitId]);

  const steps = unit ? unitSteps(unit.status, hasAudio) : [];
  const startable = (s: UnitStep) =>
    s.state === 'todo' || s.state === 'changes' || !!s.add || again.has(s.id);

  // Pre-select once the status is read: the step the link asked for, else the next one.
  useEffect(() => {
    if (!unit || chosen.current) return;
    chosen.current = true;
    const all = unitSteps(unit.status, hasAudio);
    setSelected(preselect(all, initialStep));
    const finished = all.find((s) => s.id === askAgain && s.state === 'done');
    if (finished && isTextStep(finished.id)) setAsking(finished.id);
  }, [unit, hasAudio, initialStep, askAgain]);

  const ask = useCallback(
    async (s: StepId, replace: boolean) => {
      setBusy('estimate');
      setError(undefined);
      setEstimate(undefined);
      setPulled(undefined);
      if (PULL_FIRST.has(s)) {
        const p = await owner.pullContent(courseId);
        if (!p.outcome.ok || !p.outcome.data) {
          setBusy(undefined);
          return setError(p.outcome.errors);
        }
        const r = p.outcome.data.records;
        const brought = (r?.learningItems ?? 0) + (r?.sentences ?? 0);
        if (brought) setPulled(brought);
      }
      const r = await owner.estimate(
        s === 'voice' || s === 'redo'
          ? {
              operation: 'synthesize',
              courseId,
              unitId,
              ...(s === 'redo' ? { redoRequested: true } : {}),
            }
          : {
              operation: s === 'items' ? 'draft.item' : 'draft.sentence',
              courseId,
              unitId,
              // Sentences are added to unless replacing them was confirmed.
              ...(s === 'sentences' && replace ? { replace: true } : {}),
            },
      );
      setBusy(undefined);
      if (!r.outcome.ok || !r.outcome.data) return setError(r.outcome.errors);
      setEstimate(r.outcome.data);
    },
    [owner, courseId, unitId],
  );

  // The selected step's estimate, as soon as it is chosen (free: no provider call).
  const selectedStep = steps.find((s) => s.id === selected);
  const askingStep = steps.find((s) => s.id === asking);
  const canStart = !!selectedStep && startable(selectedStep);
  const replacing = !!selected && again.has(selected);
  useEffect(() => {
    if (selected && canStart && !job) void ask(selected, replacing);
  }, [selected, canStart, replacing]);

  const start = async (replaceUnreviewed: boolean, replaceApproved: boolean) => {
    if (!estimate || !selected) return;
    const id = estimate.estimateId;
    // The estimate is used once, whatever happens next.
    setEstimate(undefined);
    setBusy('start');
    const r = await owner.startJob(id, true, replaceUnreviewed, replaceApproved);
    setBusy(undefined);
    if (!r.outcome.ok || !r.outcome.data) return setError(r.outcome.errors);
    setJobStep(selected);
    setJob(r.outcome.data);
  };

  // Polling the running job (the poll's token replaces the job's: research D6).
  useEffect(() => {
    if (!job || job.state !== 'running') return;
    const timer = setTimeout(() => {
      void owner.job(job.jobId).then((r) => {
        if (r.outcome.data) return setJob(r.outcome.data);
        // The console was restarted, so the run is unknown: say so. Anything else may pass.
        if (r.outcome.errors[0]?.code === 'JOB_NOT_FOUND')
          return setJob({ ...job, state: 'failed', outcome: r.outcome as Job['outcome'] });
        setMissed((n) => n + 1);
      });
    }, pollMs);
    return () => clearTimeout(timer);
  }, [job, owner, pollMs, missed]);
  // A finished run changes where the unit stands: read it again. A step drafted again is
  // finished once more, so it goes back behind "Draft again".
  const jobDone = job?.state === 'succeeded' ? job.jobId : undefined;
  useEffect(() => {
    if (!jobDone) return;
    setAgain(new Map());
    void load();
  }, [jobDone, load]);

  if (loadErrors) return <ErrorState errors={loadErrors} onRetry={() => void load()} />;
  if (!unit) return <Loading />;
  const { status: u, n } = unit;
  const unitBase = `/c/${enc(courseId)}/u/${enc(unitId)}`;

  const choose = (s: UnitStep) => {
    if (job?.state === 'running' || busy) return;
    if (!startable(s)) return;
    setJob(undefined);
    setError(undefined);
    if (selected === s.id) return void ask(s.id, again.has(s.id));
    setSelected(s.id);
  };

  return (
    <View style={styles.page}>
      <Text variant="title" role="heading" aria-level={1}>
        {t('console.draft.title', { n, name: u.title })}
      </Text>
      {!hasAudio ? <Text color="textMuted">{t('console.draft.noAudio')}</Text> : null}
      {job?.state === 'succeeded' && jobStep ? (
        <StepDone
          courseId={courseId}
          unitId={unitId}
          hasAudio={hasAudio}
          finished={{ screen: 'draft', step: jobStep }}
        />
      ) : null}
      <SavedRuns
        key={job && job.state !== 'running' ? job.jobId : 'open'}
        courseId={courseId}
        unitId={unitId}
        unitBase={unitBase}
        running={job?.state === 'running'}
        onQueued={() => void load()}
      />
      {!steps.some((s) => s.next || s.state === 'changes' || s.add) && !job ? (
        <Text color="textMuted" testID="draft-nothing">
          {t('console.draft.nextElsewhere')}
        </Text>
      ) : null}
      <View role="radiogroup" aria-label={t('console.draft.steps')} style={styles.steps}>
        {steps.map((s, i) => {
          const isSelected = selected === s.id && startable(s);
          const off = !startable(s);
          return (
            <View
              key={s.id}
              style={[styles.step, s.next && styles.stepNext, isSelected && styles.stepSelected]}
              testID={`step-${s.id}`}
            >
              <Pressable
                role="radio"
                aria-checked={isSelected}
                disabled={off}
                aria-disabled={off || undefined}
                aria-label={`${i + 1}. ${t(`console.draft.step.${s.id}`)}: ${stateText(t, s)}`}
                onPress={() => choose(s)}
                style={styles.stepHead}
              >
                <View
                  style={[
                    styles.num,
                    s.state === 'done' ? styles.numDone : s.next ? styles.numNext : styles.numIdle,
                  ]}
                >
                  <Text
                    style={styles.numText}
                    color={s.state === 'done' || s.next ? 'onPrimary' : 'textMuted'}
                  >
                    {s.state === 'done' ? '✓' : String(i + 1)}
                  </Text>
                </View>
                <View style={styles.stepText}>
                  <Text
                    style={styles.stepName}
                    color={off && s.state !== 'done' ? 'textMuted' : 'text'}
                  >
                    {t(`console.draft.step.${s.id}`)}
                  </Text>
                  <Text
                    style={styles.stepState}
                    color={s.next ? 'accentText' : s.state === 'done' ? 'correct' : 'textMuted'}
                  >
                    {stateText(t, s)}
                  </Text>
                </View>
              </Pressable>
              <StepLinks
                step={s}
                unitBase={unitBase}
                canAgain={
                  isTextStep(s.id) &&
                  !again.has(s.id) &&
                  (s.state === 'done' || s.state === 'review' || !!s.add)
                }
                onAgain={() => setAsking(s.id)}
              />
              {isSelected && !(job?.state === 'running' && jobStep === s.id) ? (
                <View style={styles.run}>
                  {busy === 'estimate' ? (
                    <Text color="textMuted">
                      {PULL_FIRST.has(s.id) && !estimate
                        ? t('console.draft.pulling')
                        : t('console.draft.estimating')}
                    </Text>
                  ) : null}
                  {pulled ? (
                    <Text color="textMuted">{t('console.draft.pulled', { count: pulled })}</Text>
                  ) : null}
                  {error ? (
                    <View role="alert">
                      <Text color="incorrect">{issueText(error[0])}</Text>
                    </View>
                  ) : null}
                  {!estimate && !busy ? (
                    <View style={styles.row}>
                      <Action
                        size="m"
                        label={t('console.draft.estimateAgain')}
                        onPress={() => void ask(s.id, again.has(s.id))}
                      />
                    </View>
                  ) : null}
                  {estimate ? (
                    <EstimatePanel
                      estimate={estimate}
                      confirmed={again.get(s.id)}
                      busy={busy === 'start'}
                      onStart={(ru, ra) => void start(ru, ra)}
                    />
                  ) : null}
                </View>
              ) : null}
              {job && jobStep === s.id ? <JobStatus job={job} /> : null}
            </View>
          );
        })}
      </View>
      {askingStep && isTextStep(askingStep.id) ? (
        <AgainDialog
          step={askingStep.id}
          replaces={askingStep.state === 'review' ? 'review' : 'approved'}
          count={askingStep.count}
          onCancel={() => setAsking(undefined)}
          onConfirm={(replaces) => {
            setAgain((m) => new Map(m).set(askingStep.id, replaces));
            setAsking(undefined);
            setJob(undefined);
            setSelected(askingStep.id);
          }}
        />
      ) : null}
      <View style={styles.row}>
        <Action variant="link" label={t('console.flow.dashboard')} href="/" />
      </View>
    </View>
  );
}

function stateText(t: ReturnType<typeof useConsoleT>, s: UnitStep): string {
  if (s.add && s.state !== 'changes')
    return t(s.state === 'review' ? 'console.draft.state.addReview' : 'console.draft.state.add', {
      ...s.add,
      count: s.count,
    });
  switch (s.state) {
    case 'done':
      return t(s.id === 'voice' ? 'console.draft.state.doneVoice' : 'console.draft.state.done', {
        count: s.count,
      });
    case 'todo':
      return s.next
        ? s.count
          ? t('console.draft.state.nextCount', { count: s.count })
          : t('console.draft.state.next')
        : t('console.draft.state.ready', { count: s.count });
    case 'review':
      return t(
        s.id === 'voice' ? 'console.draft.state.reviewClips' : 'console.draft.state.review',
        {
          count: s.count,
        },
      );
    case 'changes':
      return t('console.draft.state.changes', { count: s.count });
    case 'waiting':
      return s.waitingFor === 'design'
        ? t('console.draft.state.waitingDesign')
        : s.waitingFor === 'sentences'
          ? t('console.draft.state.waitingSentences')
          : t('console.draft.state.waitingItems');
    case 'nothing':
      return t('console.draft.state.nothing');
  }
}

/** A step's links: to its review screen while it waits there, to design approvals while it
 * waits for them, and "Draft again" behind a warning for a finished or reviewed text step. */
function StepLinks({
  step: s,
  unitBase,
  canAgain,
  onAgain,
}: {
  step: UnitStep;
  unitBase: string;
  canAgain: boolean;
  onAgain: () => void;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const review =
    s.state === 'review'
      ? s.id === 'voice'
        ? `${unitBase}/audio`
        : `${unitBase}/text`
      : undefined;
  if (!review && !canAgain && s.waitingFor !== 'design') return null;
  return (
    <View style={styles.links}>
      {review ? (
        <Action
          size="m"
          label={t('console.draft.reviewThem')}
          accessibilityLabel={`${t('console.draft.reviewThem')}: ${t(`console.draft.step.${s.id}` as ConsoleKey)}`}
          href={review}
        />
      ) : null}
      {s.waitingFor === 'design' ? (
        <Action size="m" label={t('console.draft.openDesign')} href="/owner/design" />
      ) : null}
      {canAgain ? (
        <Action
          size="m"
          variant="link"
          label={t(`console.draft.againStep.${s.id}` as ConsoleKey)}
          onPress={onAgain}
        />
      ) : null}
    </View>
  );
}

/** Before a finished or waiting text step is drafted again: a dialog over the page (2026-12-28,
 * after approved words were redrafted by mistake twice). It names the step and what is lost, the
 * way out is the main button, and approved work needs its own tick before it can go on. */
function AgainDialog({
  step,
  replaces,
  count,
  onCancel,
  onConfirm,
}: {
  step: TextStepId;
  replaces: Replaces;
  count: number;
  onCancel: () => void;
  onConfirm: (replaces: Replaces) => void;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const [understood, setUnderstood] = useState(false);
  const approved = replaces === 'approved';
  return (
    <Modal
      title={t(
        approved
          ? `console.draft.againTitleApproved.${step}`
          : `console.draft.againTitleReview.${step}`,
        { count },
      )}
      onClose={onCancel}
      testID={`again-${step}`}
    >
      <View style={styles.warning}>
        {approved ? (
          <Text variant="bodyStrong" color="incorrect">
            {t('console.draft.againApprovedLead')}
          </Text>
        ) : null}
        <Text>
          {approved
            ? t('console.draft.againApprovedEffect')
            : t('console.draft.againReviewEffect', { count })}
        </Text>
      </View>
      {approved ? (
        <Check
          checked={understood}
          onPress={() => setUnderstood(!understood)}
          label={t('console.draft.againUnderstand')}
        />
      ) : null}
      <View style={styles.row}>
        <Action
          size="m"
          variant="primary"
          label={t('console.draft.againCancel')}
          onPress={onCancel}
        />
        <Action
          size="m"
          variant="danger"
          label={t('console.draft.againConfirm')}
          disabled={approved && !understood}
          onPress={() => onConfirm(replaces)}
        />
      </View>
    </Modal>
  );
}

/** The estimate, directly under its step, and the Start that names the amount. */
function EstimatePanel({
  estimate: e,
  confirmed,
  busy,
  onStart,
}: {
  estimate: Estimate;
  /** What the maintainer already confirmed replacing, in the "Draft … again" dialog. */
  confirmed: Replaces | undefined;
  busy: boolean;
  onStart: (replaceUnreviewed: boolean, replaceApproved: boolean) => void;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const kinds = e.produces.kinds.join(', ');
  const bounded = e.estimateUsd !== null;
  // The dialog covers only what it named: approved work it did not mention is asked about here.
  const earlier = confirmed ? undefined : e.unreviewedDraft;
  const approved = confirmed === 'approved' ? undefined : e.approvedDraft;
  const [replace, setReplace] = useState(false);
  const [replaceApproved, setReplaceApproved] = useState(false);
  const blocked = (!!earlier && !replace) || (!!approved && !replaceApproved);
  return (
    <View
      style={styles.estimate}
      testID="estimate"
      role="group"
      aria-label={t('console.draft.confirmTitle')}
    >
      <Text>
        {e.produces.count !== undefined
          ? t('console.draft.producesCount', { count: e.produces.count, kinds })
          : t('console.draft.produces', { kinds })}
      </Text>
      {e.adds && e.adds.have + e.adds.sentBack > 0 ? (
        <Text testID="adds">
          {t(e.adds.sentBack ? 'console.draft.addsSentBack' : 'console.draft.adds', e.adds)}
        </Text>
      ) : null}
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
        <View role="alert" style={styles.gap} testID="unreviewed-draft">
          <Text color="incorrect">
            {t('console.draft.unreviewed', {
              time: earlier.createdAt.slice(0, 16).replace('T', ' '),
              undecided: earlier.undecided,
            })}
          </Text>
          <Check
            checked={replace}
            onPress={() => setReplace(!replace)}
            label={t('console.draft.replaceUnreviewed')}
          />
        </View>
      ) : null}
      {e.approvedDraft ? (
        <View role="alert" style={styles.warning} testID="replaces-approved">
          <Text variant="bodyStrong" color="incorrect">
            {t('console.draft.replacesApproved')}
          </Text>
        </View>
      ) : null}
      {approved ? (
        <View role="alert" style={styles.gap} testID="approved-draft">
          <Text color="incorrect">
            {t('console.draft.approvedEarlier', {
              time: approved.createdAt.slice(0, 16).replace('T', ' '),
              approved: approved.approved,
            })}
          </Text>
          <Check
            checked={replaceApproved}
            onPress={() => setReplaceApproved(!replaceApproved)}
            label={t('console.draft.replaceApproved')}
          />
        </View>
      ) : null}
      <Text variant="bodyS" color="textMuted">
        {t('console.draft.expires', { time: e.expiresAt.slice(11, 16) })}
      </Text>
      {e.fits && bounded ? (
        <View style={styles.row}>
          <Action
            variant={e.approvedDraft ? 'danger' : 'primary'}
            label={t(e.approvedDraft ? 'console.draft.startReplacing' : 'console.draft.start', {
              usd: usd(e.estimateUsd!),
            })}
            disabled={blocked || busy}
            busy={busy}
            onPress={() =>
              onStart(
                !!e.unreviewedDraft && (!earlier || replace),
                !!e.approvedDraft && (!approved || replaceApproved),
              )
            }
            testID="start-run"
          />
        </View>
      ) : null}
    </View>
  );
}

function Check({
  checked,
  onPress,
  label,
}: {
  checked: boolean;
  onPress: () => void;
  label: string;
}) {
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      role="checkbox"
      aria-checked={checked}
      onPress={onPress}
      style={[styles.check, checked && styles.checked]}
    >
      <View style={[styles.box, checked && styles.boxOn]} aria-hidden>
        <Text style={styles.tick} color="onPrimary">
          {checked ? '✓' : ''}
        </Text>
      </View>
      <Text style={styles.checkLabel}>{label}</Text>
    </Pressable>
  );
}

/** Saved runs that never reached review, with one free action to put them there. */
function SavedRuns({
  courseId,
  unitId,
  unitBase,
  running,
  onQueued,
}: {
  courseId: string;
  unitId: string;
  unitBase: string;
  running: boolean;
  onQueued: () => void;
}) {
  const t = useConsoleT();
  const owner = useOwner();
  const issueText = useIssueText();
  const styles = useStyles(makeStyles);
  const [runs, setRuns] = useState<SavedRun[]>([]);
  const [queued, setQueued] = useState<number>();
  const [error, setError] = useState<Issue>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void owner.savedRuns(courseId, unitId).then((r) => {
      if (r.outcome.data?.runs) setRuns(r.outcome.data.runs);
    });
  }, [owner, courseId, unitId]);
  if (running || !runs.length) return null;
  const clips = runs.some((r) => r.task === 'tts.synthesize');
  const text = runs.some((r) => r.task !== 'tts.synthesize');
  const queue = async () => {
    setBusy(true);
    setError(undefined);
    const r = await owner.queueSavedRuns(courseId, unitId);
    setBusy(false);
    if (!r.outcome.ok || !r.outcome.data) return setError(r.outcome.errors[0]);
    setQueued(r.outcome.data.assigned);
    onQueued();
  };
  return (
    <View style={[styles.step, styles.stepNext]} role="status" testID="saved-runs">
      {queued === undefined ? (
        <>
          <Text>{t('console.draft.saved', { count: runs.reduce((n, r) => n + r.items, 0) })}</Text>
          {error ? (
            <View role="alert">
              <Text color="incorrect">{issueText(error)}</Text>
            </View>
          ) : null}
          <View style={styles.row}>
            <Action
              variant="primary"
              label={t('console.draft.savedQueue')}
              busy={busy}
              onPress={() => void queue()}
              testID="queue-saved"
            />
          </View>
        </>
      ) : (
        <>
          <Text>{t('console.draft.savedDone', { count: queued })}</Text>
          <View style={styles.links}>
            {text ? (
              <Action
                variant="link"
                label={t('console.dashboard.textItem')}
                href={`${unitBase}/text`}
              />
            ) : null}
            {clips ? (
              <Action
                variant="link"
                label={t('console.dashboard.audioItem')}
                href={`${unitBase}/audio`}
              />
            ) : null}
          </View>
        </>
      )}
    </View>
  );
}

function JobStatus({ job }: { job: Job }) {
  const t = useConsoleT();
  const issueText = useIssueText();
  // What the run left out, in the command's own words (a failure's reason already names them).
  const leftOut =
    job.state === 'succeeded'
      ? [...new Set((job.outcome?.warnings ?? []).flatMap((w) => (w.message ? [w.message] : [])))]
      : [];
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
        <Text>
          {t('console.draft.succeeded', {
            produced: job.result?.produced ?? 0,
            assigned: job.result?.assigned ?? 0,
            usd: usd(job.actualUsd ?? 0),
          })}
        </Text>
      ) : (
        <Text color="incorrect">
          {t('console.draft.failed', {
            reason: issueText(job.outcome?.errors[0]),
            usd: usd(job.actualUsd ?? 0),
          })}
        </Text>
      )}
      {leftOut.map((m) => (
        <Text key={m} variant="bodyS" color="textMuted">
          {t('console.draft.note', { reason: m })}
        </Text>
      ))}
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    page: { gap: t.space[5] },
    steps: { gap: t.space[3] },
    step: {
      ...card(t),
      padding: t.space[4],
      gap: t.space[3],
    },
    stepNext: { borderColor: t.color.primary, borderWidth: 2 },
    stepSelected: { backgroundColor: t.color.primarySubtle },
    stepHead: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44 },
    num: {
      width: 32,
      height: 32,
      borderRadius: t.radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    numDone: { backgroundColor: t.color.correct },
    numNext: { backgroundColor: t.color.primary },
    numIdle: { backgroundColor: t.color.surfaceSunken },
    numText: { fontFamily: f.semibold, fontSize: 15, lineHeight: 20 },
    stepText: { gap: 2, flexShrink: 1 },
    stepName: { fontFamily: f.semibold, fontSize: 17, lineHeight: 24 },
    stepState: { fontFamily: f.regular, fontSize: 14, lineHeight: 20 },
    links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space[3] },
    warning: {
      gap: t.space[3],
      padding: t.space[3],
      borderRadius: t.radius.m,
      borderWidth: 2,
      borderColor: t.color.incorrect,
    },
    run: { gap: t.space[3], paddingTop: t.space[1] },
    estimate: { gap: t.space[2] },
    gap: { gap: t.space[2] },
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space[3] },
    check: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[3],
      padding: t.space[3],
      minHeight: 24,
      borderWidth: 2,
      borderColor: t.color.borderStrong,
      borderRadius: t.radius.m,
      backgroundColor: t.color.surface,
    },
    box: {
      width: 24,
      height: 24,
      flexShrink: 0,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: t.color.borderStrong,
      borderRadius: t.radius.s,
    },
    boxOn: { backgroundColor: t.color.primary, borderColor: t.color.primary },
    tick: { fontFamily: f.semibold, fontSize: 15, lineHeight: 18 },
    checkLabel: { flexShrink: 1 },
    checked: { borderColor: t.color.primary, backgroundColor: t.color.primarySubtle },
  });
};
