// The course screen (T059, T222, T205; FR-005, FR-069, FR-074). Sections appear in order with
// their CEFR level, then their units in order, each with its can-do goal, its lessons and, when it
// has Tips, a Tips action. Unit numbers run across the whole course. For a new learner only the
// first lesson is unlocked; completing a lesson unlocks the next, across sections, and completed
// lessons can be replayed. The outline comes from the signed course-config.json of the
// installed packs; lessons that are not on the device yet are shown as not downloaded.
// Layout follows docs/design/screens.md 1 (course path): a unit card on `brand-field`, then the
// lessons as nodes on a winding path. It is the Learn tab (T229): the TabBar below it leads to
// Settings, and the Downloads button pushes the downloads screen. The course switcher comes with
// the feature that needs it.

import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useDb } from '../../src/db/context.tsx';
import { useT } from '../../src/i18n/index.ts';
import { unitGuide } from '../../src/lesson/Guidebook.tsx';
import { TipSheet } from '../../src/lesson/Tips.tsx';
import { courseScore } from '../../src/progress/score.ts';
import { jumpAheadOffered } from '../../src/lesson/jump-ahead.ts';
import { Button } from '../../src/ui/Button.tsx';
import { ScoreSheet } from '../../src/progress/ScoreSheet.tsx';
import { ScoreChip } from '../../src/ui/ScoreChip.tsx';
import { useContentEnv } from '../../src/packs/context.tsx';
import { loadInstalledCourses, type InstalledCourse } from '../../src/packs/installed.ts';
import { isUnlocked, readProgress, type Progress } from '../../src/sync/local-progress.ts';
import { Icon } from '../../src/ui/Icon.tsx';
import { IconButton } from '../../src/ui/IconButton.tsx';
import { LessonNode, type NodeState } from '../../src/ui/LessonNode.tsx';
import { Screen, TAB_EDGES } from '../../src/ui/Screen.tsx';
import { SectionHeader } from '../../src/ui/SectionHeader.tsx';
import type { Status } from '../../src/ui/StatusBadge.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { useStyles, useTheme, type Theme } from '../../src/ui/theme.tsx';

type Loaded = { courses: InstalledCourse[]; progress: Progress };

/** The unit card's Tips action (docs/design/README.md "Unit card … Tips action"). */
function TipsAction({
  label,
  disabled,
  onPress,
  testID,
  icon = 'tip',
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
  testID: string;
  icon?: 'tip' | 'guidebook';
}) {
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.action}
      testID={testID}
    >
      <Icon name={icon} color="onBrand" />
      <Text variant="bodyStrong" color="onBrand" style={styles.actionLabel}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The path winds: nodes step towards the end, back to the centre, then towards the start. */
const WIND = [0, 1, 0, -1] as const;

function LessonRow({
  number,
  status,
  installed,
  current,
  onOpen,
  lessonId,
  kind = 'core',
}: {
  number: number;
  status: Status;
  installed: boolean;
  current: boolean;
  onOpen: () => void;
  lessonId: string;
  /** A unit's review node or a section review node (T276; README "Review node"). */
  kind?: 'core' | 'review' | 'sectionReview';
}) {
  const t = useT();
  const styles = useStyles(makeStyles);
  // A completed lesson whose download was deleted keeps its completed look, with a "Not
  // downloaded" badge; it stays pressable and the runner offers the download (FR-039, T082).
  const deletedCompleted = !installed && status === 'completed';
  const open = (installed && status !== 'locked') || deletedCompleted;
  const statusText = deletedCompleted
    ? t('course.completedNotDownloaded')
    : installed
      ? t(`ui.status.${status}`)
      : t('course.notDownloaded');
  const state: NodeState = !open
    ? 'locked'
    : status === 'completed'
      ? 'completed'
      : current
        ? 'current'
        : 'available';
  const wind = kind === 'core' ? WIND[(number - 1) % WIND.length]! : 0;
  const caption =
    kind === 'review'
      ? t('course.unitReview')
      : kind === 'sectionReview'
        ? t('course.sectionReview')
        : t('course.lessonTitle', { order: number });
  const a11y =
    kind === 'review'
      ? t('course.unitReviewA11y', { status: statusText })
      : kind === 'sectionReview'
        ? t('course.sectionReviewA11y', { status: statusText })
        : t('course.lessonA11y', { order: number, status: statusText });
  return (
    <View style={wind > 0 ? styles.windEnd : wind < 0 ? styles.windStart : undefined}>
      <LessonNode
        testID={`lesson-${lessonId}`}
        state={state}
        caption={caption}
        accessibilityLabel={a11y}
        {...(kind === 'review' ? { icon: 'retry' as const } : {})}
        {...(kind === 'sectionReview' ? { icon: 'sectionReview' as const, large: true } : {})}
        disabled={!open}
        onPress={onOpen}
        {...(deletedCompleted
          ? { badge: { icon: 'download' as const, label: t('course.notDownloaded') } }
          : {})}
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
  const [scoreOpen, setScoreOpen] = useState(false);
  const [sheet, setSheet] = useState<
    NonNullable<ReturnType<typeof unitGuide>> & {
      course: InstalledCourse;
      /** Set when the sheet is the unit's guidebook (FR-094). */
      unitNumber?: number;
    }
  >();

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
      })().catch((e: unknown) => {
        // Developer-facing only (shown in the Metro terminal); learners see the empty course.
        if (__DEV__) console.warn('Loading the course failed:', e);
        if (live)
          setLoaded({ courses: [], progress: { completed: new Set(), unlocked: new Set() } });
      });
      return () => {
        live = false;
      };
    }, [db, store, trustedKeys, prepare]),
  );

  return (
    <Screen testID="course-screen" edges={TAB_EDGES}>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.header}>
          <Text variant="displayL" accessibilityRole="header" style={styles.title}>
            {t('course.title')}
          </Text>
          <IconButton
            icon="download"
            accessibilityLabel={t('course.downloads')}
            onPress={() => router.push('/downloads')}
          />
        </View>
        {loaded?.courses[0]
          ? (() => {
              const score = courseScore(loaded.courses[0].outline, loaded.progress.completed);
              return score ? (
                <ScoreChip
                  score={score.score}
                  band={score.band}
                  onPress={() => setScoreOpen(true)}
                  testID="score"
                />
              ) : null;
            })()
          : null}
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
            let unitNumber = 0;
            const sections = [...course.outline.sections].sort((a, b) => a.order - b.order);
            return sections.map((section) => (
              <View
                key={`${course.courseId}/${section.sectionId}`}
                style={styles.section}
                testID={`section-${section.sectionId}`}
              >
                <SectionHeader level={section.cefrLevel} testID={`level-${section.sectionId}`} />
                {section.jumpAheadLessonId &&
                jumpAheadOffered(
                  course.outline,
                  section.jumpAheadLessonId,
                  loaded.progress.completed,
                ) ? (
                  <View style={styles.jump} testID={`jump-${section.sectionId}`}>
                    <Text variant="bodyStrong">{t('course.jump.title')}</Text>
                    <Text color="textMuted">
                      {t('course.jump.body', {
                        count: course.outline.spine?.jumpAhead.questions ?? 20,
                      })}
                    </Text>
                    <Button
                      variant="secondary"
                      label={t('course.jump.take')}
                      onPress={() =>
                        router.push({
                          pathname: '/lesson/[lessonId]',
                          params: { lessonId: section.jumpAheadLessonId! },
                        })
                      }
                    />
                  </View>
                ) : null}
                {[...section.units]
                  .sort((a, b) => a.order - b.order)
                  .map((unit) => {
                    unitNumber += 1;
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
                    const guide = unitGuide(course, unit);
                    const hasPhrases = (unit.keyPhraseIds ?? []).length > 0;
                    const canDo = course.withdrawn.has(unit.canDo.itemId)
                      ? undefined
                      : unit.canDo.text;
                    const scenario =
                      unit.scenario && !course.withdrawn.has(unit.scenario.itemId)
                        ? unit.scenario.text
                        : undefined;
                    const thisUnit = unitNumber;
                    return (
                      <View
                        key={`${course.courseId}/${unit.unitId}`}
                        style={styles.unit}
                        testID={`unit-${unit.unitId}`}
                      >
                        <View style={styles.unitCard}>
                          <Text variant="displayL" color="onBrand" accessibilityRole="header">
                            {t('course.unitHeading', { order: unitNumber })}
                          </Text>
                          {canDo ? (
                            <Text
                              variant="bodyS"
                              color="onBrandMuted"
                              accessibilityLanguage={course.baseProfile.screenReaderLang}
                              testID={`cando-${unit.unitId}`}
                            >
                              {canDo}
                            </Text>
                          ) : null}
                          {scenario ? (
                            <View style={styles.scenario} testID={`scenario-${unit.unitId}`}>
                              <Icon name="scenario" color="onBrandMuted" size={16} />
                              <Text
                                variant="bodyS"
                                color="onBrand"
                                accessibilityLanguage={course.baseProfile.screenReaderLang}
                                style={styles.flex}
                              >
                                {scenario}
                              </Text>
                            </View>
                          ) : null}
                          <Text variant="bodyS" color="onBrandMuted">
                            {t('course.unitProgress', {
                              done: doneCount,
                              total: unit.lessons.length,
                            })}
                          </Text>
                          {hasPhrases &&
                          (!guide || guide.phrases.length + guide.tips.length > 0) ? (
                            <TipsAction
                              testID={`guidebook-${unit.unitId}`}
                              icon="guidebook"
                              label={guide ? t('tips.guidebook') : t('tips.guidebookNeedDownload')}
                              disabled={!guide}
                              onPress={() =>
                                guide && setSheet({ course, ...guide, unitNumber: thisUnit })
                              }
                            />
                          ) : !hasPhrases &&
                            unit.tipIds.length > 0 &&
                            (!guide || guide.tips.length > 0) ? (
                            <TipsAction
                              testID={`tips-${unit.unitId}`}
                              label={guide ? t('tips.open') : t('tips.needDownload')}
                              disabled={!guide}
                              onPress={() => guide && setSheet({ course, ...guide })}
                            />
                          ) : null}
                        </View>
                        <View style={styles.path}>
                          {unit.lessons.map((lessonId, i) => {
                            const review = lessonId === unit.reviewLessonId;
                            if (!review) number += 1;
                            return (
                              <LessonRow
                                key={lessonId}
                                lessonId={lessonId}
                                kind={review ? 'review' : 'core'}
                                number={number}
                                status={statuses[i]!}
                                installed={course.lessons.has(lessonId)}
                                current={lessonId === current}
                                onOpen={() =>
                                  router.push({
                                    pathname: '/lesson/[lessonId]',
                                    params: { lessonId },
                                  })
                                }
                              />
                            );
                          })}
                        </View>
                      </View>
                    );
                  })}
                {section.reviewLessonId ? (
                  <>
                    <View style={styles.divider} />
                    <View style={styles.path}>
                      <LessonRow
                        lessonId={section.reviewLessonId}
                        kind="sectionReview"
                        number={number}
                        status={
                          loaded.progress.completed.has(section.reviewLessonId)
                            ? 'completed'
                            : isUnlocked(course.outline, loaded.progress, section.reviewLessonId)
                              ? 'unlocked'
                              : 'locked'
                        }
                        installed={course.lessons.has(section.reviewLessonId)}
                        current={
                          !loaded.progress.completed.has(section.reviewLessonId) &&
                          isUnlocked(course.outline, loaded.progress, section.reviewLessonId)
                        }
                        onOpen={() =>
                          router.push({
                            pathname: '/lesson/[lessonId]',
                            params: { lessonId: section.reviewLessonId! },
                          })
                        }
                      />
                    </View>
                  </>
                ) : null}
              </View>
            ));
          })
        )}
      </ScrollView>
      {scoreOpen ? <ScoreSheet onClose={() => setScoreOpen(false)} /> : null}
      {sheet ? (
        <TipSheet
          visible
          tips={sheet.tips}
          items={sheet.items}
          target={sheet.course.profile}
          base={sheet.course.baseProfile}
          onClose={() => setSheet(undefined)}
          mediaUri={sheet.mediaUri}
          {...(sheet.unitNumber !== undefined
            ? { guidebook: { unitNumber: sheet.unitNumber, phrases: sheet.phrases } }
            : {})}
        />
      ) : null}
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
    section: { gap: t.space[4] },
    unit: { gap: t.space[4] },
    action: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[2],
      minHeight: t.size.touch,
      paddingHorizontal: t.space[4],
      marginTop: t.space[2],
      borderRadius: t.radius.m,
      borderWidth: 2,
      borderColor: t.color.onBrandMuted,
    },
    actionLabel: { flexShrink: 1 },
    scenario: { flexDirection: 'row', alignItems: 'flex-start', gap: t.space[1] },
    flex: { flex: 1 },
    unitCard: {
      gap: t.space[1],
      padding: t.space[5],
      borderRadius: t.radius.l,
      backgroundColor: t.color.brandField,
      overflow: 'hidden',
    },
    path: { alignItems: 'center', gap: t.space[5], paddingVertical: t.space[4] },
    divider: { borderTopWidth: 1, borderColor: t.color.border },
    jump: {
      backgroundColor: t.color.surface,
      borderWidth: 2,
      borderStyle: 'dashed',
      borderColor: t.color.borderStrong,
      borderRadius: t.radius.l,
      padding: t.space[4],
      gap: t.space[2],
    },
    // Logical margins, so the path mirrors in right-to-left layouts.
    windEnd: { marginStart: t.space[12] * 2 },
    windStart: { marginEnd: t.space[12] * 2 },
  });
