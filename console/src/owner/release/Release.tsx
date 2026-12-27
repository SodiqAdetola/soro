// Release a course (spec 002 T093; US9; FR-033, FR-034; research D14). Owner-only. The ready units,
// then a build (the commands' own checks), its plan (each pack with the version it replaces, and
// each refused unit with its issues), and Publish only after its own confirmation, every time.
// A refused build shows the commands' refusal as it is and cannot be published.
import { Button, Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider.tsx';
import type { Issue } from '../../gateway/bridge.ts';
import type { ReleasePlan } from '../../gateway/types.ts';
import { Modal } from '../../ui/Modal.tsx';
import { useConsoleT } from '../../i18n/index.ts';
import { useAnnounce } from '../../ui/LiveRegion.tsx';
import { useIssueText } from '../../ui/states.tsx';
import { StepDone } from '../../ui/StepDone.tsx';
import { useOwner } from '../context.tsx';

export function Release({ courseId }: { courseId: string }) {
  const t = useConsoleT();
  const { review } = useAuth();
  const owner = useOwner();
  const announce = useAnnounce();
  const issueText = useIssueText();
  const styles = useStyles(makeStyles);
  const [ready, setReady] = useState<string[]>();
  const [plan, setPlan] = useState<{ ok: boolean; data?: ReleasePlan; errors: Issue[] }>();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  /** Packs published in this visit: the step's completion state shows. */
  const [published, setPublished] = useState<number>();

  useEffect(() => {
    void review
      .status(courseId)
      .then((r) =>
        setReady((r.outcome.data?.units ?? []).filter((u) => u.ready).map((u) => u.unitId)),
      );
  }, [review, courseId]);

  const build = async () => {
    setBusy(true);
    setPlan(undefined);
    setMessage(undefined);
    const r = await owner.buildRelease(courseId);
    setBusy(false);
    setPlan({
      ok: r.outcome.ok,
      ...(r.outcome.data ? { data: r.outcome.data } : {}),
      errors: r.outcome.errors,
    });
  };
  const publish = async () => {
    const id = plan?.data?.buildId;
    if (!id) return;
    const packs = plan?.data?.packs.length ?? 0;
    setConfirming(false);
    // A build is published once: another publish needs a new build and confirmation.
    setPlan(undefined);
    setBusy(true);
    const r = await owner.publishRelease(id, true);
    setBusy(false);
    if (!r.outcome.ok) return setMessage(issueText(r.outcome.errors[0]));
    announce(t('console.release.published'));
    setPublished(packs);
  };

  return (
    <View style={styles.page}>
      <Text variant="title" role="heading">
        {t('console.release.title', { courseId })}
      </Text>
      {published !== undefined ? (
        <StepDone courseId={courseId} finished={{ screen: 'release', packs: published }} />
      ) : null}
      <Text>
        {ready?.length
          ? t('console.release.ready', { units: ready.join(', ') })
          : t('console.release.noneReady')}
      </Text>
      <View style={styles.row}>
        <Button
          label={busy ? t('console.release.building') : t('console.release.build')}
          disabled={busy}
          onPress={() => void build()}
        />
      </View>
      {plan ? (
        <View role="region" aria-label={t('console.release.plan')} style={styles.plan}>
          <Text variant="bodyStrong" role="heading" aria-level={2}>
            {t('console.release.plan')}
          </Text>
          {(plan.data?.packs ?? []).map((p) => (
            <Text key={p.packId}>
              {p.fromVersion !== undefined
                ? t('console.release.pack', {
                    packId: p.packId,
                    from: p.fromVersion,
                    to: p.toVersion,
                    items: p.items,
                    clips: p.clips,
                  })
                : t('console.release.newPack', {
                    packId: p.packId,
                    to: p.toVersion,
                    items: p.items,
                    clips: p.clips,
                  })}
            </Text>
          ))}
          {(plan.data?.refused ?? []).map((u) => (
            <View
              key={u.unitId}
              role="group"
              aria-label={t('console.release.refused', { unitId: u.unitId })}
            >
              <Text color="incorrect">{t('console.release.refused', { unitId: u.unitId })}</Text>
              {u.issues.map((i, n) => (
                <Text key={n} variant="bodyS">
                  {t('console.release.issue', { code: i.code, message: i.message ?? '' })}
                </Text>
              ))}
            </View>
          ))}
          {!plan.ok ? (
            <View role="alert">
              <Text color="incorrect">
                {t('console.release.failed', { codes: plan.errors.map((e) => e.code).join(', ') })}
              </Text>
            </View>
          ) : null}
          {plan.ok && plan.data?.buildId ? (
            <>
              {plan.data.expiresAt ? (
                <Text variant="bodyS" color="textMuted">
                  {t('console.release.expires', { time: plan.data.expiresAt.slice(11, 16) })}
                </Text>
              ) : null}
              <Button label={t('console.release.publish')} onPress={() => setConfirming(true)} />
            </>
          ) : null}
        </View>
      ) : null}
      {message ? (
        <View role="alert">
          <Text color="incorrect">{message}</Text>
        </View>
      ) : null}
      {confirming && plan?.data ? (
        <Modal title={t('console.release.confirmTitle')} onClose={() => setConfirming(false)}>
          <Text>{t('console.release.confirmBody')}</Text>
          {plan.data.packs.map((p) => (
            <Text key={p.packId} variant="bodyS">
              {p.packId}
            </Text>
          ))}
          <View style={styles.actions}>
            <Button
              label={t('console.release.cancel')}
              variant="ghost"
              onPress={() => setConfirming(false)}
            />
            <Button
              label={
                busy
                  ? t('console.release.publishing')
                  : t('console.release.confirm', { count: plan.data.packs.length })
              }
              disabled={busy}
              onPress={() => void publish()}
            />
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: { gap: t.space[4] },
    row: { flexDirection: 'row', gap: t.space[3] },
    plan: {
      gap: t.space[2],
      padding: t.space[4],
      backgroundColor: t.color.surface,
      borderRadius: t.radius.m,
      borderWidth: 1,
      borderColor: t.color.border,
    },
    actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: t.space[2] },
  });
