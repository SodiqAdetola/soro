// The dashboard (spec 002 T061; US3; FR-010, FR-011; docs/design/console/Main.dc.html): one course
// in the reviewer's languages at a time (a switcher when there are several), how far it is towards
// release, the one thing to do next, worked out from the real status, and its units by section,
// each with its step and its next action. For the maintainer, this month's spend against each cap.
// j/k move between units.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../src/auth/AuthProvider.tsx';
import { WithConsoleData, useConsoleData } from '../src/data/ConsoleData.tsx';
import { wasPreviewed } from '../src/preview/previewed.ts';
import { BudgetPanel } from '../src/dashboard/BudgetPanel.tsx';
import {
  courseProgress,
  nextUpIndex,
  unitProgress,
  type UnitProgress,
} from '../src/dashboard/progress.ts';
import { goKey, stepForNeed } from '../src/dashboard/steps.ts';
import { SystemPanel } from '../src/dashboard/SystemPanel.tsx';
import {
  actionHref,
  ownerOnly,
  unitPath,
  UnitsTable,
  type UnitView,
} from '../src/dashboard/UnitsTable.tsx';
import type { CourseSummary, UnitStatus } from '../src/gateway/types.ts';
import { useConsoleT, type ConsoleKey } from '../src/i18n/index.ts';
import { Action, card, fonts, Segment } from '../src/ui/controls.tsx';
import { Glyph } from '../src/ui/icons.tsx';
import { Menu } from '../src/ui/Menu.tsx';
import { useNames } from '../src/ui/names.ts';
import { useOwnerLinks } from '../src/ui/owner-links.ts';
import { isTyping } from '../src/ui/typing.ts';
import { Empty, ErrorState, Loading } from '../src/ui/states.tsx';

export default function DashboardRoute() {
  return (
    <WithConsoleData>
      <Dashboard />
    </WithConsoleData>
  );
}

function Dashboard() {
  const t = useConsoleT();
  const auth = useAuth();
  const styles = useStyles(makeStyles);
  const names = useNames();
  const data = useConsoleData();
  const { reload, courses, course, statuses, budget, selectCourse } = data;
  const isMaintainer = auth.state.kind === 'signedIn' && auth.state.session.isMaintainer;
  const ownerLinks = useOwnerLinks();
  const [menuFor, setMenuFor] = useState<string>();

  // Fresh counts on every visit (a review may have changed them).
  useEffect(() => {
    void reload();
  }, [reload]);

  // j/k move focus between the units' first controls (contracts/console-ui.md "Elsewhere").
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== 'j' && e.key !== 'k') return;
      const rows = [...document.querySelectorAll<HTMLElement>('[data-testid^="unit-"]')];
      const firsts = rows
        .map((row) => row.querySelector<HTMLElement>('a, [role="button"]'))
        .filter((a): a is HTMLElement => !!a);
      if (!firsts.length) return;
      const at = rows.findIndex((r) => r.contains(document.activeElement));
      const next = e.key === 'j' ? Math.min(at + 1, firsts.length - 1) : Math.max(at - 1, 0);
      firsts[at < 0 ? 0 : next]!.focus();
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const status = course ? statuses[course.courseId] : undefined;
  const spend =
    isMaintainer && budget?.outcome.ok && budget.outcome.data ? (
      <BudgetPanel budget={budget.outcome.data} />
    ) : null;

  if (!courses) return <Loading />;
  if (!courses.outcome.ok)
    return <ErrorState errors={courses.outcome.errors} onRetry={() => void reload()} />;
  if (!course) return <Empty message={t('console.courses.empty')} />;
  const list = courses.outcome.data ?? [];

  return (
    <View
      style={styles.page}
      role="region"
      aria-label={t('console.dashboard.label', { name: names.course(course) })}
    >
      <View style={styles.top}>
        <Menu
          label={t('console.dashboard.switchCourse', { name: names.course(course) })}
          alignEnd={false}
          triggerStyle={styles.switcher}
          testID="course-switcher"
          trigger={
            <>
              <Text style={styles.switcherText}>{names.course(course)}</Text>
              <Glyph name="chevronDown" size={16} />
            </>
          }
          items={list.map((c) => ({
            key: c.courseId,
            label: `${names.course(c)} (${c.courseId})`,
            checked: c.courseId === course.courseId,
            onPress: () => selectCourse(c.courseId),
          }))}
        />
        <Action
          size="m"
          icon="play"
          label={t('console.dashboard.preview')}
          href={`/c/${encodeURIComponent(course.courseId)}/preview`}
        />
      </View>
      {!status ? (
        <Loading />
      ) : !status.outcome.ok || !status.outcome.data ? (
        <ErrorState errors={status.outcome.errors} onRetry={() => void reload()} />
      ) : (
        <CourseBody
          course={course}
          units={status.outcome.data.units}
          owner={ownerLinks}
          spend={spend}
          menuFor={menuFor}
          onMenu={setMenuFor}
        />
      )}
    </View>
  );
}

function CourseBody({
  course,
  units,
  owner,
  spend,
  menuFor,
  onMenu,
}: {
  course: CourseSummary;
  units: UnitStatus[];
  owner: boolean;
  spend: React.ReactNode;
  menuFor?: string;
  onMenu: (unitId: string | undefined) => void;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const names = useNames();
  const hasAudio = course.hasAudio !== false;
  const progress = useMemo(
    () => units.map((u) => unitProgress(u, hasAudio, wasPreviewed(course.courseId, u))),
    [units, hasAudio, course.courseId],
  );
  const next = nextUpIndex(progress, owner);
  const upNext = progress.findIndex((p, i) => i !== next && !p.started);
  const totals = courseProgress(progress);

  // Sections in plan order, numbered as they come.
  const sections: { id: string; units: UnitView[] }[] = [];
  units.forEach((unit, i) => {
    const view = { unit, progress: progress[i]!, n: i + 1 };
    const last = sections[sections.length - 1];
    if (last?.id === unit.sectionId) last.units.push(view);
    else sections.push({ id: unit.sectionId, units: [view] });
  });

  return (
    <>
      <View style={styles.header}>
        <Text style={styles.eyebrow} color="accentText">
          {t('console.dashboard.eyebrow', { courseId: course.courseId, count: sections.length })}
        </Text>
        <Text role="heading" aria-level={1} style={styles.h1}>
          {names.course(course)}
        </Text>
        <View style={styles.progressRow}>
          <View
            role="img"
            aria-label={t('console.dashboard.progressLabel', totals)}
            style={styles.segments}
          >
            {progress.map((p, i) => (
              <Segment
                key={units[i]!.unitId}
                height={10}
                state={
                  p.need === 'released' ? 'done' : p.started || i === next ? 'partial' : 'todo'
                }
                share={Math.min(p.stage, 5) / 6 || 0.08}
              />
            ))}
          </View>
          <Text style={styles.progressText} color="textMuted" aria-hidden>
            {t('console.dashboard.progressLine', totals)}
          </Text>
        </View>
      </View>
      <View style={styles.cards}>
        <NextUp
          course={course}
          view={
            next >= 0 ? { unit: units[next]!, progress: progress[next]!, n: next + 1 } : undefined
          }
          owner={owner}
        />
        {spend}
      </View>
      {owner ? <SystemPanel /> : null}
      {sections.map((s, i) => (
        <UnitsTable
          key={`${s.id}-${i}`}
          courseId={course.courseId}
          sectionIndex={i + 1}
          units={s.units}
          nextUp={next >= 0 ? next + 1 : undefined}
          upNext={upNext >= 0 ? upNext + 1 : undefined}
          ownerLinks={owner}
          hasAudio={hasAudio}
          menuFor={menuFor}
          onMenu={onMenu}
        />
      ))}
    </>
  );
}

/** The one thing to do next, in words, with its action. */
function NextUp({
  course,
  view,
  owner,
}: {
  course: CourseSummary;
  view?: UnitView;
  owner: boolean;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  let title: string;
  let body: string;
  let action: { label: string; href: string } | undefined;
  if (!view) {
    title = t('console.next.none.title');
    body = owner ? t('console.next.none.bodyOwner') : t('console.next.none.body');
  } else {
    const { unit: u, progress: p, n } = view;
    const k = p.need as Exclude<UnitProgress['need'], 'released' | 'notReady'>;
    const v = { n, count: p.count, total: p.items + p.sentences };
    const href = actionHref(course.courseId, u.unitId, p.need, stepForNeed(u, p.need))!;
    const go = t(goKey(u, p.need) as ConsoleKey, v);
    switch (k) {
      case 'reviewText':
        title = t(
          u.counts.items.inReview + (u.redrafts ?? 0) > 0
            ? 'console.next.reviewText.title'
            : u.counts.sentences.inReview > 0
              ? 'console.next.reviewText.titleSentences'
              : 'console.next.reviewText.titleTexts',
          v,
        );
        body = t(
          owner && p.sentences === 0
            ? 'console.next.reviewText.bodyThenSentences'
            : 'console.next.reviewText.body',
          v,
        );
        action = { label: go, href };
        break;
      case 'draftItems':
        title = t('console.next.draftItems.title', v);
        body = t(
          u.sectionApproved
            ? 'console.next.draftItems.body'
            : 'console.next.draftItems.bodyNotApproved',
          v,
        );
        action = u.sectionApproved
          ? { label: go, href }
          : { label: t('console.next.draftItems.actionDesign'), href: '/owner/design' };
        break;
      default:
        title = t(`console.next.${k}.title` as ConsoleKey, v);
        body = t(`console.next.${k}.body` as ConsoleKey, v);
        action = { label: go, href };
    }
    if (ownerOnly(p.need) && !owner) action = undefined;
  }
  return (
    <View role="region" aria-labelledby="next-up" style={styles.next} testID="next-up">
      <Text style={styles.eyebrow} color="accentText">
        {t('console.next.eyebrow')}
      </Text>
      <Text role="heading" aria-level={2} nativeID="next-up" style={styles.nextTitle}>
        {title}
      </Text>
      <Text style={styles.nextBody} color="textMuted">
        {body}
      </Text>
      {view ? (
        <View style={styles.nextActions}>
          {action ? <Action variant="primary" label={action.label} href={action.href} /> : null}
          <Action
            label={t('console.next.open', { n: view.n })}
            href={unitPath(course.courseId, view.unit.unitId)}
          />
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    page: { gap: 28 },
    top: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: t.space[3],
      zIndex: 30,
    },
    switcher: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[2],
      minHeight: 44,
      paddingHorizontal: 14,
      borderRadius: t.radius.m,
      borderWidth: 1,
      borderColor: t.color.borderStrong,
      backgroundColor: t.color.surface,
    },
    switcherText: { fontFamily: f.semibold, fontSize: 15, lineHeight: 20 },
    header: { gap: 14 },
    eyebrow: { fontFamily: f.semibold, fontSize: 13, lineHeight: 18, letterSpacing: 0.26 },
    h1: { fontFamily: f.display, fontSize: 40, lineHeight: 44 },
    progressRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space[4] },
    segments: { flexGrow: 1, flexShrink: 1, flexBasis: 320, flexDirection: 'row', gap: t.space[1] },
    progressText: { fontFamily: f.regular, fontSize: 15, lineHeight: 20 },
    cards: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space[5], alignItems: 'stretch' },
    next: {
      ...card(t),
      flexGrow: 2,
      flexShrink: 1,
      flexBasis: 420,
      padding: 28,
      gap: 14,
    },
    nextTitle: { fontFamily: f.semibold, fontSize: 24, lineHeight: 30 },
    nextBody: { fontFamily: f.regular, fontSize: 16, lineHeight: 24 },
    nextActions: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space[3], marginTop: 6 },
  });
};
