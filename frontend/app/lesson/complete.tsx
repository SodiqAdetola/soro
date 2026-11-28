// The lesson completion screen (T063; FR-005, FR-053). It records the completion and unlocks the
// next lesson in SQLite (grow-only, so replaying is safe), then shows a brief celebration. The
// motion is skipped when the OS reduce-motion setting is on.
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';
import { useDb } from '../../src/db/context.tsx';
import { useT } from '../../src/i18n/index.ts';
import { useContentEnv } from '../../src/packs/context.tsx';
import { isLessonInstalled, loadInstalledLesson } from '../../src/packs/installed.ts';
import { nextLessonId, recordCompletion } from '../../src/sync/local-progress.ts';
import { Button } from '../../src/ui/Button.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { color, motion, space } from '../../src/ui/tokens.ts';

/** Decorative; the heading below carries the meaning. */
const CHECK_ICON = '\u2713';

type Done = { count: number; next?: string; nextInstalled: boolean };

function Celebration() {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live || reduce) return;
      scale.setValue(0.6);
      opacity.setValue(0);
      Animated.parallel([
        Animated.spring(scale, { toValue: 1, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: motion.slow, useNativeDriver: true }),
      ]).start();
    });
    return () => {
      live = false;
    };
  }, [scale, opacity]);
  return (
    <Animated.View
      testID="celebration"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.badge, { opacity, transform: [{ scale }] }]}
    >
      <Text variant="display" color="onPrimary">
        {CHECK_ICON}
      </Text>
    </Animated.View>
  );
}

export function LessonComplete({ lessonId }: { lessonId: string }) {
  const t = useT();
  const db = useDb();
  const { store, trustedKeys } = useContentEnv();
  const router = useRouter();
  const [done, setDone] = useState<Done>();

  useEffect(() => {
    let live = true;
    (async () => {
      const found = await loadInstalledLesson({ db, source: store, trustedKeys }, lessonId);
      if (!found) return live && setDone({ count: 0, nextInstalled: false });
      const { outline } = found.course;
      await recordCompletion(db, outline, lessonId);
      const next = nextLessonId(outline, lessonId);
      const nextInstalled = !!next && (await isLessonInstalled(db, next));
      if (live) {
        setDone({
          count: found.lesson.pack.lesson.lesson.exerciseIds.length,
          next,
          nextInstalled,
        });
      }
    })().catch(() => live && setDone({ count: 0, nextInstalled: false }));
    return () => {
      live = false;
    };
  }, [db, store, trustedKeys, lessonId]);

  return (
    <View style={styles.screen}>
      <Celebration />
      <Text variant="display" accessibilityRole="header">
        {t('lesson.complete.title')}
      </Text>
      {done && (
        <View style={styles.text} accessible>
          {done.count > 0 && <Text>{t('lesson.complete.body', { count: done.count })}</Text>}
          <Text color="textMuted">
            {done.next ? t('lesson.complete.nextUnlocked') : t('lesson.complete.courseDone')}
          </Text>
        </View>
      )}
      <View style={styles.actions}>
        {done?.next && done.nextInstalled && (
          <Button
            label={t('lesson.complete.next')}
            onPress={() =>
              router.replace({ pathname: '/lesson/[lessonId]', params: { lessonId: done.next! } })
            }
          />
        )}
        <Button
          label={t('lesson.complete.replay')}
          variant="secondary"
          onPress={() => router.replace({ pathname: '/lesson/[lessonId]', params: { lessonId } })}
        />
        <Button
          label={t('lesson.complete.toCourse')}
          variant="secondary"
          onPress={() => router.replace('/course')}
        />
      </View>
    </View>
  );
}

export default function LessonCompleteRoute() {
  const { lessonId } = useLocalSearchParams<{ lessonId: string }>();
  return <LessonComplete lessonId={String(lessonId)} />;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: space.xl,
    gap: space.lg,
    backgroundColor: color.background,
  },
  badge: {
    width: 120,
    height: 120,
    borderRadius: 60,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.success,
  },
  text: { gap: space.sm, alignItems: 'center' },
  actions: { alignSelf: 'stretch', gap: space.md },
});
