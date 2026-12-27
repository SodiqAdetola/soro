// The dashboard (spec 002 T061; US3; FR-010, FR-011): for each course in the reviewer's languages,
// its units with their review state counts, spot checks and readiness, linking to each unit's
// review; for the maintainer, this month's spend against each cap. j/k move between units.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { Link } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../src/auth/AuthProvider.tsx';
import { BudgetPanel } from '../src/dashboard/BudgetPanel.tsx';
import { UnitsTable } from '../src/dashboard/UnitsTable.tsx';
import type { Result } from '../src/gateway/bridge.ts';
import type { BudgetStatus, CourseStatus, CourseSummary } from '../src/gateway/types.ts';
import { useConsoleT } from '../src/i18n/index.ts';
import { useOwnerLinks } from '../src/ui/owner-links.ts';
import { isTyping } from '../src/ui/typing.ts';
import { Empty, ErrorState, Loading } from '../src/ui/states.tsx';

export default function Dashboard() {
  const t = useConsoleT();
  const auth = useAuth();
  const { review } = auth;
  const styles = useStyles(makeStyles);
  const isMaintainer = auth.state.kind === 'signedIn' && auth.state.session.isMaintainer;
  const ownerLinks = useOwnerLinks();
  const [courses, setCourses] = useState<Result<CourseSummary[]>>();
  const [statuses, setStatuses] = useState<Record<string, Result<CourseStatus>>>({});
  const [budget, setBudget] = useState<Result<BudgetStatus>>();

  const load = useCallback(async () => {
    const c = await review.courses();
    setCourses(c);
    for (const course of c.outcome.data ?? []) {
      void review
        .status(course.courseId)
        .then((s) => setStatuses((m) => ({ ...m, [course.courseId]: s })));
    }
    if (isMaintainer && review.budget) void review.budget().then(setBudget);
  }, [review, isMaintainer]);
  useEffect(() => {
    void load();
  }, [load]);

  // j/k move focus between the units' first links (contracts/console-ui.md "Elsewhere").
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== 'j' && e.key !== 'k') return;
      // Each unit row's first link (its text review).
      const links = [...document.querySelectorAll<HTMLElement>('[data-testid^="unit-"]')]
        .map((row) => row.querySelector<HTMLElement>('a'))
        .filter((a): a is HTMLElement => !!a);
      if (!links.length) return;
      const at = links.findIndex((l) =>
        l.closest('[data-testid^="unit-"]')?.contains(document.activeElement),
      );
      const next = e.key === 'j' ? Math.min(at + 1, links.length - 1) : Math.max(at - 1, 0);
      links[at < 0 ? 0 : next]!.focus();
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <View style={styles.page}>
      <Text variant="title" role="heading">
        {t('console.title')}
      </Text>
      {budget?.outcome.ok && budget.outcome.data ? (
        <BudgetPanel budget={budget.outcome.data} />
      ) : null}
      {!courses ? (
        <Loading />
      ) : !courses.outcome.ok ? (
        <ErrorState errors={courses.outcome.errors} onRetry={() => void load()} />
      ) : !courses.outcome.data?.length ? (
        <Empty message={t('console.courses.empty')} />
      ) : (
        courses.outcome.data.map((c) => {
          const s = statuses[c.courseId];
          return (
            <View key={c.courseId} style={styles.course}>
              <Text variant="bodyStrong" role="heading" aria-level={2}>
                {t('console.dashboard.course', {
                  courseId: c.courseId,
                  targetLanguage: c.targetLanguage,
                })}
              </Text>
              <View style={styles.courseLinks}>
                <Link href={`/c/${encodeURIComponent(c.courseId)}/preview`} style={styles.link}>
                  <Text color="link">
                    {t('console.dashboard.previewLink', { courseId: c.courseId })}
                  </Text>
                </Link>
                {ownerLinks ? (
                  <Link
                    href={`/owner/c/${encodeURIComponent(c.courseId)}/release`}
                    aria-label={t('console.dashboard.releaseLink', { courseId: c.courseId })}
                    style={styles.link}
                  >
                    <Text color="link">{t('console.dashboard.release')}</Text>
                  </Link>
                ) : null}
              </View>
              {!s ? (
                <Loading />
              ) : !s.outcome.ok || !s.outcome.data ? (
                <ErrorState errors={s.outcome.errors} onRetry={() => void load()} />
              ) : (
                <UnitsTable
                  courseId={c.courseId}
                  units={s.outcome.data.units}
                  ownerLinks={ownerLinks}
                />
              )}
            </View>
          );
        })
      )}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: { gap: t.space[4] },
    course: { gap: t.space[2] },
    link: { minHeight: 24, justifyContent: 'center' },
    courseLinks: { flexDirection: 'row', gap: t.space[4] },
  });
