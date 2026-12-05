// The lesson completion screen (T063; FR-005, FR-053). It records the completion and unlocks the
// next lesson in SQLite (grow-only, so replaying is safe), then shows a brief celebration. The
// motion is skipped when the OS reduce-motion setting is on. Layout follows docs/design/
// screens.md 6 (T222): a medallion, `display-xl` title, and the actions at the bottom. An
// anonymous learner may also see the account invitation here, never mid-lesson (T096, FR-042).
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import { useDb } from '../../src/db/context.tsx';
import { useT } from '../../src/i18n/index.ts';
import { readIdentity } from '../../src/identity/bootstrap.ts';
import { Invitation } from '../../src/identity/Invitation.tsx';
import { inviteAfterCompletion } from '../../src/identity/invitation-schedule.ts';
import { useContentEnv } from '../../src/packs/context.tsx';
import { isLessonInstalled, loadInstalledLesson } from '../../src/packs/installed.ts';
import { nextLessonId, recordCompletion } from '../../src/sync/local-progress.ts';
import { Button } from '../../src/ui/Button.tsx';
import { Icon } from '../../src/ui/Icon.tsx';
import { Screen } from '../../src/ui/Screen.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { useStyles, useTheme, type Theme } from '../../src/ui/theme.tsx';

type Done = { count: number; next?: string; nextInstalled: boolean; review?: boolean };
type Invite = { ageBand: '13-17' | 'adult' | null; reinstallSafe: boolean };

/** The medallion: a `brand-field` disc with a `celebrate` centre and a check. Decorative; the
 * heading below carries the meaning. It eases in over `motion-celebrate`, with no bounce
 * (docs/design/README.md "Motion"). */
function Celebration() {
  const styles = useStyles(makeStyles);
  const theme = useTheme();
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live || reduce) return;
      scale.setValue(0.6);
      opacity.setValue(0);
      const timing = { duration: theme.motion.celebrate, easing: Easing.out(Easing.cubic) };
      Animated.parallel([
        Animated.timing(scale, { toValue: 1, ...timing, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, ...timing, useNativeDriver: true }),
      ]).start();
    });
    return () => {
      live = false;
    };
  }, [scale, opacity, theme.motion.celebrate]);
  return (
    <Animated.View
      testID="celebration"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.medallion, { opacity, transform: [{ scale }] }]}
    >
      <View style={styles.centre}>
        <Icon name="check" size={48} color="onCelebrate" />
      </View>
    </Animated.View>
  );
}

/** `answered`: the exercises the learner answered in this attempt; skipped ones are not counted
 * (decided 2026-11-29). Without it, no count is shown. */
export function LessonComplete({ lessonId, answered }: { lessonId: string; answered?: number }) {
  const t = useT();
  const db = useDb();
  const { store, trustedKeys } = useContentEnv();
  const router = useRouter();
  const styles = useStyles(makeStyles);
  const [done, setDone] = useState<Done>();
  const [invite, setInvite] = useState<Invite>();

  useEffect(() => {
    let live = true;
    (async () => {
      const found = await loadInstalledLesson({ db, source: store, trustedKeys }, lessonId);
      if (!found) return live && setDone({ count: 0, nextInstalled: false });
      const { outline } = found.course;
      await recordCompletion(db, outline, lessonId);
      const next = nextLessonId(outline, lessonId);
      const nextInstalled = !!next && (await isLessonInstalled(db, next));
      const identity = await readIdentity(db);
      if (await inviteAfterCompletion(db, outline, identity).catch(() => false)) {
        if (live) setInvite({ ageBand: identity!.ageBand, reinstallSafe: identity!.reinstallSafe });
      }
      if (live) {
        const kind = found.lesson.pack.lesson.lesson.kind;
        setDone({
          count: answered ?? 0,
          next,
          nextInstalled,
          review: kind === 'review' || kind === 'sectionReview',
        });
      }
    })().catch(() => live && setDone({ count: 0, nextInstalled: false }));
    return () => {
      live = false;
    };
  }, [db, store, trustedKeys, lessonId, answered]);

  return (
    <Screen testID="complete-screen">
      <View style={styles.hero}>
        <Celebration />
        <Text variant="displayXl" accessibilityRole="header" style={styles.centred}>
          {done?.review ? t('lesson.complete.reviewTitle') : t('lesson.complete.title')}
        </Text>
        {done && (
          <View style={styles.text} accessible>
            {done.count > 0 && (
              <Text style={styles.centred}>{t('lesson.complete.body', { count: done.count })}</Text>
            )}
            <Text color="textMuted" style={styles.centred}>
              {done.next ? t('lesson.complete.nextUnlocked') : t('lesson.complete.courseDone')}
            </Text>
          </View>
        )}
      </View>
      <View style={styles.actions}>
        {invite && (
          <Invitation
            ageBand={invite.ageBand}
            reinstallSafe={invite.reinstallSafe}
            onCreate={() => router.push({ pathname: '/account/email', params: { mode: 'create' } })}
            onDismiss={() => setInvite(undefined)}
          />
        )}
        {done?.next && done.nextInstalled && (
          <Button
            label={t('lesson.complete.next')}
            block
            onPress={() =>
              router.replace({ pathname: '/lesson/[lessonId]', params: { lessonId: done.next! } })
            }
          />
        )}
        <Button
          label={t('lesson.complete.replay')}
          variant="secondary"
          block
          onPress={() => router.replace({ pathname: '/lesson/[lessonId]', params: { lessonId } })}
        />
        <Button
          label={t('lesson.complete.toCourse')}
          variant="ghost"
          block
          onPress={() => router.dismissTo('/course')}
        />
      </View>
    </Screen>
  );
}

export default function LessonCompleteRoute() {
  const { lessonId, answered } = useLocalSearchParams<{ lessonId: string; answered?: string }>();
  const n = Number(answered);
  return (
    <LessonComplete
      lessonId={String(lessonId)}
      {...(answered !== undefined && Number.isInteger(n) && n >= 0 ? { answered: n } : {})}
    />
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    hero: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: t.space[5],
      gap: t.space[6],
    },
    medallion: {
      width: 160,
      height: 160,
      borderRadius: t.radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.color.brandField,
      borderWidth: t.space[1],
      borderStyle: 'dotted',
      borderColor: t.color.brandPattern,
    },
    centre: {
      width: 96,
      height: 96,
      borderRadius: t.radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.color.celebrate,
    },
    text: { gap: t.space[2], alignItems: 'center' },
    centred: { textAlign: 'center' },
    actions: { paddingHorizontal: t.space[5], paddingBottom: t.space[4], gap: t.space[3] },
  });
