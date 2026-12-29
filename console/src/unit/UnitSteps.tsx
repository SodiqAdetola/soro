// "You are here" (added 2026-12-29): the unit's whole journey in one line at the top of every unit
// screen, the same checklist as the unit's page, with this screen marked. Each step says its state in
// words, and links to where it is done.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { Link } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { unitPath } from '../dashboard/UnitsTable.tsx';
import { useConsoleT } from '../i18n/index.ts';
import { fonts } from '../ui/controls.tsx';
import { hover } from '../ui/hover.ts';
import { useOwnerLinks } from '../ui/owner-links.ts';
import { unitChecklist, type CheckId } from './checklist.ts';
import { checkHref } from './links.ts';
import { StateMark } from './StateMark.tsx';
import { useUnit } from './useUnit.ts';

export type UnitScreenName = 'text' | 'audio' | 'spot' | 'draft';

/** A unit screen under the unit's steps. */
export function UnitScreen({
  courseId,
  unitId,
  here,
  children,
}: {
  courseId: string;
  unitId: string;
  here: UnitScreenName;
  children: ReactNode;
}) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.screen}>
      <UnitSteps courseId={courseId} unitId={unitId} here={here} />
      {children}
    </View>
  );
}

export function UnitSteps({
  courseId,
  unitId,
  here,
}: {
  courseId: string;
  unitId: string;
  here: UnitScreenName;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const owner = useOwnerLinks();
  const { unit, n, hasAudio, previewed } = useUnit(courseId, unitId);
  if (!unit) return null;
  const steps = unitChecklist(unit, { hasAudio, previewed });
  const now = steps.find((s) => s.state === 'waiting') ?? steps.find((s) => s.state === 'next');
  // Text review can hold words, sentences and the unit's goal at once: this screen is all of them.
  const inText = steps.filter(
    (s) => ['items', 'sentences', 'lessons'].includes(s.id) && s.state === 'waiting',
  );
  const drafting = steps.find(
    (s) => ['items', 'sentences', 'audio'].includes(s.id) && s.state !== 'done',
  );
  const current: readonly CheckId[] =
    here === 'audio' || here === 'spot'
      ? [here]
      : here === 'draft'
        ? drafting
          ? [drafting.id]
          : []
        : inText.length
          ? inText.map((s) => s.id)
          : [steps[1]!.state === 'done' ? 'sentences' : 'items'];
  return (
    <View
      role="navigation"
      aria-label={t('console.unit.stepsLabel', { n })}
      style={styles.bar}
      testID="unit-steps"
    >
      <Link
        href={unitPath(courseId, unitId) as never}
        style={styles.unit as never}
        {...hover('link')}
      >
        <Text style={styles.unitText} color="link">
          {t('console.unit.name', { n })}
        </Text>
      </Link>
      <View role="list" style={styles.steps}>
        {steps.map((s) => {
          const isHere = current.includes(s.id);
          const state = isHere ? t('console.unit.here') : t(`console.check.state.${s.state}`);
          const href = isHere ? undefined : checkHref(courseId, unitId, s, owner);
          const body = (
            <>
              <StateMark state={s.state} />
              <View>
                <Text style={styles.name} color={isHere ? 'onPrimarySubtle' : 'text'}>
                  {t(`console.check.name.${s.id}`)}
                </Text>
                <Text style={styles.state} color={isHere ? 'onPrimarySubtle' : 'textMuted'}>
                  {state}
                </Text>
              </View>
            </>
          );
          return (
            <View
              role="listitem"
              key={s.id}
              testID={`step-now-${s.id}`}
              {...({ dataSet: { state: s.state } } as object)}
              {...(isHere ? { 'aria-current': 'step' as const } : {})}
            >
              {href ? (
                <Link href={href as never} style={styles.step as never} {...hover('quiet')}>
                  {body}
                </Link>
              ) : (
                <View style={[styles.step, isHere && styles.here]}>{body}</View>
              )}
            </View>
          );
        })}
      </View>
      {now && !current.includes(now.id) ? (
        <Text style={styles.state} color="textMuted">
          {t('console.unit.nextLine', { step: t(`console.check.name.${now.id}`) })}
        </Text>
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    screen: { gap: t.space[6] },
    bar: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: t.space[4],
      rowGap: t.space[2],
      paddingBottom: t.space[4],
      borderBottomWidth: 1,
      borderBottomColor: t.color.border,
    },
    unit: { minHeight: 44, display: 'flex', alignItems: 'center', textDecorationLine: 'none' },
    unitText: { fontFamily: f.semibold, fontSize: 16, lineHeight: 22 },
    steps: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space[1], flexShrink: 1 },
    step: {
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[2],
      minHeight: 44,
      paddingVertical: 4,
      paddingHorizontal: 10,
      borderRadius: t.radius.m,
      textDecorationLine: 'none',
    },
    here: { backgroundColor: t.color.primarySubtle },
    name: { fontFamily: f.semibold, fontSize: 14, lineHeight: 18 },
    state: { fontFamily: f.regular, fontSize: 13, lineHeight: 16 },
  });
};
