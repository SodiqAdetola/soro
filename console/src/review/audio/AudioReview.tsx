// The audio review screen, pass 2 (spec 002 T055; US2; FR-020 to FR-024; contracts/console-ui.md).
// A unit's clips, each beside its approved text with the voice that made it and any flags.
// Space plays and pauses, ←/→ move to the next or previous clip and play it, 1–9 play a take,
// p plays every clip in order and Esc stops. Approving a clip with several takes approves the
// chosen take and requests changes on the others; n (or r) requests a new take with a reason. A clip that
// cannot be played cannot be approved. Playback is said in words, never by sound alone.
import { Text } from '@soro/frontend/ui';
import { useStyles, useTheme, type Theme } from '@soro/frontend/theme';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { createClipPlayer, type AudioLike, type PlayerState } from '../../audio/player.ts';
import { Waveform } from '../../audio/waveform.tsx';
import { useAuth } from '../../auth/AuthProvider.tsx';
import type { Issue, Result } from '../../gateway/bridge.ts';
import type { AudioReviewEntry, Take } from '../../gateway/types.ts';
import { useConsoleT } from '../../i18n/index.ts';
import { Action, Chip, fonts, TooltipBubble, useTooltip } from '../../ui/controls.tsx';
import { hover } from '../../ui/hover.ts';
import { Glyph } from '../../ui/icons.tsx';
import { useAnnounce } from '../../ui/LiveRegion.tsx';
import { Empty, ErrorState, Loading, useIssueText } from '../../ui/states.tsx';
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
import { StateChip } from '../StateChip.tsx';
import { ReasonDialog } from '../text/dialogs.tsx';
import { problemText } from './problem.ts';

export type AudioDeps = {
  createAudio?: () => AudioLike;
  createObjectURL?: (b: Blob) => string;
  revokeObjectURL?: (u: string) => void;
  decode?: (b: Blob) => Promise<Float32Array | undefined>;
};

const keyOf = (e: AudioReviewEntry) => e.ownerId + e.text.itemId;
/** Refusals that mean the clip was decided already, here or elsewhere. */
const DECIDED_ALREADY = new Set(['CONFLICT', 'TAKE_NOT_IN_REVIEW']);

export function AudioReview({
  courseId,
  unitId,
  audio = {},
  undoMs = UNDO_MS,
}: {
  courseId: string;
  unitId: string;
  audio?: AudioDeps;
  /** How long a decision is held for Undo before it is sent (undo.ts). */
  undoMs?: number;
}) {
  const t = useConsoleT();
  const auth = useAuth();
  const announce = useAnnounce();
  const issueText = useIssueText();
  const styles = useStyles(makeStyles);
  const theme = useTheme();

  const [entries, setEntries] = useState<AudioReviewEntry[]>();
  const [loadErrors, setLoadErrors] = useState<Issue[]>();
  const [index, setIndex] = useState(0);
  const [takeAt, setTakeAt] = useState(0);
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());
  /** Clips whose decision is held for Undo or on its way (see TextReview). */
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const settle = (key: string) =>
    setPending((s) => new Set([...s].filter((other) => other !== key)));
  const undoable = useUndoableDecision(undoMs);
  const playTip = useTooltip();
  const [player, setPlayer] = useState<PlayerState>({ kind: 'idle' });
  const [playingAll, setPlayingAll] = useState<{ n: number; total: number }>();
  const [unplayable, setUnplayable] = useState<ReadonlySet<string>>(new Set());
  const [dialog, setDialog] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const region = useRef<HTMLElement | null>(null);
  const [focusTick, setFocusTick] = useState(0);

  const clips = useMemo(
    () =>
      createClipPlayer({
        fetchClip: (url) => auth.review.media(url),
        onChange: setPlayer,
        ...(audio.createAudio ? { createAudio: audio.createAudio } : {}),
        ...(audio.createObjectURL ? { createObjectURL: audio.createObjectURL } : {}),
        ...(audio.revokeObjectURL ? { revokeObjectURL: audio.revokeObjectURL } : {}),
      }),
    [auth.review, audio.createAudio, audio.createObjectURL, audio.revokeObjectURL],
  );
  useEffect(() => () => clips.dispose(), [clips]);

  // One function for the screen's life: the waveform reads its files again when it changes.
  const fetchMedia = useCallback((u: string) => auth.review.media(u), [auth.review]);

  const load = useCallback(async () => {
    const r = await auth.review.listAudioReview(courseId, unitId);
    if (!r.outcome.ok || !r.outcome.data) return setLoadErrors(r.outcome.errors);
    setLoadErrors(undefined);
    setEntries(r.outcome.data);
  }, [auth.review, courseId, unitId]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (focusTick) region.current?.focus?.();
  }, [focusTick]);

  const entry = entries?.[index];
  const take: Take | undefined = entry?.takes[Math.min(takeAt, entry.takes.length - 1)];
  const takeLabel = (tk: Take) =>
    tk.takeIndex && tk.of
      ? t('console.audio.take', { n: tk.takeIndex, of: tk.of })
      : t('console.audio.version', { version: tk.version });

  // The current clip is checked and the next two fetched ahead (start within 150 ms).
  useEffect(() => {
    if (!entries || !take) return;
    const next = entries
      .slice(index + 1, index + 3)
      .flatMap((e) => e.takes.slice(0, 1).map((x) => x.clipUrl));
    clips.preload([...entry!.takes.map((x) => x.clipUrl), ...next]);
    let live = true;
    void clips.check(take.clipUrl).then((ok) => {
      if (live && !ok) setUnplayable((s) => new Set(s).add(take.clipUrl));
    });
    return () => {
      live = false;
    };
  }, [entries, entry, index, take, clips]);
  useEffect(() => {
    if (player.kind === 'failed') setUnplayable((s) => new Set(s).add(player.url));
  }, [player]);

  const moveTo = (at: number, play: boolean) => {
    if (!entries?.length) return;
    clips.stop();
    setPlayingAll(undefined);
    setIndex(at);
    setTakeAt(0);
    setNotice(undefined);
    if (play) clips.play(entries[at]!.takes[0]!.clipUrl);
  };
  const move = (step: 1 | -1, play: boolean) => {
    if (!entries?.length) return;
    for (let i = 1; i <= entries.length; i++) {
      const at = (index + step * i + entries.length) % entries.length;
      const k = keyOf(entries[at]!);
      if (!decided.has(k) && !pending.has(k)) return moveTo(at, play);
    }
  };

  /** The list again, after a clip turned out to be decided already. Clips keep their places, so
   * the one on screen stays there and a decision still held keeps its clip: one no longer in
   * review is marked decided, not removed. Returns the keys still in review. */
  const refresh = async () => {
    const r = await auth.review.listAudioReview(courseId, unitId);
    if (!r.outcome.ok || !r.outcome.data) {
      setLoadErrors(r.outcome.errors);
      return undefined;
    }
    const fresh = new Map(r.outcome.data.map((e) => [keyOf(e), e]));
    const known = new Set(entries!.map(keyOf));
    setEntries((old) => [
      ...(old ?? []).map((e) => fresh.get(keyOf(e)) ?? e),
      ...[...fresh.values()].filter((e) => !known.has(keyOf(e))),
    ]);
    setDecided((d) => new Set([...d, ...[...known].filter((k) => !fresh.has(k))]));
    return new Set(fresh.keys());
  };

  /** A decision on the current clip: held for Undo, then sent (undo.ts). The next undecided
   * clip is shown at once; if recording fails, the clip comes back with the reason. */
  const hold = (label: string, send: () => Promise<Result<unknown>>, done: string) => {
    if (!entry || !entries) return;
    const target = entry;
    const at = index;
    const key = keyOf(target);
    clips.stop();
    setDialog(false);
    setNotice(undefined);
    setPending((s) => new Set(s).add(key));
    const skip = (e: AudioReviewEntry) =>
      decided.has(keyOf(e)) || pending.has(keyOf(e)) || keyOf(e) === key;
    const next = entries.findIndex((e, i) => i > at && !skip(e));
    const wrap = entries.findIndex((e) => !skip(e));
    if (next >= 0 || wrap >= 0) {
      setIndex(next >= 0 ? next : wrap);
      setTakeAt(0);
    }
    setFocusTick((n) => n + 1);
    undoable.hold({
      label,
      send: async () => {
        setBusy(true);
        const r = await send();
        setBusy(false);
        settle(key);
        if (r.outcome.ok) {
          setDecided((d) => new Set(d).add(key));
          announce(done);
          return;
        }
        if (DECIDED_ALREADY.has(r.outcome.errors[0]?.code ?? '')) {
          const waiting = await refresh();
          if (waiting && !waiting.has(key)) {
            const said = t('console.audio.decidedElsewhere', { text: target.text.text });
            setNotice(said);
            announce(said);
            return;
          }
        }
        setIndex(at);
        setFocusTick((n) => n + 1);
        if (r.status === 401) return;
        setNotice(issueText(r.outcome.errors[0]));
      },
      restore: () => {
        settle(key);
        setIndex(at);
        setFocusTick((n) => n + 1);
        announce(t('console.undo.undone', { id: target.ownerId }));
      },
    });
  };

  const approve = () => {
    if (!entry || !take || busy || decided.has(keyOf(entry)) || pending.has(keyOf(entry))) return;
    if (unplayable.has(take.clipUrl)) return;
    const chosen = take;
    const several = entry.takes.length > 1;
    hold(
      t('console.undo.approving', { id: entry.ownerId }),
      () =>
        several
          ? auth.review.chooseTake(courseId, chosen.itemId, chosen.version)
          : auth.review.decide({
              courseId,
              target: { item: chosen.itemId },
              version: chosen.version,
              pass: 'audio',
              decision: 'approve',
            }),
      t('console.audio.approved', { ownerId: entry.ownerId }),
    );
  };

  const requestTake = (reason: string) => {
    if (!entry || !take) return;
    const chosen = take;
    // None of the takes will do, so all of them are sent back, not only the one playing.
    const several = entry.takes.length > 1;
    hold(
      t('console.undo.requestingTake', { id: entry.ownerId }),
      () =>
        several
          ? auth.review.requestTake(courseId, chosen.itemId, reason)
          : auth.review.decide({
              courseId,
              target: { item: chosen.itemId },
              version: chosen.version,
              pass: 'audio',
              decision: 'requestChanges',
              note: reason,
            }),
      t('console.audio.requested', { ownerId: entry.ownerId }),
    );
  };

  const playAll = () => {
    if (!entries) return;
    if (playingAll) {
      clips.stop();
      return setPlayingAll(undefined);
    }
    const list = entries.slice(index).filter((e) => !decided.has(keyOf(e)));
    const urls = list.map((e) => e.takes[0]!.clipUrl);
    void clips
      .playAll(urls, (_url, i) => {
        setPlayingAll({ n: i + 1, total: urls.length });
        setIndex(entries.indexOf(list[i]!));
        setTakeAt(0);
      })
      .then(() => setPlayingAll(undefined));
  };

  const onAction = (a: ReviewAction) => {
    if (dialog) {
      if (a.kind === 'cancel') setDialog(false);
      return;
    }
    switch (a.kind) {
      case 'next':
        return move(1, false);
      case 'previous':
        return move(-1, false);
      case 'nextClip':
        return move(1, true);
      case 'previousClip':
        return move(-1, true);
      case 'playPause':
        return take ? clips.toggle(take.clipUrl) : undefined;
      case 'take': {
        const tk = entry?.takes[a.n - 1];
        if (!tk) return;
        setTakeAt(a.n - 1);
        return clips.play(tk.clipUrl);
      }
      case 'playAll':
        return playAll();
      case 'cancel':
        setPlayingAll(undefined);
        return clips.stop();
      case 'approve':
        return approve();
      case 'undo':
        return void undoable.undo();
      case 'reject':
        if (entry && !decided.has(keyOf(entry)) && !pending.has(keyOf(entry))) {
          clips.stop();
          setDialog(true);
        }
        return;
    }
  };
  useReviewKeys('audio', onAction, !!entries?.length);

  const state =
    loadErrors?.[0]?.code === 'NO_TTS_PROVIDER' ? (
      <Empty message={t('console.audio.noAudio')} />
    ) : loadErrors ? (
      <ErrorState errors={loadErrors} onRetry={() => void load()} />
    ) : !entries ? (
      <Loading />
    ) : !entries.length ? (
      <StepDone courseId={courseId} unitId={unitId} finished={{ screen: 'audio' }} />
    ) : undefined;
  if (state || !entries) return <ReviewState>{state}</ReviewState>;
  const allDone = entries.every((e) => decided.has(keyOf(e)));
  const takeOf = (url: string) => entries.flatMap((e) => e.takes).find((x) => x.clipUrl === url);
  const playback =
    player.kind === 'idle'
      ? t('console.audio.state.idle')
      : player.kind === 'loading'
        ? t('console.audio.state.loading')
        : player.kind === 'failed'
          ? t('console.audio.state.failed')
          : t(
              player.kind === 'playing'
                ? 'console.audio.state.playing'
                : 'console.audio.state.paused',
              {
                label: takeOf(player.url) ? takeLabel(takeOf(player.url)!) : '',
              },
            );
  const cantPlay = !!take && unplayable.has(take.clipUrl);
  const done = entries.filter((e) => decided.has(keyOf(e))).length;
  const left = entries.length - done;
  const alreadyDecided = !!entry && decided.has(keyOf(entry));
  const isDecided = alreadyDecided || (!!entry && pending.has(keyOf(entry)));
  const playingThis = !!take && player.kind === 'playing' && player.url === take.clipUrl;
  const isMaintainer = auth.state.kind === 'signedIn' && auth.state.session.isMaintainer;

  return (
    <View>
      <ReviewHeader
        eyebrow={t('console.audio.eyebrow', { unitId })}
        title={t('console.audio.title')}
        done={done}
        total={entries.length}
        rest={t('console.audio.progressRest', { left })}
        label={t('console.audio.progressLabel', { done, total: entries.length, left })}
      />
      {allDone ? (
        <View style={styles.banner}>
          <StepDone courseId={courseId} unitId={unitId} finished={{ screen: 'audio' }} />
        </View>
      ) : null}
      <ReviewColumns>
        {entry && take ? (
          <EntryCard
            regionRef={region}
            label={t('console.audio.entryLabel', { ownerId: entry.ownerId })}
          >
            <View style={styles.chips}>
              <Chip label={t(`console.text.kindChip.${entry.ownerKind}`)} />
              <Chip
                tone="accent"
                label={t('console.audio.voiceChip', { voiceName: take.voiceName })}
              />
              <Text style={styles.position} color="textMuted">
                {t('console.audio.clipPosition', { n: index + 1, total: entries.length })}
              </Text>
            </View>
            {notice ? (
              <View role="status">
                <Text>{notice}</Text>
              </View>
            ) : null}
            <View style={styles.heroBlock}>
              <Text
                style={styles.hero}
                {...({ lang: entry.text.lang, dir: entry.text.writingDirection } as object)}
              >
                {entry.text.text}
              </Text>
            </View>
            <View style={styles.player}>
              <View style={styles.tipAnchor}>
                <Pressable
                  {...playTip.handlers}
                  {...hover('primary')}
                  role="button"
                  aria-label={t(
                    playingThis ? 'console.audio.pauseTakeLabel' : 'console.audio.playTakeLabel',
                    {
                      take: takeLabel(take),
                    },
                  )}
                  onPress={() => clips.toggle(take.clipUrl)}
                  style={({ pressed }) => [
                    styles.playButton,
                    { boxShadow: pressed ? 'none' : `0 3px 0 ${theme.color.primaryPressed}` },
                    pressed && styles.pressed,
                  ]}
                >
                  <Glyph name={playingThis ? 'pause' : 'play'} size={26} color="onPrimary" />
                </Pressable>
                {playTip.shown ? (
                  <TooltipBubble
                    text={t(
                      playingThis ? 'console.audio.pauseTakeLabel' : 'console.audio.playTakeLabel',
                      { take: takeLabel(take) },
                    )}
                  />
                ) : null}
              </View>
              <Waveform
                take={take}
                fetchMedia={fetchMedia}
                {...(audio.decode ? { decode: audio.decode } : {})}
                status={
                  <View role="status" aria-live="polite" testID="playback">
                    <Text style={styles.playback}>
                      {playingAll
                        ? t('console.audio.playingAllState', {
                            all: t('console.audio.playingAll', playingAll),
                            state: playback,
                          })
                        : playback}
                    </Text>
                  </View>
                }
              />
            </View>
            {cantPlay ? (
              <View role="alert">
                <Text color="incorrect">{t('console.audio.cantPlay')}</Text>
              </View>
            ) : null}
            <View style={styles.takesBlock}>
              <Text style={styles.small} color="textMuted">
                {t('console.audio.takes')}
              </Text>
              <View role="radiogroup" aria-label={t('console.audio.takes')} style={styles.takes}>
                {entry.takes.map((tk, i) => (
                  <Pressable
                    key={tk.version}
                    role="radio"
                    aria-checked={i === takeAt}
                    aria-label={t('console.audio.takeOption', { take: takeLabel(tk), n: i + 1 })}
                    onPress={() => {
                      setTakeAt(i);
                      clips.play(tk.clipUrl);
                    }}
                    style={[styles.take, i === takeAt && styles.takeCurrent]}
                    {...hover('secondary')}
                  >
                    <Glyph
                      name="play"
                      size={16}
                      color={i === takeAt ? 'onPrimarySubtle' : 'text'}
                    />
                    <Text style={styles.takeName} color={i === takeAt ? 'onPrimarySubtle' : 'text'}>
                      {tk.takeIndex
                        ? t('console.audio.takeShort', { n: tk.takeIndex })
                        : takeLabel(tk)}
                    </Text>
                    <View style={styles.takeEnd}>
                      {i === takeAt && entry.takes.length > 1 ? (
                        <Text style={styles.takeChosen} color="onPrimarySubtle">
                          {t('console.audio.chosen')}
                        </Text>
                      ) : (
                        <StateChip status={tk.status} />
                      )}
                    </View>
                  </Pressable>
                ))}
              </View>
            </View>
            <View style={styles.flags}>
              {entry.flags.length ? (
                <View style={styles.problems}>
                  <Text style={styles.flagText}>{t('console.audio.flags')}</Text>
                  {entry.flags.map((f) => (
                    <View key={`${f.checkId} ${f.verdict}`} style={styles.flag}>
                      <Glyph name="cross" size={18} color="incorrect" />
                      <Text style={[styles.flagText, styles.problem]} color="incorrect">
                        {problemText(f, t)}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : (
                <View style={styles.flag}>
                  <Glyph name="check" size={18} color="correct" />
                  <Text style={styles.flagText}>{t('console.audio.noFlags')}</Text>
                </View>
              )}
            </View>
            {alreadyDecided && !allDone ? (
              <Text style={styles.flagText}>{t('console.audio.alreadyDecided')}</Text>
            ) : null}
            <View style={styles.actions}>
              <Action
                variant="primary"
                label={
                  entry.takes.length > 1
                    ? t('console.audio.approveTake', { n: takeAt + 1 })
                    : t('console.audio.approve')
                }
                kbd="A"
                disabled={busy || cantPlay || isDecided}
                busy={busy}
                busyLabel={t('console.text.recording')}
                onPress={() => approve()}
              />
              <Action
                label={t('console.audio.requestTake')}
                kbd="N"
                disabled={busy || isDecided}
                onPress={() => {
                  clips.stop();
                  setDialog(true);
                }}
              />
              <View style={styles.links}>
                {isMaintainer ? (
                  <Action
                    variant="link"
                    label={t('console.draft.voiceRequested')}
                    href={`/owner/c/${encodeURIComponent(courseId)}/u/${encodeURIComponent(unitId)}/draft?run=redo`}
                  />
                ) : null}
                <Action
                  variant="link"
                  label={
                    playingAll ? t('console.audio.stop') : t('console.audio.playAll', { unitId })
                  }
                  onPress={playAll}
                />
              </View>
            </View>
          </EntryCard>
        ) : null}
        <Queue
          title={t('console.audio.queueTitle', { unitId })}
          label={t('console.audio.listLabel')}
          rows={entries.map((e, i) => {
            const isDone = decided.has(keyOf(e));
            const state = isDone ? 'decided' : i === index ? 'current' : 'waiting';
            return {
              key: keyOf(e),
              current: i === index,
              state,
              stateLabel: t(`console.audio.icon.${state === 'decided' ? 'approved' : state}`),
              primary: (
                <Text
                  style={styles.queueText}
                  numberOfLines={1}
                  {...({ lang: e.text.lang, dir: e.text.writingDirection } as object)}
                >
                  {e.text.text}
                </Text>
              ),
              secondary: e.takes[0]?.voiceName ?? e.ownerId,
              onPress: () => moveTo(i, false),
            };
          })}
        />
      </ReviewColumns>
      <UndoBar held={undoable.held} onUndo={() => undoable.undo()} />
      <ShortcutLegend
        items={[
          [['Space'], t('console.audio.legend.play')],
          [['1–9'], t('console.audio.legend.take')],
          [['A'], t('console.audio.legend.approve')],
          [['N'], t('console.audio.legend.newTake')],
          [['J', 'K'], t('console.audio.legend.move')],
          [['U'], t('console.undo.legend')],
        ]}
      />
      {dialog && entry ? (
        <ReasonDialog
          title={t('console.audio.requestTitle', { ownerId: entry.ownerId })}
          body={t('console.audio.requestBody')}
          confirmLabel={t('console.audio.requestConfirm')}
          busy={busy}
          onConfirm={(reason) => requestTake(reason)}
          onCancel={() => setDialog(false)}
        />
      ) : null}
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
    player: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[5],
      paddingVertical: 18,
      paddingHorizontal: t.space[5],
      borderRadius: t.radius.m,
      backgroundColor: t.color.surfaceSunken,
    },
    playButton: {
      width: 64,
      height: 64,
      flexShrink: 0,
      borderRadius: t.radius.pill,
      backgroundColor: t.color.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pressed: { transform: [{ translateY: 3 }] },
    tipAnchor: { position: 'relative', flexShrink: 0 },
    playback: { fontFamily: f.semibold, fontSize: 13, lineHeight: 18, color: t.color.text },
    takesBlock: { gap: 10 },
    small: { fontFamily: f.semibold, fontSize: 13, lineHeight: 18 },
    takes: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    take: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 140,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minHeight: 52,
      paddingHorizontal: 14,
      borderRadius: t.radius.m,
      borderWidth: 1,
      borderColor: t.color.borderStrong,
      backgroundColor: t.color.surface,
    },
    takeCurrent: {
      borderWidth: 2,
      paddingHorizontal: 13,
      borderColor: t.color.primary,
      backgroundColor: t.color.primarySubtle,
    },
    takeName: { fontFamily: f.semibold, fontSize: 15, lineHeight: 20, flexShrink: 0 },
    takeEnd: { marginStart: 'auto' },
    takeChosen: { fontFamily: f.semibold, fontSize: 13, lineHeight: 18 },
    flags: { flexDirection: 'row', flexWrap: 'wrap', rowGap: t.space[2], columnGap: t.space[5] },
    problems: { gap: t.space[2], flexShrink: 1 },
    problem: { flexShrink: 1 },
    flag: { flexDirection: 'row', alignItems: 'center', gap: t.space[2] },
    flagText: { fontFamily: f.regular, fontSize: 15, lineHeight: 20 },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: t.space[3],
      borderTopWidth: 1,
      borderTopColor: t.color.border,
      paddingTop: 22,
    },
    links: {
      marginStart: 'auto',
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: t.space[5],
    },
    queueText: { fontFamily: f.target, fontSize: 16, lineHeight: 22 },
  });
};
