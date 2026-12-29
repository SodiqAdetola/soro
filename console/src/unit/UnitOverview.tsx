// A unit's page (added 2026-12-29), opened from its dashboard row: the whole journey as one checklist
// (checklist.ts), each step done, waiting for you, next or not yet, and one big button for the next
// action. Drafting approved work again stays possible, below, with what it does and what is already
// done in plain words.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { canAct, unitProgress } from '../dashboard/progress.ts';
import { goKey, stepForNeed } from '../dashboard/steps.ts';
import { actionHref, ownerOnly, unitPath } from '../dashboard/UnitsTable.tsx';
import { useConsoleT, type ConsoleKey } from '../i18n/index.ts';
import { BackLink } from '../review/ReviewLayout.tsx';
import { Action, card, fonts } from '../ui/controls.tsx';
import { useAnnounce } from '../ui/LiveRegion.tsx';
import { useOwnerLinks } from '../ui/owner-links.ts';
import { ErrorState, Loading, useIssueText } from '../ui/states.tsx';
import { unitChecklist } from './checklist.ts';
import { checkHref } from './links.ts';
import { StateMark } from './StateMark.tsx';
import { useUnit } from './useUnit.ts';

export function UnitOverview({ courseId, unitId }: { courseId: string; unitId: string }) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const owner = useOwnerLinks();
  const {
    status,
    unit: u,
    n,
    hasAudio,
    previewed,
    lessonsBlocked,
    reload,
  } = useUnit(courseId, unitId);
  if (!status) return <Loading />;
  if (!status.outcome.ok)
    return <ErrorState errors={status.outcome.errors} onRetry={() => void reload()} />;
  if (!u) return <ErrorState errors={[{ code: 'UNIT_NOT_FOUND', message: unitId }]} />;
  const steps = unitChecklist(u, { hasAudio, previewed });
  const { need } = unitProgress(u, hasAudio, previewed);
  const done = steps.filter((s) => s.state === 'done').length;
  const href = actionHref(courseId, unitId, need, stepForNeed(u, need));
  const redraft = owner
    ? (['items', 'sentences'] as const).filter(
        (id) => steps.find((s) => s.id === id)?.state === 'done',
      )
    : [];
  return (
    <View style={styles.page} testID="unit-overview">
      <BackLink />
      <View style={styles.titles}>
        <Text style={styles.eyebrow} color="accentText">
          {t('console.unit.eyebrow', { n, done, total: steps.length })}
        </Text>
        <Text role="heading" aria-level={1} style={styles.h1}>
          {u.title}
        </Text>
      </View>
      <View style={styles.next} role="region" aria-label={t('console.next.eyebrow')}>
        {need === 'released' || need === 'notReady' || need === 'systemFault' ? (
          <Text style={styles.body}>{t(`console.unit.end.${need}`)}</Text>
        ) : need === 'makeLessons' && owner ? (
          <MakeLessons
            courseId={courseId}
            unitId={unitId}
            n={n}
            again={u.lessons === 'outOfDate'}
            blocked={lessonsBlocked === 'templates'}
            onDone={() => void reload()}
          />
        ) : canAct(need, owner) && href ? (
          <Action
            variant="primary"
            label={t(goKey(u, need) as ConsoleKey, { n })}
            href={href}
            testID="unit-next"
          />
        ) : ownerOnly(need) ? (
          <Text style={styles.body} color="textMuted">
            {t('console.flow.waitingOwner', {
              step: t(`console.flow.ownerStep.${need}` as ConsoleKey, { n }),
            })}
          </Text>
        ) : null}
      </View>
      <View role="list" aria-label={t('console.unit.stepsLabel', { n })} style={styles.list}>
        {steps.map((s, i) => {
          const to = checkHref(courseId, unitId, s, owner);
          const name = t(`console.check.name.${s.id}`);
          return (
            <View
              key={s.id}
              role="listitem"
              testID={`check-${s.id}`}
              {...({ dataSet: { state: s.state } } as object)}
              style={[styles.row, i > 0 && styles.rule]}
            >
              <StateMark state={s.state} />
              <View style={styles.rowText}>
                <Text style={styles.name}>{name}</Text>
                <Text style={styles.detail} color="textMuted">
                  {t(`console.check.detail.${s.detail}` as ConsoleKey, s.values as never)}
                </Text>
              </View>
              <Text
                style={styles.state}
                color={
                  s.state === 'fault'
                    ? 'incorrect'
                    : s.state === 'done'
                      ? 'correct'
                      : s.state === 'notYet'
                        ? 'textMuted'
                        : 'accentText'
                }
              >
                {t(`console.check.state.${s.state}`)}
              </Text>
              {to && s.state !== 'notYet' && s.state !== 'done' && s.state !== 'fault' ? (
                <Action
                  size="m"
                  label={t('console.unit.open')}
                  accessibilityLabel={t('console.unit.openStep', { step: name })}
                  href={to}
                />
              ) : null}
            </View>
          );
        })}
      </View>
      {redraft.length ? (
        <View role="region" aria-labelledby="redraft" style={styles.again} testID="unit-redraft">
          <Text role="heading" aria-level={2} nativeID="redraft" style={styles.name}>
            {t('console.unit.redraft.title')}
          </Text>
          <Text style={styles.body} color="textMuted">
            {t('console.unit.redraft.body')}
          </Text>
          <View style={styles.actions}>
            {redraft.map((id) => (
              <Action
                key={id}
                size="m"
                label={t(`console.unit.redraft.${id}`)}
                href={`/owner${unitPath(courseId, unitId)}/draft?again=${id}`}
              />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** Makes the lessons from the approved content: no AI and no cost. The unit's goal and scenario are
 * asked for first, if they have not been approved. */
function MakeLessons({
  courseId,
  unitId,
  n,
  again,
  blocked,
  onDone,
}: {
  courseId: string;
  unitId: string;
  n: number;
  again: boolean;
  blocked: boolean;
  onDone: () => void;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const { review, state } = useAuth();
  const announce = useAnnounce();
  const issueText = useIssueText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  if (blocked) {
    const reviewer = state.kind === 'signedIn' ? state.session.reviewerId : '';
    return (
      <View role="note" style={styles.actionsColumn}>
        <Text style={styles.name}>{t('console.unit.lessons.blockedTitle')}</Text>
        <Text style={styles.body}>{t('console.unit.lessons.blocked')}</Text>
        <Text style={styles.code} {...({ dir: 'ltr' } as object)}>
          {t('console.unit.lessons.command', { reviewer })}
        </Text>
      </View>
    );
  }
  const make = async () => {
    setBusy(true);
    setError(undefined);
    const r = await review.makeLessons!(courseId, unitId);
    setBusy(false);
    const missing = r.outcome.errors.filter((e) => e.code === 'NOT_ENOUGH_SOURCES').length;
    if (!r.outcome.ok || !r.outcome.data) {
      return setError(
        missing ? t('console.unit.lessons.notEnough') : issueText(r.outcome.errors[0]),
      );
    }
    announce(t(r.outcome.data.made ? 'console.unit.lessons.made' : 'console.unit.lessons.texts'));
    onDone();
  };
  return (
    <View style={styles.actionsColumn}>
      <View style={styles.actions}>
        <Action
          variant="primary"
          label={t(again ? 'console.unit.lessons.again' : 'console.unit.lessons.make', { n })}
          busy={busy}
          busyLabel={t('console.unit.lessons.making')}
          onPress={() => void make()}
          testID="unit-next"
        />
      </View>
      <Text style={styles.detail} color="textMuted">
        {t('console.unit.lessons.free')}
      </Text>
      {error ? (
        <View role="alert">
          <Text color="incorrect">{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    page: { gap: t.space[6] },
    titles: { gap: t.space[1] },
    eyebrow: { fontFamily: f.semibold, fontSize: 13, lineHeight: 18, letterSpacing: 0.26 },
    h1: { fontFamily: f.display, fontSize: 30, lineHeight: 36 },
    next: { flexDirection: 'row', flexWrap: 'wrap' },
    body: { fontFamily: f.regular, fontSize: 16, lineHeight: 24 },
    list: card(t),
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: t.space[4],
      rowGap: t.space[2],
      minHeight: 72,
      paddingVertical: t.space[3],
      paddingHorizontal: t.space[5],
    },
    rule: { borderTopWidth: 1, borderTopColor: t.color.border },
    rowText: { flexGrow: 1, flexShrink: 1, flexBasis: 240, gap: 2 },
    name: { fontFamily: f.semibold, fontSize: 16, lineHeight: 22 },
    detail: { fontFamily: f.regular, fontSize: 14, lineHeight: 20 },
    state: { fontFamily: f.semibold, fontSize: 14, lineHeight: 20 },
    again: { ...card(t), padding: t.space[5], gap: t.space[2] },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space[3] },
    actionsColumn: { gap: t.space[2], flexShrink: 1 },
    code: {
      fontFamily: 'monospace',
      fontSize: 14,
      lineHeight: 20,
      padding: t.space[3],
      borderRadius: t.radius.s,
      backgroundColor: t.color.surfaceSunken,
    },
  });
};
