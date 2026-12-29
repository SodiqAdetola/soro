// The text review screen, pass 1 (spec 002 T046; US1; FR-015 to FR-019; contracts/console-ui.md).
// A unit's items and sentences in review, one at a time: every part side by side, its quality checks
// summed up once (ChecksSummary.tsx) and its internal IDs under Details, decided with the keyboard. Approve and reject record one decision per part still in
// review through `soro review decide` (FR-017); a partial failure lists what was and was not
// recorded, and nothing is shown as decided that was not. Correct (maintainer) saves a new
// version through `soro review correct` and shows its new checks before Approve is offered again.
// After a decision, focus moves to the next undecided entry.
import { Button, Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider.tsx';
import type { Issue } from '../../gateway/bridge.ts';
import type { Part, TextReviewEntry } from '../../gateway/types.ts';
import { useConsoleT } from '../../i18n/index.ts';
import { useConsoleDataOptional } from '../../data/ConsoleData.tsx';
import { Action, Chip, fonts } from '../../ui/controls.tsx';
import { useAnnounce } from '../../ui/LiveRegion.tsx';
import {
  ErrorState,
  Loading,
  PartialResult,
  useIssueText,
  type PartResult,
} from '../../ui/states.tsx';
import { StepDone } from '../../ui/StepDone.tsx';
import { useReviewKeys, type ReviewAction } from '../keyboard.ts';
import { UndoBar } from '../UndoBar.tsx';
import { UNDO_MS, useUndoableDecision } from '../undo.ts';
import {
  EntryCard,
  Queue,
  ReviewColumns,
  ReviewHeader,
  ReviewState,
  ShortcutLegend,
} from '../ReviewLayout.tsx';
import { ConfirmDialog, ReasonDialog } from './dialogs.tsx';
import { ChecksSummary } from './ChecksSummary.tsx';

type Dialog = { kind: 'reject' } | { kind: 'confirmSave' } | undefined;
type Editing = { itemId: string; text: string } | undefined;

export function TextReview({
  courseId,
  unitId,
  undoMs = UNDO_MS,
}: {
  courseId: string;
  unitId: string;
  /** How long a decision is held for Undo before it is sent (undo.ts). */
  undoMs?: number;
}) {
  const t = useConsoleT();
  const auth = useAuth();
  const announce = useAnnounce();
  const issueText = useIssueText();
  const styles = useStyles(makeStyles);
  const isMaintainer = auth.state.kind === 'signedIn' && auth.state.session.isMaintainer;

  const [entries, setEntries] = useState<TextReviewEntry[]>();
  const [loadErrors, setLoadErrors] = useState<Issue[]>();
  const [index, setIndex] = useState(0);
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());
  /** Entries whose decision is held for Undo or on its way: neither shown as undecided nor decided
   * twice. More than one: a new decision sends the held one, which takes a moment to record. */
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const settle = (id: string) => setPending((s) => new Set([...s].filter((other) => other !== id)));
  const undoable = useUndoableDecision(undoMs);
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, 'approve' | 'requestChanges'>>(
    new Map(),
  );
  const data = useConsoleDataOptional();
  const hasAudio =
    data?.courses?.outcome.data?.find((c) => c.courseId === courseId)?.hasAudio !== false;
  const [dialog, setDialog] = useState<Dialog>();
  const [editing, setEditing] = useState<Editing>();
  const [editUnavailable, setEditUnavailable] = useState(false);
  const [partial, setPartial] = useState<PartResult[]>();
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const region = useRef<HTMLElement | null>(null);
  const [focusTick, setFocusTick] = useState(0);

  const load = useCallback(
    async (keepId?: string) => {
      const r = await auth.review.listTextReview(courseId, unitId);
      if (!r.outcome.ok || !r.outcome.data) return setLoadErrors(r.outcome.errors);
      setLoadErrors(undefined);
      const list = r.outcome.data;
      setEntries(list);
      setIndex((i) => {
        const at = keepId ? list.findIndex((e) => e.id === keepId) : -1;
        return at >= 0 ? at : Math.min(i, Math.max(list.length - 1, 0));
      });
    },
    [auth.review, courseId, unitId],
  );
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (focusTick) region.current?.focus?.();
  }, [focusTick]);

  const entry = entries?.[index];
  const resetEntryState = () => {
    setEditing(undefined);
    setEditUnavailable(false);
    setPartial(undefined);
  };
  const move = (step: 1 | -1) => {
    if (!entries?.length) return;
    // Decided entries are skipped.
    for (let i = 1; i <= entries.length; i++) {
      const at = (index + step * i + entries.length) % entries.length;
      if (!decided.has(entries[at]!.id) && !pending.has(entries[at]!.id)) {
        resetEntryState();
        setIndex(at);
        setNotice(undefined);
        return;
      }
    }
  };

  /** A part in words: what it is and its text; IDs are only in Details. */
  const partName = (e: TextReviewEntry, itemId: string) => {
    const p = e.parts.find((x) => x.itemId === itemId);
    return p
      ? t('console.text.partOption', { role: t(`console.text.role.${p.role}`), text: p.text })
      : itemId;
  };

  /** A decision on the current entry: held for Undo, then sent (undo.ts). The next undecided
   * entry is shown at once; if recording fails, the entry comes back with the reason. */
  const decide = (decision: 'approve' | 'requestChanges', note?: string) => {
    if (!entry || !entries || busy || decided.has(entry.id) || pending.has(entry.id)) return;
    const target = entry;
    const at = index;
    setDialog(undefined);
    setPending((s) => new Set(s).add(target.id));
    resetEntryState();
    setNotice(undefined);
    const skip = (e: TextReviewEntry) =>
      decided.has(e.id) || pending.has(e.id) || e.id === target.id;
    const next = entries.findIndex((e, i) => i > at && !skip(e));
    const wrap = entries.findIndex((e) => !skip(e));
    if (next >= 0 || wrap >= 0) setIndex(next >= 0 ? next : wrap);
    setFocusTick((n) => n + 1);
    undoable.hold({
      label: t(decision === 'approve' ? 'console.undo.approving' : 'console.undo.requesting', {
        id: nameOf(target),
      }),
      send: () => record(target, at, decision, note),
      restore: () => {
        settle(target.id);
        resetEntryState();
        setIndex(at);
        setFocusTick((n) => n + 1);
        announce(t('console.undo.undone', { id: nameOf(target) }));
      },
    });
  };

  /** Sends a decision to the bridge; only an ok answer marks the entry decided. */
  const record = async (
    target: TextReviewEntry,
    at: number,
    decision: 'approve' | 'requestChanges',
    note?: string,
  ) => {
    setBusy(true);
    const r = await auth.review.decide({
      courseId,
      target:
        target.kind === 'sentence'
          ? { sentence: target.id }
          : target.kind === 'unitTexts'
            ? { unitTexts: target.id }
            : { learningItem: target.id },
      pass: 'text',
      decision,
      ...(note ? { note } : {}),
    });
    setBusy(false);
    settle(target.id);
    const data = r.outcome.data as
      { decided?: string[]; failed?: string; undone?: string[] } | undefined;
    if (r.outcome.ok) {
      setDecided((d) => new Set(d).add(target.id));
      setOutcomes((m) => new Map(m).set(target.id, decision));
      announce(
        t(decision === 'approve' ? 'console.text.approved' : 'console.text.rejected', {
          id: nameOf(target),
        }),
      );
      return;
    }
    // Not recorded (or only partly): back to that entry, saying why.
    setIndex(at);
    setFocusTick((n) => n + 1);
    if (data?.failed) {
      setPartial([
        ...(data.decided ?? []).map((id) => ({ label: partName(target, id), recorded: true })),
        { label: partName(target, data.failed), recorded: false, code: r.outcome.errors[0]?.code },
        ...(data.undone ?? []).map((id) => ({ label: partName(target, id), recorded: false })),
      ]);
      return;
    }
    if (r.outcome.errors[0]?.code === 'CONFLICT') {
      setNotice(t('console.text.decidedElsewhere', { id: nameOf(target) }));
      await load(target.id);
      return;
    }
    if (r.status === 401) return; // the guard shows sign-in, saying nothing was recorded
    setNotice(issueText(r.outcome.errors[0]));
  };

  const saveCorrection = async () => {
    if (!entry || !editing) return;
    setBusy(true);
    setDialog(undefined);
    const r = await auth.review.correct(courseId, editing.itemId, editing.text);
    setBusy(false);
    if (!r.outcome.ok || !r.outcome.data) return setNotice(issueText(r.outcome.errors[0]));
    const c = r.outcome.data;
    setEntries((list) =>
      list?.map((e) =>
        e.id !== entry.id
          ? e
          : {
              ...e,
              parts: e.parts.map((p) =>
                p.itemId === c.itemId
                  ? {
                      ...p,
                      text: editing.text.normalize('NFC'),
                      version: c.version,
                      status: c.status ?? 'in_review',
                      validation: c.validation,
                    }
                  : p,
              ),
            },
      ),
    );
    setEditing(undefined);
    setNotice(t('console.text.corrected', { version: c.version }));
    setFocusTick((n) => n + 1);
  };

  const startEdit = () => {
    if (!entry) return;
    if (!isMaintainer) return setEditUnavailable(true);
    const first = entry.parts.find((p) => p.status === 'in_review') ?? entry.parts[0]!;
    setEditing({ itemId: first.itemId, text: first.text });
  };

  const onAction = (a: ReviewAction) => {
    if (dialog) {
      if (a.kind === 'cancel') setDialog(undefined);
      return; // the dialog handles confirm itself
    }
    if (editing) {
      if (a.kind === 'cancel') setEditing(undefined);
      if (a.kind === 'confirm' && editing.text.trim()) setDialog({ kind: 'confirmSave' });
      return;
    }
    switch (a.kind) {
      case 'next':
        return move(1);
      case 'previous':
        return move(-1);
      case 'approve':
        return decide('approve');
      case 'undo':
        return void undoable.undo();
      case 'reject':
        return entry && !decided.has(entry.id) && !pending.has(entry.id)
          ? setDialog({ kind: 'reject' })
          : undefined;
      case 'edit':
        return startEdit();
      case 'cancel':
        return setEditUnavailable(false);
    }
  };
  useReviewKeys('text', onAction, !!entries?.length);

  if (loadErrors)
    return (
      <ReviewState>
        <ErrorState errors={loadErrors} onRetry={() => void load()} />
      </ReviewState>
    );
  if (!entries)
    return (
      <ReviewState>
        <Loading />
      </ReviewState>
    );
  // Nothing (left) in the queue: the step's completion state, never an idle screen.
  if (!entries.length)
    return (
      <ReviewState>
        <StepDone courseId={courseId} unitId={unitId} finished={{ screen: 'text' }} />
      </ReviewState>
    );
  const allDone = entries.every((e) => decided.has(e.id));
  const done = entries.filter((e) => decided.has(e.id)).length;
  const left = entries.length - done;
  const hero = entry && heroOf(entry);
  const meaning = entry?.parts.find((p) => p.role === 'meaning' || p.role === 'translation');
  const goals = entry?.kind === 'unitTexts' ? entry.parts : [];
  const accepted = entry?.parts.filter((p) => p.role === 'acceptedAnswer') ?? [];
  const tiles = entry?.parts.filter((p) => p.role === 'tile') ?? [];
  const isDecided = !!entry && (decided.has(entry.id) || pending.has(entry.id));

  return (
    <View>
      <ReviewHeader
        eyebrow={t(hasAudio ? 'console.text.eyebrow' : 'console.text.eyebrowNoAudio', { unitId })}
        title={t('console.text.title')}
        done={done}
        total={entries.length}
        rest={t('console.text.progressRest', { left })}
        label={t('console.text.progressLabel', { done, total: entries.length, left })}
      />
      {allDone ? (
        <View style={styles.banner}>
          <StepDone
            courseId={courseId}
            unitId={unitId}
            finished={{
              screen: 'text',
              kind: entries.some((e) => e.kind === 'sentence') ? 'sentence' : 'learningItem',
            }}
          />
        </View>
      ) : null}
      <ReviewColumns>
        {entry ? (
          <EntryCard
            regionRef={region}
            label={t('console.text.entryLabel', {
              kind: t(`console.text.kind.${entry.kind}`),
              id: entry.id,
            })}
          >
            <View style={styles.chips}>
              <Chip label={t(`console.text.kindChip.${entry.kind}`)} />
              <Text style={styles.position} color="textMuted">
                {t('console.text.itemPosition', { n: index + 1, total: entries.length })}
              </Text>
            </View>
            {notice ? (
              <View role="status" testID="text-notice">
                <Text>{notice}</Text>
              </View>
            ) : null}
            <View style={styles.heroBlock}>
              {hero ? <PartText part={hero} style={styles.hero} /> : null}
              {meaning ? <PartText part={meaning} style={styles.meaning} /> : null}
              {goals.map((p) => (
                <View key={p.itemId} style={styles.goal}>
                  <Text style={styles.small} color="textMuted">
                    {t(`console.text.role.${p.role}`)}
                  </Text>
                  <PartText part={p} style={styles.goalText} />
                </View>
              ))}
            </View>
            {accepted.length ? (
              <PartGroup title={t('console.text.alsoAccepted')} parts={accepted} />
            ) : null}
            {tiles.length ? <PartGroup title={t('console.text.tiles')} parts={tiles} /> : null}
            <ChecksSummary key={entry.id} parts={entry.parts} />
            {editUnavailable ? (
              <View role="alert">
                <Text>{t('console.text.editUnavailable')}</Text>
              </View>
            ) : null}
            {editing ? (
              <EditForm
                entry={entry}
                editing={editing}
                onChange={setEditing}
                onSave={() => editing.text.trim() && setDialog({ kind: 'confirmSave' })}
                onCancel={() => setEditing(undefined)}
                busy={busy}
              />
            ) : null}
            {partial ? <PartialResult parts={partial} /> : null}
            <View style={styles.actions}>
              <Action
                variant="primary"
                label={t('console.text.approve')}
                kbd="A"
                disabled={busy || !!editing || isDecided}
                busy={busy}
                busyLabel={t('console.text.recording')}
                onPress={() => decide('approve')}
              />
              <Action
                label={t('console.text.edit')}
                kbd="C"
                disabled={busy || isDecided}
                onPress={startEdit}
              />
              <Action
                variant="danger"
                label={t('console.text.reject')}
                kbd="R"
                disabled={busy || !!editing || isDecided}
                onPress={() => setDialog({ kind: 'reject' })}
              />
              <Action
                variant="link"
                label={t('console.text.skip')}
                onPress={() => move(1)}
                style={styles.skip}
              />
            </View>
          </EntryCard>
        ) : null}
        <Queue
          title={t('console.text.queueTitle', { unitId })}
          label={t('console.text.listLabel')}
          rows={entries.map((e, i) => {
            const front = heroOf(e) ?? e.parts.find((p) => p.role === 'goal');
            const gloss = e.parts.find((p) => p.role === 'meaning' || p.role === 'translation');
            const kind = outcomes.get(e.id);
            const state =
              kind === 'requestChanges'
                ? 'requested'
                : kind
                  ? 'decided'
                  : i === index
                    ? 'current'
                    : 'waiting';
            return {
              key: e.id,
              current: i === index,
              state,
              stateLabel: t(
                state === 'requested'
                  ? 'console.text.icon.requested'
                  : state === 'decided'
                    ? 'console.text.icon.approved'
                    : state === 'current'
                      ? 'console.text.icon.current'
                      : 'console.text.icon.waiting',
              ),
              primary: front ? (
                <PartText part={front} style={styles.queueText} numberOfLines={1} />
              ) : (
                <Text style={styles.queueText}>{e.id}</Text>
              ),
              secondary: gloss?.text ?? t(`console.text.kindChip.${e.kind}`),
              onPress: () => {
                resetEntryState();
                setIndex(i);
              },
            };
          })}
        />
      </ReviewColumns>
      <UndoBar held={undoable.held} onUndo={() => undoable.undo()} />
      <ShortcutLegend
        items={[
          [['A'], t('console.text.legend.approve')],
          [['C'], t('console.text.legend.edit')],
          [['R'], t('console.text.legend.reject')],
          [['J', 'K'], t('console.text.legend.move')],
          [['U'], t('console.undo.legend')],
          [['?'], t('console.text.legend.help')],
        ]}
      />
      {dialog?.kind === 'reject' && entry ? (
        <ReasonDialog
          title={t('console.text.rejectTitle', { id: nameOf(entry) })}
          body={t('console.text.rejectBody')}
          confirmLabel={t('console.text.rejectConfirm')}
          busy={busy}
          onConfirm={(reason) => decide('requestChanges', reason)}
          onCancel={() => setDialog(undefined)}
        />
      ) : null}
      {dialog?.kind === 'confirmSave' && editing ? (
        <ConfirmDialog
          title={t('console.text.confirmSaveTitle')}
          body={t('console.text.confirmSaveBody')}
          confirmLabel={t('console.text.confirmSave')}
          busy={busy}
          onConfirm={() => void saveCorrection()}
          onCancel={() => setDialog(undefined)}
        />
      ) : null}
    </View>
  );
}

const heroOf = (e: TextReviewEntry) =>
  e.parts.find((p) => p.role === 'form' || p.role === 'sentence');

/** An entry in words: its text in quotes, or its ID when it has none of its own. */
const nameOf = (e: TextReviewEntry) => {
  const p = heroOf(e) ?? e.parts.find((x) => x.role === 'goal');
  return p ? `“${p.text}”` : e.id;
};

/** A part's text exactly as stored, with its language's `lang` and writing direction. */
function PartText({
  part,
  style,
  numberOfLines,
}: {
  part: Part;
  style: object;
  numberOfLines?: number;
}) {
  return (
    <Text
      style={style}
      numberOfLines={numberOfLines}
      {...({ lang: part.lang, dir: part.writingDirection } as object)}
    >
      {part.text}
    </Text>
  );
}

/** Accepted answers or tiles (their roles and directions are in the checks panel). */
function PartGroup({ title, parts }: { title: string; parts: Part[] }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.group}>
      <Text style={styles.small} color="textMuted">
        {title}
      </Text>
      <View style={styles.pills}>
        {parts.map((p) => (
          <View key={p.itemId} style={styles.pill}>
            <PartText part={p} style={styles.pillText} />
          </View>
        ))}
      </View>
    </View>
  );
}

function EditForm({
  entry,
  editing,
  onChange,
  onSave,
  onCancel,
  busy,
}: {
  entry: TextReviewEntry;
  editing: { itemId: string; text: string };
  onChange: (e: { itemId: string; text: string }) => void;
  onSave: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const part = entry.parts.find((p) => p.itemId === editing.itemId)!;
  return (
    <View style={styles.edit}>
      <View role="radiogroup" aria-label={t('console.text.editPart')} style={styles.row}>
        {entry.parts
          .filter((p) => p.status === 'in_review')
          .map((p) => (
            <Pressable
              key={p.itemId}
              role="radio"
              aria-checked={p.itemId === editing.itemId}
              onPress={() => onChange({ itemId: p.itemId, text: p.text })}
              style={styles.radio}
            >
              <Text>
                {t('console.text.partOption', {
                  role: t(`console.text.role.${p.role}`),
                  text: p.text,
                })}
              </Text>
            </Pressable>
          ))}
      </View>
      <Text variant="label">{t('console.text.editField')}</Text>
      {/* A plain textarea: the text is shown and edited exactly as stored, in its direction. */}
      <textarea
        aria-label={t('console.text.editField')}
        value={editing.text}
        lang={part.lang}
        dir={part.writingDirection}
        rows={3}
        onChange={(e) => onChange({ itemId: editing.itemId, text: e.target.value })}
        style={styles.textarea as never}
      />
      <View style={styles.row}>
        <Button
          label={busy ? t('console.text.saving') : t('console.text.save')}
          disabled={busy || !editing.text.trim()}
          onPress={onSave}
        />
        <Button label={t('console.text.cancel')} variant="ghost" onPress={onCancel} />
      </View>
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    banner: { marginTop: t.space[5] },
    chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space[2] },
    position: { fontFamily: f.regular, fontSize: 14, lineHeight: 20 },
    heroBlock: { gap: 6 },
    hero: { fontFamily: f.targetStrong, fontSize: 52, lineHeight: 72 },
    meaning: { fontFamily: f.regular, fontSize: 20, lineHeight: 28 },
    group: { gap: t.space[2] },
    pills: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] },
    pill: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: t.space[2],
      paddingVertical: 2,
      paddingHorizontal: 10,
      borderRadius: t.radius.s,
      backgroundColor: t.color.surfaceSunken,
    },
    pillText: { fontFamily: f.target, fontSize: 17, lineHeight: 24 },
    small: { fontFamily: f.semibold, fontSize: 13, lineHeight: 18 },
    goal: { gap: 2 },
    goalText: { fontFamily: f.regular, fontSize: 24, lineHeight: 34 },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: t.space[3],
      borderTopWidth: 1,
      borderTopColor: t.color.border,
      paddingTop: 22,
    },
    skip: { marginStart: 'auto' },
    queueText: { fontFamily: f.target, fontSize: 16, lineHeight: 22 },
    edit: {
      gap: t.space[2],
      padding: t.space[4],
      backgroundColor: t.color.surfaceSunken,
      borderRadius: t.radius.m,
    },
    row: { flexDirection: 'row', gap: t.space[3], alignItems: 'center', flexWrap: 'wrap' },
    radio: {
      paddingVertical: t.space[1],
      paddingHorizontal: t.space[2],
      minHeight: 24,
      borderWidth: 1,
      borderColor: t.color.borderStrong,
      borderRadius: t.radius.s,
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
};
