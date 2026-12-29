// A finished step's completion state (added 2026-12-27; contracts/console-ui.md "Guided
// workflow"): what was finished, in plain words ("All 13 words and phrases approved"), a primary
// button for the next step and a link back to the dashboard. Every screen that finishes a step
// shows it — a review queue emptied, a draft run done, a spot check recorded, a release
// published — so no finished screen is left idle. The words and the next step come from the
// unit's status read again now (`soro status`), so they say what is true after the step.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useConsoleDataOptional } from '../data/ConsoleData.tsx';
import { canAct, nextUpIndex, unitProgress } from '../dashboard/progress.ts';
import { finishedWords, goKey, stepForNeed, type Finished } from '../dashboard/steps.ts';
import { actionHref, ownerOnly } from '../dashboard/UnitsTable.tsx';
import type { UnitStatus } from '../gateway/types.ts';
import { wasPreviewed } from '../preview/previewed.ts';
import { useConsoleT, type ConsoleKey } from '../i18n/index.ts';
import { Action, card, fonts } from './controls.tsx';
import { useAnnounce } from './LiveRegion.tsx';
import { useOwnerLinks } from './owner-links.ts';

type Next =
  | { kind: 'link'; label: string; href: string }
  | { kind: 'owner'; text: string }
  | { kind: 'none' };

export function StepDone({
  courseId,
  unitId,
  finished,
  hasAudio: audioProp,
}: {
  courseId: string;
  /** The unit the step finished; none for a course-wide step (a release). */
  unitId?: string;
  finished: Finished;
  hasAudio?: boolean;
}) {
  const t = useConsoleT();
  const auth = useAuth();
  const styles = useStyles(makeStyles);
  const announce = useAnnounce();
  const owner = useOwnerLinks();
  const data = useConsoleDataOptional();
  const hasAudio =
    audioProp ??
    data?.courses?.outcome.data?.find((c) => c.courseId === courseId)?.hasAudio !== false;
  const [units, setUnits] = useState<UnitStatus[]>();
  const heading = useRef<HTMLElement | null>(null);

  // The status now; the shared counts (the sidebar, the dashboard) are refreshed with it.
  useEffect(() => {
    let live = true;
    void auth.review.status(courseId).then((r) => {
      if (live) setUnits(r.outcome.data?.units ?? []);
    });
    void data?.reload();
    return () => {
      live = false;
    };
  }, [auth.review, courseId]);

  const at = units && unitId ? units.findIndex((u) => u.unitId === unitId) : -1;
  const unit = at >= 0 ? units![at] : undefined;
  const words = finishedWords(finished, unit, at + 1);
  const title = units ? t(`console.done.${words.key}` as ConsoleKey, words.values as never) : '';

  useEffect(() => {
    if (!title) return;
    announce(title);
    heading.current?.focus?.();
  }, [title, announce]);

  let next: Next = { kind: 'none' };
  if (units) {
    const progress = units.map((u) => unitProgress(u, hasAudio, wasPreviewed(courseId, u)));
    // This unit's next step if it has one; else the course's next unit with something to do.
    const mine = at >= 0 && progress[at]!.need !== 'released' && progress[at]!.need !== 'notReady';
    const i = mine ? at : nextUpIndex(progress, owner);
    if (i >= 0) {
      const u = units[i]!;
      const need = progress[i]!.need;
      const n = i + 1;
      const href = actionHref(courseId, u.unitId, need, stepForNeed(u, need));
      if (href && canAct(need, owner)) {
        next = { kind: 'link', label: t(goKey(u, need) as ConsoleKey, { n }), href };
      } else if (ownerOnly(need)) {
        next = {
          kind: 'owner',
          text: t('console.flow.waitingOwner', {
            step: t(`console.flow.ownerStep.${need}` as ConsoleKey, { n }),
          }),
        };
      }
    }
  }

  return (
    <View
      role="region"
      aria-labelledby="step-done"
      style={styles.card}
      testID="step-done"
      ref={heading as never}
      {...({ tabIndex: -1 } as object)}
    >
      <Text style={styles.eyebrow} color="correct">
        {t('console.done.eyebrow')}
      </Text>
      <Text role="heading" aria-level={2} nativeID="step-done" style={styles.title}>
        {title || ' '}
      </Text>
      {units ? (
        <View style={styles.actions}>
          {next.kind === 'link' ? (
            <Action variant="primary" label={next.label} href={next.href} />
          ) : (
            <Text color="textMuted" style={styles.body}>
              {next.kind === 'owner' ? next.text : t('console.flow.nothingNext')}
            </Text>
          )}
          <Action variant="link" label={t('console.flow.dashboard')} href="/" />
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    card: {
      ...card(t),
      padding: 24,
      gap: 12,
      borderColor: t.color.correct,
      borderWidth: 2,
    },
    eyebrow: { fontFamily: f.semibold, fontSize: 13, lineHeight: 18, letterSpacing: 0.26 },
    title: { fontFamily: f.semibold, fontSize: 22, lineHeight: 28 },
    body: { fontFamily: f.regular, fontSize: 16, lineHeight: 24 },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: t.space[4],
      marginTop: 4,
    },
  });
};
