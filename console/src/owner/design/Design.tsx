// Course design approvals (spec 002 T085; US7; FR-030; research D13). Owner-only. The spine's
// sections and settings, and each course plan's sections and names list: approved as it stands,
// changed since its approval (with what changed), or never approved. Approve runs the same command
// as the terminal, as the signed-in maintainer, and shows its refusal codes as they are.
import { Button, Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Result } from '../../gateway/bridge.ts';
import type { DesignView } from '../../gateway/types.ts';
import { useConsoleT } from '../../i18n/index.ts';
import { useAnnounce } from '../../ui/LiveRegion.tsx';
import { ErrorState, Loading } from '../../ui/states.tsx';
import { useOwner } from '../context.tsx';

const show = (v: unknown) =>
  v === undefined ? undefined : typeof v === 'string' ? v : JSON.stringify(v);

function Part({
  view,
  courseId,
  onChanged,
}: {
  view: DesignView;
  courseId?: string;
  onChanged: () => void;
}) {
  const t = useConsoleT();
  const owner = useOwner();
  const announce = useAnnounce();
  const styles = useStyles(makeStyles);
  const [refusal, setRefusal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const name = t(`console.design.kind.${view.kind}`, { id: view.id });
  const approve = async () => {
    setBusy(true);
    const r = await owner.approveDesign({
      kind: view.kind,
      ...(courseId ? { courseId } : {}),
      ...(view.kind === 'spineSettings' || view.kind === 'names' ? {} : { id: view.id }),
    });
    setBusy(false);
    if (!r.outcome.ok)
      return setRefusal(
        t('console.design.refused', { codes: r.outcome.errors.map((e) => e.code).join(', ') }),
      );
    setRefusal(undefined);
    announce(t('console.design.approvedNow', { part: name }));
    onChanged();
  };
  return (
    <View role="region" aria-label={name} style={styles.part}>
      <Text variant="bodyStrong" role="heading" aria-level={3}>
        {name}
      </Text>
      <Text color={view.approvedAsItStands ? 'correct' : 'textMuted'}>
        {view.approvedAsItStands
          ? t('console.design.approved')
          : view.changedSince
            ? t('console.design.changed')
            : t('console.design.never')}
      </Text>
      {view.changedSince?.map((c) => (
        <Text key={c.path} variant="bodyS">
          {t('console.design.change', {
            path: c.path,
            before: show(c.before) ?? t('console.design.none'),
            after: show(c.after) ?? t('console.design.none'),
          })}
        </Text>
      ))}
      {!view.approvedAsItStands ? (
        <Button
          label={busy ? t('console.design.approving') : t('console.design.approve', { part: name })}
          disabled={busy}
          onPress={() => void approve()}
        />
      ) : null}
      {refusal ? (
        <View role="alert">
          <Text color="incorrect">{refusal}</Text>
        </View>
      ) : null}
    </View>
  );
}

function Views({
  title,
  load,
  courseId,
}: {
  title: string;
  load: () => Promise<Result<DesignView[]>>;
  courseId?: string;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const [views, setViews] = useState<Result<DesignView[]>>();
  const refresh = useCallback(() => void load().then(setViews), [load]);
  useEffect(refresh, [refresh]);
  if (!views) return <Loading />;
  if (!views.outcome.data) return <ErrorState errors={views.outcome.errors} onRetry={refresh} />;
  return (
    <View style={styles.section}>
      <Text variant="title" role="heading" aria-level={2}>
        {title}
      </Text>
      {views.outcome.errors.length ? (
        <Text color="incorrect">
          {t('console.design.issues', {
            codes: views.outcome.errors.map((e) => e.code).join(', '),
          })}
        </Text>
      ) : null}
      {views.outcome.data.map((v) => (
        <Part
          key={`${v.kind}:${v.id}`}
          view={v}
          {...(courseId ? { courseId } : {})}
          onChanged={refresh}
        />
      ))}
    </View>
  );
}

export function Design({ courseIds }: { courseIds: string[] }) {
  const t = useConsoleT();
  const owner = useOwner();
  const styles = useStyles(makeStyles);
  const spine = useCallback(() => owner.designSpine(), [owner]);
  return (
    <View style={styles.page}>
      <Text variant="title" role="heading">
        {t('console.design.title')}
      </Text>
      <Views title={t('console.design.spine')} load={spine} />
      {courseIds.map((c) => (
        <PlanViews key={c} courseId={c} />
      ))}
    </View>
  );
}

function PlanViews({ courseId }: { courseId: string }) {
  const t = useConsoleT();
  const owner = useOwner();
  const load = useCallback(() => owner.designPlan(courseId), [owner, courseId]);
  return <Views title={t('console.design.plan', { courseId })} load={load} courseId={courseId} />;
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: { gap: t.space[5] },
    section: { gap: t.space[3] },
    part: {
      gap: t.space[1],
      padding: t.space[3],
      backgroundColor: t.color.surface,
      borderRadius: t.radius.m,
      borderWidth: 1,
      borderColor: t.color.border,
    },
  });
