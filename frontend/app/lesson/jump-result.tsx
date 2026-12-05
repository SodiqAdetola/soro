// The jump-ahead result (T287; FR-102; README "Jump-ahead test and result"; screens.md 19). No
// medallion and no milestone cards: an icon disc and a title. Passed lists the units marked
// complete and starts the section; not passed and no result are neutral, with "Try again" and
// "Back to the course". Never the incorrect colour, never a cross.
import { unitsInOrder } from '@soro/content-schema';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useDb } from '../../src/db/context.tsx';
import { useT } from '../../src/i18n/index.ts';
import { useContentEnv } from '../../src/packs/context.tsx';
import { loadInstalledLesson, type InstalledCourse } from '../../src/packs/installed.ts';
import { Button } from '../../src/ui/Button.tsx';
import { Icon } from '../../src/ui/Icon.tsx';
import { Screen } from '../../src/ui/Screen.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { useStyles, type Theme } from '../../src/ui/theme.tsx';

export type JumpResultProps = {
  lessonId: string;
  result: 'passed' | 'notPassed' | 'noResult';
  correct?: number;
  answered?: number;
  needed?: number;
  units?: string[];
};

export function JumpResult({
  lessonId,
  result,
  correct = 0,
  answered = 0,
  needed = 0,
  units = [],
}: JumpResultProps) {
  const t = useT();
  const db = useDb();
  const { store, trustedKeys } = useContentEnv();
  const router = useRouter();
  const styles = useStyles(makeStyles);
  const [course, setCourse] = useState<InstalledCourse>();
  useEffect(() => {
    let live = true;
    void loadInstalledLesson({ db, source: store, trustedKeys }, lessonId).then(
      (f) => live && f && setCourse(f.course),
    );
    return () => {
      live = false;
    };
  }, [db, store, trustedKeys, lessonId]);
  const all = course ? unitsInOrder(course.outline.sections) : [];
  const section = course?.outline.sections.find((s) => s.jumpAheadLessonId === lessonId);
  const first = section ? unitsInOrder([section])[0]?.lessons[0] : undefined;
  const title =
    result === 'passed'
      ? t('lesson.jump.passedTitle')
      : result === 'notPassed'
        ? t('lesson.jump.notPassedTitle')
        : t('lesson.jump.noResultTitle');
  return (
    <Screen testID="jump-result">
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.disc}>
          <Icon name={result === 'passed' ? 'check' : 'retry'} color="textMuted" />
        </View>
        <Text variant="displayL" accessibilityRole="header">
          {title}
        </Text>
        {result === 'passed' ? (
          <>
            <Text color="textMuted">{t('lesson.jump.passedBody')}</Text>
            {units.map((id) => {
              const i = all.findIndex((u) => u.unitId === id);
              const unit = all[i];
              return (
                <View key={id} style={styles.unit} testID={`jump-unit-${id}`}>
                  <Text variant="bodyStrong">{t('course.unitHeading', { order: i + 1 })}</Text>
                  {unit && !course?.withdrawn.has(unit.canDo.itemId) ? (
                    <Text variant="bodyS" color="textMuted">
                      {unit.canDo.text}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </>
        ) : (
          <Text color="textMuted">
            {result === 'notPassed'
              ? t('lesson.jump.notPassedBody', { correct, answered, needed })
              : t('lesson.jump.noResultBody')}
          </Text>
        )}
      </ScrollView>
      <View style={styles.actions}>
        {result === 'passed' ? (
          <Button
            label={t('lesson.jump.start')}
            onPress={() =>
              first
                ? router.replace({ pathname: '/lesson/[lessonId]', params: { lessonId: first } })
                : router.dismissTo('/course')
            }
          />
        ) : (
          <>
            <Button
              variant="secondary"
              label={t('lesson.jump.tryAgain')}
              onPress={() =>
                router.replace({ pathname: '/lesson/[lessonId]', params: { lessonId } })
              }
            />
            <Button
              variant="ghost"
              label={t('lesson.jump.toCourse')}
              onPress={() => router.dismissTo('/course')}
            />
          </>
        )}
      </View>
    </Screen>
  );
}

export default function JumpResultRoute() {
  const p = useLocalSearchParams<{
    lessonId: string;
    result: JumpResultProps['result'];
    correct?: string;
    answered?: string;
    needed?: string;
    units?: string;
  }>();
  return (
    <JumpResult
      lessonId={p.lessonId}
      result={p.result}
      correct={Number(p.correct ?? 0)}
      answered={Number(p.answered ?? 0)}
      needed={Number(p.needed ?? 0)}
      units={p.units ? p.units.split(',') : []}
    />
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: { paddingHorizontal: t.space[5], paddingVertical: t.space[6], gap: t.space[4] },
    disc: {
      width: t.size.node,
      height: t.size.node,
      borderRadius: t.radius.pill,
      backgroundColor: t.color.surfaceSunken,
      alignItems: 'center',
      justifyContent: 'center',
    },
    unit: { gap: t.space[1] },
    actions: { paddingHorizontal: t.space[5], paddingBottom: t.space[4], gap: t.space[3] },
  });
