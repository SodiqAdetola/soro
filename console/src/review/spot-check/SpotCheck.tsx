// A unit's spot check (spec 002 T075; US5; FR-025, FR-026): everything the check covers, as
// stored, with what was added or corrected since the last check marked in words; clips play from
// the bridge. The result and an optional note are recorded as the signed-in reviewer.
import { Button, Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { createClipPlayer } from '../../audio/player.ts';
import { useAuth } from '../../auth/AuthProvider.tsx';
import type { Result } from '../../gateway/bridge.ts';
import type { SpotCheckStatus } from '../../gateway/types.ts';
import { StepDone } from '../../ui/StepDone.tsx';
import { useConsoleT } from '../../i18n/index.ts';
import { useAnnounce } from '../../ui/LiveRegion.tsx';
import { ErrorState, Loading, useIssueText } from '../../ui/states.tsx';
import type { AudioDeps } from '../audio/AudioReview.tsx';

export function SpotCheck({
  courseId,
  unitId,
  audio = {},
}: {
  courseId: string;
  unitId: string;
  audio?: AudioDeps;
}) {
  const t = useConsoleT();
  const { review } = useAuth();
  const announce = useAnnounce();
  const issueText = useIssueText();
  const styles = useStyles(makeStyles);
  const [status, setStatus] = useState<Result<SpotCheckStatus>>();
  const [result, setResult] = useState<'passed' | 'problemsFixed'>();
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const player = useMemo(
    () =>
      createClipPlayer({
        fetchClip: (url) => review.media(url),
        onChange: () => {},
        ...(audio.createAudio ? { createAudio: audio.createAudio } : {}),
        ...(audio.createObjectURL ? { createObjectURL: audio.createObjectURL } : {}),
      }),
    [review, audio.createAudio, audio.createObjectURL],
  );
  useEffect(() => () => player.dispose(), [player]);
  /** Recorded in this visit: the step's completion state shows above. */
  const [recorded, setRecorded] = useState(false);
  const load = useCallback(
    () => void review.spotCheckStatus(courseId, unitId).then(setStatus),
    [review, courseId, unitId],
  );
  useEffect(load, [load]);

  if (!status) return <Loading />;
  if (!status.outcome.ok || !status.outcome.data)
    return <ErrorState errors={status.outcome.errors} onRetry={load} />;
  const s = status.outcome.data;
  const marks = (id: string) => (
    <>
      {s.addedSince.includes(id) ? (
        <Text variant="label" color="accentText">
          {t('console.spot.added')}
        </Text>
      ) : null}
      {s.correctedSince.includes(id) ? (
        <Text variant="label" color="accentText">
          {t('console.spot.corrected')}
        </Text>
      ) : null}
    </>
  );
  const record = async () => {
    if (!result) return;
    setBusy(true);
    const r = await review.recordSpotCheck(courseId, unitId, result, note.trim() || undefined);
    setBusy(false);
    if (!r.outcome.ok) return setMessage(issueText(r.outcome.errors[0]));
    // Said once, in the live region, only after the bridge recorded it.
    announce(t('console.spot.recorded', { unitId }));
    setMessage(undefined);
    setRecorded(true);
    load();
  };

  return (
    <View style={styles.page}>
      <Text variant="title" role="heading">
        {t('console.spot.title', { unitId })}
      </Text>
      {recorded ? (
        <StepDone courseId={courseId} unitId={unitId} finished={{ screen: 'spot' }} />
      ) : null}
      <Text color="textMuted">{t('console.spot.intro')}</Text>
      <Text>
        {s.last
          ? t('console.spot.last', {
              at: s.last.at.slice(0, 10),
              reviewerId: s.last.reviewerId,
              result: t(`console.spot.result.${s.last.result}`),
            })
          : t('console.spot.never')}
      </Text>
      <View role="region" aria-label={t('console.spot.items')} style={styles.section}>
        <Text variant="bodyStrong" role="heading" aria-level={2}>
          {t('console.spot.items')}
        </Text>
        {s.content.learningItems.map((li) => (
          <View key={li.learningItemId} style={styles.row} testID={`spot-${li.learningItemId}`}>
            <Text>
              {t('console.spot.itemRow', { forms: li.forms.join(', '), meaning: li.meaning })}
            </Text>
            {marks(li.learningItemId)}
          </View>
        ))}
      </View>
      <View role="region" aria-label={t('console.spot.sentences')} style={styles.section}>
        <Text variant="bodyStrong" role="heading" aria-level={2}>
          {t('console.spot.sentences')}
        </Text>
        {s.content.sentences.map((x) => (
          <View key={x.sentenceId} style={styles.row} testID={`spot-${x.sentenceId}`}>
            <Text>{t('console.spot.itemRow', { forms: x.text, meaning: x.translation })}</Text>
            {marks(x.sentenceId)}
          </View>
        ))}
      </View>
      <View role="region" aria-label={t('console.spot.clips')} style={styles.section}>
        <Text variant="bodyStrong" role="heading" aria-level={2}>
          {t('console.spot.clips')}
        </Text>
        {s.content.clips.map((c) => (
          <View key={c.itemId} style={styles.row} testID={`spot-${c.itemId}`}>
            <Button
              variant="secondary"
              label={t('console.spot.play', { text: c.text })}
              onPress={() =>
                player.play(`/local/v1/media/clip/${encodeURIComponent(c.itemId)}/${c.version}`)
              }
            />
            {marks(c.itemId)}
          </View>
        ))}
      </View>
      {s.sameAsApprover ? (
        <View role="note">
          <Text color="accentText">{t('console.spot.sameAsApprover')}</Text>
        </View>
      ) : null}
      <View role="radiogroup" aria-label={t('console.spot.resultLabel')} style={styles.row}>
        {(['passed', 'problemsFixed'] as const).map((r) => (
          <Pressable
            key={r}
            role="radio"
            aria-checked={result === r}
            onPress={() => setResult(r)}
            style={[styles.choice, result === r && styles.chosen]}
          >
            <Text>{t(`console.spot.result.${r}`)}</Text>
          </Pressable>
        ))}
      </View>
      <Text variant="label">{t('console.spot.note')}</Text>
      <textarea
        aria-label={t('console.spot.note')}
        value={note}
        maxLength={500}
        rows={2}
        onChange={(e) => setNote(e.target.value)}
        style={styles.textarea as never}
      />
      <View style={styles.row}>
        <Button
          label={busy ? t('console.spot.recording') : t('console.spot.record')}
          disabled={!result || busy}
          onPress={() => void record()}
        />
      </View>
      {message ? (
        <View role="alert">
          <Text>{message}</Text>
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: { gap: t.space[4] },
    section: { gap: t.space[2] },
    row: { flexDirection: 'row', gap: t.space[3], alignItems: 'center', flexWrap: 'wrap' },
    choice: {
      padding: t.space[2],
      minHeight: 24,
      borderWidth: 2,
      borderColor: t.color.borderStrong,
      borderRadius: t.radius.m,
    },
    chosen: { borderColor: t.color.primary, backgroundColor: t.color.primarySubtle },
    textarea: {
      ...t.type.body,
      padding: t.space[3],
      borderRadius: t.radius.m,
      borderWidth: 2,
      borderColor: t.color.borderStrong,
      backgroundColor: t.color.surfaceSunken,
      color: t.color.text,
    },
  });
