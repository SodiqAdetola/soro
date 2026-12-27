// The text review screen, pass 1 (spec 002 T046; US1; FR-015 to FR-019; contracts/console-ui.md).
// A unit's items and sentences in review, one at a time: every part side by side with its check
// results, decided with the keyboard. Approve and reject record one decision per part still in
// review through `soro review decide` (FR-017); a partial failure lists what was and was not
// recorded, and nothing is shown as decided that was not. Correct (maintainer) saves a new
// version through `soro review correct` and shows its new checks before Approve is offered again.
// After a decision, focus moves to the next undecided entry.
import { Button, InfoCard, Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider.tsx';
import type { Issue } from '../../gateway/bridge.ts';
import type { Part, TextReviewEntry } from '../../gateway/types.ts';
import { useConsoleT } from '../../i18n/index.ts';
import { Kbd } from '../../ui/Kbd.tsx';
import { modKey } from '../../ui/KeyboardHelp.tsx';
import { useAnnounce } from '../../ui/LiveRegion.tsx';
import {
  Empty,
  ErrorState,
  Loading,
  PartialResult,
  useIssueText,
  type PartResult,
} from '../../ui/states.tsx';
import { useReviewKeys, type ReviewAction } from '../keyboard.ts';
import { ConfirmDialog, ReasonDialog } from './dialogs.tsx';
import { PartRow } from './PartRow.tsx';

type Dialog = { kind: 'reject' } | { kind: 'confirmSave' } | undefined;
type Editing = { itemId: string; text: string } | undefined;

export function TextReview({ courseId, unitId }: { courseId: string; unitId: string }) {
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
      if (!decided.has(entries[at]!.id)) {
        resetEntryState();
        setIndex(at);
        setNotice(undefined);
        return;
      }
    }
  };

  const decide = async (decision: 'approve' | 'requestChanges', note?: string) => {
    if (!entry || busy || decided.has(entry.id)) return;
    setBusy(true);
    const r = await auth.review.decide({
      courseId,
      target: entry.kind === 'sentence' ? { sentence: entry.id } : { learningItem: entry.id },
      pass: 'text',
      decision,
      ...(note ? { note } : {}),
    });
    setBusy(false);
    setDialog(undefined);
    const data = r.outcome.data as
      { decided?: string[]; failed?: string; undone?: string[] } | undefined;
    if (r.outcome.ok) {
      const now = new Set(decided).add(entry.id);
      setDecided(now);
      resetEntryState();
      setNotice(undefined);
      announce(
        t(decision === 'approve' ? 'console.text.approved' : 'console.text.rejected', {
          id: entry.id,
        }),
      );
      const next = entries!.findIndex((e, i) => i > index && !now.has(e.id));
      const wrap = entries!.findIndex((e) => !now.has(e.id));
      if (next >= 0 || wrap >= 0) setIndex(next >= 0 ? next : wrap);
      setFocusTick((n) => n + 1);
      return;
    }
    if (data?.failed) {
      setPartial([
        ...(data.decided ?? []).map((id) => ({ label: id, recorded: true })),
        { label: data.failed, recorded: false, code: r.outcome.errors[0]?.code },
        ...(data.undone ?? []).map((id) => ({ label: id, recorded: false })),
      ]);
      return;
    }
    if (r.outcome.errors[0]?.code === 'CONFLICT') {
      setNotice(t('console.text.decidedElsewhere', { id: entry.id }));
      await load(entry.id);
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
        return void decide('approve');
      case 'reject':
        return entry && !decided.has(entry.id) ? setDialog({ kind: 'reject' }) : undefined;
      case 'edit':
        return startEdit();
      case 'cancel':
        return setEditUnavailable(false);
    }
  };
  useReviewKeys('text', onAction, !!entries?.length);

  if (loadErrors) return <ErrorState errors={loadErrors} onRetry={() => void load()} />;
  if (!entries) return <Loading />;
  if (!entries.length) return <Empty />;
  const allDone = entries.every((e) => decided.has(e.id));
  const mod = modKey();

  return (
    <View style={styles.split}>
      <View role="list" aria-label={t('console.text.listLabel')} style={styles.list}>
        {entries.map((e, i) => (
          <Pressable
            role="listitem"
            key={e.id}
            onPress={() => {
              resetEntryState();
              setIndex(i);
            }}
            style={[styles.listRow, i === index && styles.listRowCurrent]}
            aria-current={i === index ? 'true' : undefined}
          >
            <Text variant="bodyS">
              {t('console.text.entryLabel', { kind: t(`console.text.kind.${e.kind}`), id: e.id })}
            </Text>
            <Text variant="label" color="textMuted">
              {decided.has(e.id)
                ? t('console.text.status.decided')
                : t('console.text.status.in_review')}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.detail}>
        <Text variant="title" role="heading">
          {t('console.text.title', { unitId })}
        </Text>
        {allDone ? (
          <View role="status">
            <InfoCard title={t('console.text.allDone')} />
          </View>
        ) : null}
        {notice ? (
          <View role="status" testID="text-notice">
            <Text>{notice}</Text>
          </View>
        ) : null}
        {entry ? (
          <View
            ref={region as never}
            role="region"
            aria-label={t('console.text.entryLabel', {
              kind: t(`console.text.kind.${entry.kind}`),
              id: entry.id,
            })}
            tabIndex={-1}
            style={styles.entry}
          >
            <Text variant="label" color="textMuted">
              {t('console.text.position', { n: index + 1, total: entries.length })}
            </Text>
            {entry.validation.failedChecks.length ? (
              <Text color="incorrect">
                {t('console.text.failedChecks', {
                  checks: entry.validation.failedChecks.join(', '),
                })}
              </Text>
            ) : null}
            {entry.parts.map((p: Part) => (
              <PartRow key={`${p.itemId}.${p.role}`} part={p} />
            ))}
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
              <View style={styles.action}>
                <Button
                  label={t('console.text.approve')}
                  disabled={busy || !!editing || decided.has(entry.id)}
                  onPress={() => void decide('approve')}
                />
                <Kbd keys="a" />
              </View>
              <View style={styles.action}>
                <Button
                  label={t('console.text.edit')}
                  variant="secondary"
                  disabled={busy || decided.has(entry.id)}
                  onPress={startEdit}
                />
                <Kbd keys="e" />
              </View>
              <View style={styles.action}>
                <Button
                  label={t('console.text.reject')}
                  variant="secondary"
                  disabled={busy || !!editing || decided.has(entry.id)}
                  onPress={() => setDialog({ kind: 'reject' })}
                />
                <Kbd keys="r" />
              </View>
              <Kbd keys={`j / k · ${mod}+Enter · Esc`} />
            </View>
          </View>
        ) : null}
        {dialog?.kind === 'reject' && entry ? (
          <ReasonDialog
            title={t('console.text.rejectTitle', { id: entry.id })}
            body={t('console.text.rejectBody')}
            confirmLabel={t('console.text.rejectConfirm')}
            busy={busy}
            onConfirm={(reason) => void decide('requestChanges', reason)}
            onCancel={() => setDialog(undefined)}
          />
        ) : null}
        {dialog?.kind === 'confirmSave' && editing ? (
          <ConfirmDialog
            title={t('console.text.confirmSaveTitle')}
            body={t('console.text.confirmSaveBody', { itemId: editing.itemId })}
            confirmLabel={t('console.text.confirmSave')}
            busy={busy}
            onConfirm={() => void saveCorrection()}
            onCancel={() => setDialog(undefined)}
          />
        ) : null}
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
      <View role="radiogroup" aria-label={t('console.text.editPart')} style={styles.actions}>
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
                  itemId: p.itemId,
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
      <View style={styles.actions}>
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

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    split: { flexDirection: 'row', gap: t.space[5], flex: 1 },
    list: {
      minWidth: 320,
      backgroundColor: t.color.surface,
      borderEndWidth: 1,
      borderEndColor: t.color.border,
    },
    listRow: {
      paddingVertical: t.space[2],
      paddingHorizontal: t.space[3],
      minHeight: 24,
      borderBottomWidth: 1,
      borderBottomColor: t.color.border,
    },
    listRowCurrent: { backgroundColor: t.color.primarySubtle },
    detail: { flex: 1, gap: t.space[4] },
    entry: { gap: t.space[3] },
    actions: { flexDirection: 'row', gap: t.space[3], alignItems: 'center', flexWrap: 'wrap' },
    action: { flexDirection: 'row', gap: t.space[1], alignItems: 'center' },
    edit: {
      gap: t.space[2],
      padding: t.space[4],
      backgroundColor: t.color.surface,
      borderRadius: t.radius.m,
    },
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
      backgroundColor: t.color.surfaceSunken,
      color: t.color.text,
    },
  });
