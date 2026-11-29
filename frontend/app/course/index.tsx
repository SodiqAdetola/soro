// The course screen (T059, T222; FR-005). Units appear in course order, each with its lessons. For a
// new learner only the first lesson is unlocked; completing a lesson unlocks the next, and
// completed lessons can be replayed. The outline comes from the signed course-config.json of the
// installed packs; lessons that are not on the device yet are shown as not downloaded.
// Layout follows docs/design/screens.md 1 (course path): a unit card on `brand-field`, then the
// lessons as nodes on a winding path. The tab bar, course switcher and downloads button come
// with the features that need them.
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useDb } from '../../src/db/context.tsx';
import { useT } from '../../src/i18n/index.ts';
import { useContentEnv } from '../../src/packs/context.tsx';
import { loadInstalledCourses, type InstalledCourse } from '../../src/packs/installed.ts';
import { isUnlocked, readProgress, type Progress } from '../../src/sync/local-progress.ts';
import { IconButton } from '../../src/ui/IconButton.tsx';
import { LessonNode, type NodeState } from '../../src/ui/LessonNode.tsx';
import { Screen } from '../../src/ui/Screen.tsx';
import type { Status } from '../../src/ui/StatusBadge.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { useStyles, useTheme, type Theme } from '../../src/ui/theme.tsx';

type Loaded = { courses: InstalledCourse[]; progress: Progress };

/** The path winds: nodes step towards the end, back to the centre, then towards the start. */
const WIND = [0, 1, 0, -1] as const;

function LessonRow({
  number,
  status,
  installed,
  current,
  onOpen,
  lessonId,
}: {
  number: number;
  status: Status;
  installed: boolean;
  current: boolean;
  onOpen: () => void;
  lessonId: string;
}) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const open = installed && status !== 'locked';
  const statusText = installed ? t(`ui.status.${status}`) : t('course.notDownloaded');
  const state: NodeState = !open
    ? 'locked'
    : status === 'completed'
      ? 'completed'
      : current
        ? 'current'
        : 'available';
  const wind = WIND[(number - 1) % WIND.length]!;
  return (
    <View style={wind > 0 ? styles.windEnd : wind < 0 ? styles.windStart : undefined}>
      <LessonNode
        testID={`lesson-${lessonId}`}
        state={state}
        caption={t('course.lessonTitle', { order: number })}
        accessibilityLabel={t('course.lessonA11y', { order: number, status: statusText })}
        disabled={!open}
        onPress={onOpen}
      />
    </View>
  );
}

export function CourseScreen() {
  const t = useT();
  const db = useDb();
  const { store, trustedKeys, prepare } = useContentEnv();
  const router = useRouter();
  const theme = useTheme();
  const styles = useStyles(makeStyles);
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
    <Screen testID="course-screen">
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.header}>
          <Text variant="displayL" accessibilityRole="header" style={styles.title}>
            {t('course.title')}
          </Text>
          <IconButton
            icon="settings"
            accessibilityLabel={t('course.settings')}
            onPress={() => router.push('/settings')}
          />
        </View>
        {!loaded ? (
          <ActivityIndicator accessibilityLabel={t('common.loading')} color={theme.color.primary} />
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
              .map((unit) => {
                const statuses = unit.lessons.map((lessonId): Status =>
                  loaded.progress.completed.has(lessonId)
                    ? 'completed'
                    : isUnlocked(course.outline, loaded.progress, lessonId)
                      ? 'unlocked'
                      : 'locked',
                );
                const doneCount = statuses.filter((s) => s === 'completed').length;
                // The current lesson: the first open lesson not yet completed.
                const current = unit.lessons.find(
                  (id, i) => statuses[i] === 'unlocked' && course.lessons.has(id),
                );
                return (
                  <View
                    key={`${course.courseId}/${unit.unitId}`}
                    style={styles.unit}
                    testID={`unit-${unit.unitId}`}
                  >
                    <View style={styles.unitCard}>
                      <Text variant="displayL" color="onBrand" accessibilityRole="header">
                        {t('course.unitHeading', { order: unit.order })}
                      </Text>
                      <Text variant="bodyS" color="onBrandMuted">
                        {t('course.unitProgress', { done: doneCount, total: unit.lessons.length })}
                      </Text>
                    </View>
                    <View style={styles.path}>
                      {unit.lessons.map((lessonId, i) => {
                        number += 1;
                        return (
                          <LessonRow
                            key={lessonId}
                            lessonId={lessonId}
                            number={number}
                            status={statuses[i]!}
                            installed={course.lessons.has(lessonId)}
                            current={lessonId === current}
                            onOpen={() =>
                              router.push({ pathname: '/lesson/[lessonId]', params: { lessonId } })
                            }
                          />
                        );
                      })}
                    </View>
                  </View>
                );
              });
          })
        )}
      </ScrollView>
    </Screen>
  );
}

export default function CourseRoute() {
  return <CourseScreen />;
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: {
      paddingHorizontal: t.space[5],
      paddingVertical: t.space[4],
      gap: t.space[6],
      flexGrow: 1,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: t.space[3],
    },
    title: { flexShrink: 1 },
    empty: { gap: t.space[2] },
    unit: { gap: t.space[4] },
    unitCard: {
      gap: t.space[1],
      padding: t.space[5],
      borderRadius: t.radius.l,
      backgroundColor: t.color.brandField,
      overflow: 'hidden',
    },
    path: { alignItems: 'center', gap: t.space[5], paddingVertical: t.space[4] },
    // Logical margins, so the path mirrors in right-to-left layouts.
    windEnd: { marginStart: t.space[12] * 2 },
    windStart: { marginEnd: t.space[12] * 2 },
  });
