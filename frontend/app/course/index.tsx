// The course screen (T059; FR-005). Units appear in course order, each with its lessons. For a
// new learner only the first lesson is unlocked; completing a lesson unlocks the next, and
// completed lessons can be replayed. The outline comes from the signed course-config.json of the
// installed packs; lessons that are not on the device yet are shown as not downloaded.
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useDb } from '../../src/db/context.tsx';
import { useT } from '../../src/i18n/index.ts';
import { useContentEnv } from '../../src/packs/context.tsx';
import { loadInstalledCourses, type InstalledCourse } from '../../src/packs/installed.ts';
import { isUnlocked, readProgress, type Progress } from '../../src/sync/local-progress.ts';
import { Button } from '../../src/ui/Button.tsx';
import { StatusBadge, type Status } from '../../src/ui/StatusBadge.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { color, minTouchTarget, radius, space } from '../../src/ui/tokens.ts';

type Loaded = { courses: InstalledCourse[]; progress: Progress };

function LessonRow({
  number,
  status,
  installed,
  onOpen,
  lessonId,
}: {
  number: number;
  status: Status;
  installed: boolean;
  onOpen: () => void;
  lessonId: string;
}) {
  const t = useT();
  const open = installed && status !== 'locked';
  const statusText = installed ? t(`ui.status.${status}`) : t('course.notDownloaded');
  return (
    <Pressable
      testID={`lesson-${lessonId}`}
      accessibilityRole="button"
      accessibilityLabel={t('course.lessonA11y', { order: number, status: statusText })}
      accessibilityState={{ disabled: !open }}
      disabled={!open}
      onPress={onOpen}
      style={[styles.lesson, !open && styles.lessonClosed]}
    >
      <Text variant="bodyStrong">{t('course.lessonTitle', { order: number })}</Text>
      {installed ? (
        <StatusBadge status={status} />
      ) : (
        <Text color="textMuted">{t('course.notDownloaded')}</Text>
      )}
    </Pressable>
  );
}

export function CourseScreen() {
  const t = useT();
  const db = useDb();
  const { store, trustedKeys, prepare } = useContentEnv();
  const router = useRouter();
  const [loaded, setLoaded] = useState<Loaded>();

  useFocusEffect(
    useCallback(() => {
      let live = true;
      (async () => {
        await prepare(db, store);
        const [courses, progress] = await Promise.all([
          loadInstalledCourses({ db, source: store, trustedKeys }),
          readProgress(db),
        ]);
        if (live) setLoaded({ courses, progress });
      })().catch(
        () =>
          live &&
          setLoaded({ courses: [], progress: { completed: new Set(), unlocked: new Set() } }),
      );
      return () => {
        live = false;
      };
    }, [db, store, trustedKeys, prepare]),
  );

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.header}>
        <Text variant="display" accessibilityRole="header">
          {t('course.title')}
        </Text>
        <Button
          label={t('course.settings')}
          variant="secondary"
          onPress={() => router.push('/settings')}
        />
      </View>
      {!loaded ? (
        <ActivityIndicator accessibilityLabel={t('common.loading')} color={color.primary} />
      ) : loaded.courses.length === 0 ? (
        <View accessible style={styles.empty}>
          <Text variant="title">{t('course.empty.title')}</Text>
          <Text color="textMuted">{t('course.empty.body')}</Text>
        </View>
      ) : (
        loaded.courses.map((course) => {
          let number = 0;
          return [...course.outline.units]
            .sort((a, b) => a.order - b.order)
            .map((unit) => (
              <View
                key={`${course.courseId}/${unit.unitId}`}
                style={styles.unit}
                testID={`unit-${unit.unitId}`}
              >
                <Text variant="title" accessibilityRole="header">
                  {t('course.unitHeading', { order: unit.order })}
                </Text>
                {unit.lessons.map((lessonId) => {
                  number += 1;
                  const status: Status = loaded.progress.completed.has(lessonId)
                    ? 'completed'
                    : isUnlocked(course.outline, loaded.progress, lessonId)
                      ? 'unlocked'
                      : 'locked';
                  return (
                    <LessonRow
                      key={lessonId}
                      lessonId={lessonId}
                      number={number}
                      status={status}
                      installed={course.lessons.has(lessonId)}
                      onOpen={() =>
                        router.push({ pathname: '/lesson/[lessonId]', params: { lessonId } })
                      }
                    />
                  );
                })}
              </View>
            ));
        })
      )}
    </ScrollView>
  );
}

export default function CourseRoute() {
  return <CourseScreen />;
}

const styles = StyleSheet.create({
  page: { padding: space.xl, gap: space.xl, backgroundColor: color.background, flexGrow: 1 },
  header: { gap: space.md },
  empty: { gap: space.sm },
  unit: { gap: space.sm },
  lesson: {
    minHeight: minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.background,
  },
  lessonClosed: { backgroundColor: color.surface, borderStyle: 'dashed' },
});
