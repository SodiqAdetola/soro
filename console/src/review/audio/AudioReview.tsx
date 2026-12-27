// The audio review screen, pass 2 (spec 002 T055; US2; FR-020 to FR-024; contracts/console-ui.md).
// A unit's clips, each beside its approved text with the voice that made it and any flags.
// Space plays and pauses, ←/→ move to the next or previous clip and play it, 1–9 play a take,
// p plays every clip in order and Esc stops. Approving a clip with several takes approves the
// chosen take and requests changes on the others; r requests a new take with a reason. A clip that
// cannot be played cannot be approved. Playback is said in words, never by sound alone.
import { Button, InfoCard, Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { createClipPlayer, type AudioLike, type PlayerState } from '../../audio/player.ts';
import { Waveform } from '../../audio/waveform.tsx';
import { useAuth } from '../../auth/AuthProvider.tsx';
import type { Issue } from '../../gateway/bridge.ts';
import type { AudioReviewEntry, Take } from '../../gateway/types.ts';
import { useConsoleT } from '../../i18n/index.ts';
import { Kbd } from '../../ui/Kbd.tsx';
import { useAnnounce } from '../../ui/LiveRegion.tsx';
import { Empty, ErrorState, Loading, useIssueText } from '../../ui/states.tsx';
import { useReviewKeys, type ReviewAction } from '../keyboard.ts';
import { StateChip } from '../StateChip.tsx';
import { ReasonDialog } from '../text/dialogs.tsx';

export type AudioDeps = {
  createAudio?: () => AudioLike;
  createObjectURL?: (b: Blob) => string;
  revokeObjectURL?: (u: string) => void;
  decode?: (b: Blob) => Promise<Float32Array | undefined>;
};

export function AudioReview({
  courseId,
  unitId,
  audio = {},
}: {
  courseId: string;
  unitId: string;
  audio?: AudioDeps;
}) {
  const t = useConsoleT();
  const auth = useAuth();
  const announce = useAnnounce();
  const issueText = useIssueText();
  const styles = useStyles(makeStyles);

  const [entries, setEntries] = useState<AudioReviewEntry[]>();
  const [loadErrors, setLoadErrors] = useState<Issue[]>();
  const [index, setIndex] = useState(0);
  const [takeAt, setTakeAt] = useState(0);
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());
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
      if (!decided.has(entries[at]!.ownerId + entries[at]!.text.itemId)) return moveTo(at, play);
    }
  };
  const keyOf = (e: AudioReviewEntry) => e.ownerId + e.text.itemId;

  const afterDecision = (message: string) => {
    if (!entry || !entries) return;
    const now = new Set(decided).add(keyOf(entry));
    setDecided(now);
    clips.stop();
    announce(message);
    const next = entries.findIndex((e, i) => i > index && !now.has(keyOf(e)));
    const wrap = entries.findIndex((e) => !now.has(keyOf(e)));
    if (next >= 0 || wrap >= 0) {
      setIndex(next >= 0 ? next : wrap);
      setTakeAt(0);
    }
    setFocusTick((n) => n + 1);
  };

  const approve = async () => {
    if (!entry || !take || busy || decided.has(keyOf(entry)) || unplayable.has(take.clipUrl))
      return;
    setBusy(true);
    const r =
      entry.takes.length > 1
        ? await auth.review.chooseTake(courseId, take.itemId, take.version)
        : await auth.review.decide({
            courseId,
            target: { item: take.itemId },
            version: take.version,
            pass: 'audio',
            decision: 'approve',
          });
    setBusy(false);
    if (r.outcome.ok) return afterDecision(t('console.audio.approved', { ownerId: entry.ownerId }));
    if (r.status === 401) return;
    setNotice(issueText(r.outcome.errors[0]));
    if (r.outcome.errors[0]?.code === 'CONFLICT') await load();
  };

  const requestTake = async (reason: string) => {
    if (!entry || !take) return;
    setBusy(true);
    const r = await auth.review.decide({
      courseId,
      target: { item: take.itemId },
      version: take.version,
      pass: 'audio',
      decision: 'requestChanges',
      note: reason,
    });
    setBusy(false);
    setDialog(false);
    if (r.outcome.ok)
      return afterDecision(t('console.audio.requested', { ownerId: entry.ownerId }));
    if (r.status === 401) return;
    setNotice(issueText(r.outcome.errors[0]));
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
        return void approve();
      case 'reject':
        if (entry && !decided.has(keyOf(entry))) {
          clips.stop();
          setDialog(true);
        }
        return;
    }
  };
  useReviewKeys('audio', onAction, !!entries?.length);

  if (loadErrors?.[0]?.code === 'NO_TTS_PROVIDER')
    return <Empty message={t('console.audio.noAudio')} />;
  if (loadErrors) return <ErrorState errors={loadErrors} onRetry={() => void load()} />;
  if (!entries) return <Loading />;
  if (!entries.length) return <Empty />;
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

  return (
    <View style={styles.split}>
      <View role="list" aria-label={t('console.audio.listLabel')} style={styles.list}>
        {entries.map((e, i) => (
          <Pressable
            role="listitem"
            key={keyOf(e)}
            onPress={() => moveTo(i, false)}
            style={[styles.listRow, i === index && styles.listRowCurrent]}
            aria-current={i === index ? 'true' : undefined}
          >
            <Text variant="bodyS">{t('console.audio.entryLabel', { ownerId: e.ownerId })}</Text>
            <Text variant="label" color="textMuted">
              {decided.has(keyOf(e))
                ? t('console.text.status.decided')
                : t('console.text.status.in_review')}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.detail}>
        <Text variant="title" role="heading">
          {t('console.audio.title', { unitId })}
        </Text>
        {auth.state.kind === 'signedIn' && auth.state.session.isMaintainer ? (
          <Link
            href={`/owner/c/${encodeURIComponent(courseId)}/u/${encodeURIComponent(unitId)}/draft?run=redo`}
            style={styles.link}
          >
            <Text color="link">{t('console.draft.voiceRequested')}</Text>
          </Link>
        ) : null}
        {allDone ? (
          <View role="status">
            <InfoCard title={t('console.audio.allDone')} />
          </View>
        ) : null}
        {notice ? (
          <View role="status">
            <Text>{notice}</Text>
          </View>
        ) : null}
        <View role="status" aria-live="polite" testID="playback">
          <Text variant="bodyStrong">
            {playingAll
              ? t('console.audio.playingAllState', {
                  all: t('console.audio.playingAll', playingAll),
                  state: playback,
                })
              : playback}
          </Text>
        </View>
        {entry && take ? (
          <View
            ref={region as never}
            role="region"
            aria-label={t('console.audio.entryLabel', { ownerId: entry.ownerId })}
            tabIndex={-1}
            style={styles.entry}
          >
            <Text variant="label" color="textMuted">
              {t('console.audio.position', { n: index + 1, total: entries.length })}
            </Text>
            <Text variant="label">{t('console.audio.text')}</Text>
            <Text
              variant="targetBody"
              {...({ lang: entry.text.lang, dir: entry.text.writingDirection } as object)}
            >
              {entry.text.text}
            </Text>
            <Text>{t('console.audio.voice', { voiceName: take.voiceName })}</Text>
            {entry.flags.length ? (
              <Text color="incorrect">
                {t('console.audio.flags', { flags: entry.flags.join(', ') })}
              </Text>
            ) : null}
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
                >
                  <Kbd keys={String(i + 1)} />
                  <Text>{takeLabel(tk)}</Text>
                  <StateChip status={tk.status} />
                </Pressable>
              ))}
            </View>
            <Waveform
              take={take}
              fetchMedia={(u) => auth.review.media(u)}
              {...(audio.decode ? { decode: audio.decode } : {})}
            />
            {cantPlay ? (
              <View role="alert">
                <Text color="incorrect">{t('console.audio.cantPlay')}</Text>
              </View>
            ) : null}
            <View style={styles.actions}>
              <View style={styles.action}>
                <Button
                  label={
                    player.kind === 'playing' ? t('console.audio.pause') : t('console.audio.play')
                  }
                  variant="secondary"
                  onPress={() => clips.toggle(take.clipUrl)}
                />
                <Kbd keys="Space" />
              </View>
              <View style={styles.action}>
                <Button
                  label={playingAll ? t('console.audio.stop') : t('console.audio.playAll')}
                  variant="secondary"
                  onPress={playAll}
                />
                <Kbd keys="p" />
              </View>
              <View style={styles.action}>
                <Button
                  label={t('console.audio.approve')}
                  disabled={busy || cantPlay || decided.has(keyOf(entry))}
                  onPress={() => void approve()}
                />
                <Kbd keys="a" />
              </View>
              <View style={styles.action}>
                <Button
                  label={t('console.audio.requestTake')}
                  variant="secondary"
                  disabled={busy || decided.has(keyOf(entry))}
                  onPress={() => setDialog(true)}
                />
                <Kbd keys="r" />
              </View>
            </View>
          </View>
        ) : null}
        {dialog && entry ? (
          <ReasonDialog
            title={t('console.audio.requestTitle', { ownerId: entry.ownerId })}
            body={t('console.audio.requestBody')}
            confirmLabel={t('console.audio.requestConfirm')}
            busy={busy}
            onConfirm={(reason) => void requestTake(reason)}
            onCancel={() => setDialog(false)}
          />
        ) : null}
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
    takes: { flexDirection: 'row', gap: t.space[2], flexWrap: 'wrap' },
    take: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[2],
      paddingVertical: t.space[1],
      paddingHorizontal: t.space[2],
      minHeight: 24,
      borderWidth: 2,
      borderColor: t.color.borderStrong,
      borderRadius: t.radius.m,
      backgroundColor: t.color.surface,
    },
    takeCurrent: { borderColor: t.color.primary, backgroundColor: t.color.primarySubtle },
    actions: { flexDirection: 'row', gap: t.space[3], alignItems: 'center', flexWrap: 'wrap' },
    link: { minHeight: 24, justifyContent: 'center' },
    action: { flexDirection: 'row', gap: t.space[1], alignItems: 'center' },
  });
