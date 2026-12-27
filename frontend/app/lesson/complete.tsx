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
import {
  isLessonInstalled,
  loadInstalledLesson,
  type InstalledCourse,
} from '../../src/packs/installed.ts';
import { courseScore } from '../../src/progress/score.ts';
import { nextLessonId, readProgress, recordCompletion } from '../../src/sync/local-progress.ts';
import { InfoCard } from '../../src/ui/InfoCard.tsx';
import { ScoreChip } from '../../src/ui/ScoreChip.tsx';
import type { Db } from '../../src/db/index.ts';
import type { CefrLevel } from '@soro/content-schema';
import { Button } from '../../src/ui/Button.tsx';
import { Icon } from '../../src/ui/Icon.tsx';
import { Screen } from '../../src/ui/Screen.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { useStyles, useTheme, type Theme } from '../../src/ui/theme.tsx';

type Done = { count: number; next?: string; nextInstalled: boolean; review?: boolean };
/** The milestone card after a section review node (T285; FR-101). */
type Milestone = { level: CefrLevel; goals: string[]; score?: { score: number; band: string } };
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
  const [milestone, setMilestone] = useState<Milestone>();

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
        if (kind === 'sectionReview') {
          const m = await milestoneDue(db, found.course, found.lesson.pack.lesson.lesson.sectionId);
          if (live && m) setMilestone(m);
        }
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
            {milestone && done.next ? null : (
              <Text color="textMuted" style={styles.centred}>
                {done.next ? t('lesson.complete.nextUnlocked') : t('lesson.complete.courseDone')}
              </Text>
            )}
          </View>
        )}
      </View>
      <View style={styles.actions}>
        {milestone ? (
          <MilestoneCard milestone={milestone} onContinue={() => setMilestone(undefined)} />
        ) : null}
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

/** The card is due once per section, when its section review node is first completed: its
 * units' can-do goals (withdrawn ones hidden) and the score (FR-101). Recorded in
 * `milestones_seen`, device-only. */
async function milestoneDue(
  db: Db,
  course: InstalledCourse,
  sectionId: string | undefined,
): Promise<Milestone | undefined> {
  const section = course.outline.sections.find((s) => s.sectionId === sectionId);
  if (!section) return undefined;
  const seen = await db.getFirstAsync(
    'SELECT 1 FROM milestones_seen WHERE course_id = ? AND section_id = ?',
    course.courseId,
    section.sectionId,
  );
  if (seen) return undefined;
  await db.runAsync(
    'INSERT INTO milestones_seen (course_id, section_id, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
    course.courseId,
    section.sectionId,
    new Date().toISOString(),
  );
  const goals = [...section.units]
    .sort((a, b) => a.order - b.order)
    .filter((u) => !course.withdrawn.has(u.canDo.itemId))
    .map((u) => u.canDo.text);
  const score = courseScore(course.outline, (await readProgress(db)).completed);
  return {
    level: section.cefrLevel,
    goals,
    ...(score ? { score: { score: score.score, band: score.band } } : {}),
  };
}

function MilestoneCard({
  milestone,
  onContinue,
}: {
  milestone: Milestone;
  onContinue: () => void;
}) {
  const t = useT();
  return (
    <InfoCard title={t(`course.levelName.${milestone.level}`)} testID="milestone">
      <Text variant="label" color="accentText">
        {t('course.milestone.eyebrow')}
      </Text>
      <Text color="textMuted">{t('course.milestone.canNow')}</Text>
      {milestone.goals.map((g, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <Icon name="check" color="correct" />
          <Text style={{ flex: 1 }}>{g}</Text>
        </View>
      ))}
      {milestone.score ? (
        <ScoreChip
          score={milestone.score.score}
          band={milestone.score.band}
          testID="milestone-score"
        />
      ) : null}
      <Button label={t('course.milestone.continue')} onPress={onContinue} />
    </InfoCard>
  );
}
