// The downloads screen (T081; FR-034, FR-039, FR-059, FR-060). Each lesson of the installed
// courses, in course order: downloaded lessons are marked "Available offline" (words and an
// icon, never colour alone) with a delete action; others show their size before download and a
// download button, with progress while it runs. Deleting removes only the pack: completions,
// unlocks and the in-progress attempt stay (pack manager, deleteDownload). Why a download could
// not start or stopped is said in words (Wi-Fi only, offline, storage, verification).
// Courses appear here once one of their lessons is installed; the course catalogue and first
// download come with onboarding (Phase 5). Built with the design system (FR-077, FR-078). It is
// pushed (from the course and from Settings), so it has a ScreenHeader with Back (T229).
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { backend } from '../../src/api/client.ts';
import { useDb } from '../../src/db/context.tsx';
import type { Db } from '../../src/db/index.ts';
import { useT } from '../../src/i18n/index.ts';
import { currentNetwork } from '../../src/net/network.ts';
import { useContentEnv, type ContentEnv } from '../../src/packs/context.tsx';
import { expoStagingStore } from '../../src/packs/expo-file-source.ts';
import { loadInstalledCourses } from '../../src/packs/installed.ts';
import {
  deleteDownload,
  downloadPack,
  type DownloadError,
  type DownloadResult,
  type PackTarget,
} from '../../src/packs/manager.ts';
import { backendPackRemote } from '../../src/packs/remote.ts';
import { completedUnitLessons } from '../../src/packs/restore.ts';
import { readProgress } from '../../src/sync/local-progress.ts';
import { useBack } from '../../src/navigation/useBack.ts';
import { unitsInOrder } from '@soro/content-schema';
import { Button } from '../../src/ui/Button.tsx';
import { Icon } from '../../src/ui/Icon.tsx';
import { ProgressBar } from '../../src/ui/ProgressBar.tsx';
import { ScreenHeader } from '../../src/ui/ScreenHeader.tsx';
import { Screen } from '../../src/ui/Screen.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { useStyles, useTheme, type Theme } from '../../src/ui/theme.tsx';

export type DownloadRow = {
  packId: string;
  lessonId: string;
  unit: number;
  order: number;
  installed: boolean;
  bytes: number;
  /** What `list_packs` offers for a lesson not yet downloaded; absent when offline. */
  target?: PackTarget;
  /** The lesson's unit is complete, so its reviews use this pack (T296; FR-105). */
  completedUnit?: boolean;
};

export interface DownloadsSource {
  list(): Promise<DownloadRow[]>;
  download(
    target: PackTarget,
    onProgress?: (received: number, total: number) => void,
  ): Promise<DownloadResult>;
  remove(packId: string): Promise<void>;
}

/** The app's source: installed courses, sizes from `list_packs` when online, the pack manager. */
export function appDownloadsSource(db: Db, env: ContentEnv): DownloadsSource {
  const remote = () => {
    const b = backend();
    return typeof b === 'string' ? undefined : backendPackRemote(b);
  };
  return {
    async list() {
      const courses = await loadInstalledCourses({
        db,
        source: env.store,
        trustedKeys: env.trustedKeys,
      });
      const sizes = new Map(
        (
          await db.getAllAsync<{ pack_id: string; bytes: number }>(
            'SELECT pack_id, bytes FROM packs',
          )
        ).map((r) => [r.pack_id, r.bytes]),
      );
      const rows: DownloadRow[] = [];
      const { completed } = await readProgress(db);
      for (const course of courses) {
        const kept = new Set(
          completedUnitLessons(course.outline, completed).map((x) => x.lessonId),
        );
        const offered = await remote()
          ?.listPacks(course.courseId)
          .catch(() => undefined);
        const byLesson = new Map((offered ?? []).map((p) => [p.lessonId, p]));
        const units = unitsInOrder(course.outline.sections);
        units.forEach((u, ui) =>
          u.lessons.forEach((lessonId, li) => {
            const installed = course.lessons.get(lessonId);
            const target = byLesson.get(lessonId);
            const packId =
              installed?.pack.manifest.packId ??
              target?.packId ??
              `${course.courseId}.${u.unitId}.${lessonId}`;
            rows.push({
              packId,
              lessonId,
              unit: ui + 1,
              order: li + 1,
              installed: !!installed,
              bytes: sizes.get(packId) ?? target?.totalBytes ?? 0,
              ...(target ? { target } : {}),
              ...(kept.has(lessonId) ? { completedUnit: true } : {}),
            });
          }),
        );
      }
      return rows;
    },
    async download(target, onProgress) {
      const r = remote();
      if (!r) return { ok: false, error: 'OFFLINE' };
      return downloadPack(
        {
          db,
          store: expoStagingStore,
          remote: r,
          network: currentNetwork,
          trustedKeys: env.trustedKeys,
        },
        target,
        { onProgress },
      );
    },
    remove: (packId) => deleteDownload(db, expoStagingStore, packId),
  };
}

type RowState = { progress?: { received: number; total: number }; error?: DownloadError };

export function DownloadsScreen({ source }: { source?: DownloadsSource }) {
  const t = useT();
  const db = useDb();
  const env = useContentEnv();
  const back = useBack();
  const theme = useTheme();
  const styles = useStyles(makeStyles);
  const [src] = useState(() => source ?? appDownloadsSource(db, env));
  const [rows, setRows] = useState<DownloadRow[] | null>(null);
  const [state, setState] = useState<Record<string, RowState>>({});
  /** The completed unit's lesson whose delete is being confirmed (T296). */
  const [confirming, setConfirming] = useState<string>();

  const reload = useCallback(async () => setRows(await src.list()), [src]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const size = (bytes: number) => t('downloads.size', { mb: bytes / 1_000_000 });
  const labelOf = (r: DownloadRow) => t('downloads.lesson', { unit: r.unit, order: r.order });

  const start = async (r: DownloadRow) => {
    if (!r.target) return;
    setState((s) => ({
      ...s,
      [r.packId]: { progress: { received: 0, total: r.target!.totalBytes } },
    }));
    const result = await src.download(r.target, (received, total) =>
      setState((s) => ({ ...s, [r.packId]: { progress: { received, total } } })),
    );
    setState((s) => ({ ...s, [r.packId]: result.ok ? {} : { error: result.error } }));
    await reload();
  };

  const remove = async (r: DownloadRow, confirmed = false) => {
    if (r.completedUnit && !confirmed) return setConfirming(r.packId);
    setConfirming(undefined);
    await src.remove(r.packId);
    await reload();
  };

  return (
    <Screen testID="downloads-screen">
      <ScreenHeader title={t('downloads.title')} onBack={back} />
      <ScrollView contentContainerStyle={styles.page}>
        <Text color="textMuted">{t('downloads.intro')}</Text>
        {rows === null ? (
          <ActivityIndicator accessibilityLabel={t('common.loading')} color={theme.color.primary} />
        ) : rows.length === 0 ? (
          <Text color="textMuted">{t('downloads.empty')}</Text>
        ) : (
          rows.map((r) => {
            const s = state[r.packId] ?? {};
            const label = labelOf(r);
            return (
              <View key={r.packId} style={styles.card} testID={`download-${r.lessonId}`}>
                <View style={styles.row}>
                  <Text variant="bodyStrong" style={styles.grow}>
                    {label}
                  </Text>
                  {r.bytes > 0 ? <Text color="textMuted">{size(r.bytes)}</Text> : null}
                </View>
                {r.installed ? (
                  <>
                    <View
                      style={styles.row}
                      accessible
                      accessibilityLabel={`${label}, ${t('downloads.available')}`}
                    >
                      <Icon name="offline" color="correct" />
                      <Text color="correct" variant="bodyStrong">
                        {t('downloads.available')}
                      </Text>
                    </View>
                    {confirming === r.packId ? (
                      <View style={styles.confirm} accessibilityLiveRegion="polite">
                        <Text>{t('downloads.reviewsUse')}</Text>
                        <Button
                          variant="secondary"
                          icon="delete"
                          label={t('downloads.deleteAnyway')}
                          onPress={() => void remove(r, true)}
                        />
                        <Button
                          variant="ghost"
                          label={t('downloads.keep')}
                          onPress={() => setConfirming(undefined)}
                        />
                      </View>
                    ) : (
                      <Button
                        variant="secondary"
                        icon="delete"
                        label={t('downloads.delete')}
                        accessibilityLabel={t('downloads.deleteA11y', { lesson: label })}
                        onPress={() => void remove(r)}
                      />
                    )}
                  </>
                ) : s.progress ? (
                  <ProgressBar
                    done={Math.round((s.progress.received / Math.max(s.progress.total, 1)) * 100)}
                    total={100}
                    showCount={false}
                    accessibilityLabel={`${t('downloads.downloading')}, ${label}`}
                  />
                ) : r.target ? (
                  <Button
                    icon="download"
                    label={t('downloads.download', { size: size(r.target.totalBytes) })}
                    accessibilityLabel={t('downloads.downloadA11y', {
                      lesson: label,
                      size: size(r.target.totalBytes),
                    })}
                    onPress={() => void start(r)}
                  />
                ) : (
                  <Text color="textMuted">{t('downloads.connect')}</Text>
                )}
                {s.error ? (
                  <View style={styles.row} accessibilityLiveRegion="polite">
                    <Icon name="alert" color="incorrect" />
                    <Text style={styles.grow}>{t(`downloads.error.${s.error}`)}</Text>
                  </View>
                ) : null}
              </View>
            );
          })
        )}
      </ScrollView>
    </Screen>
  );
}

export default function DownloadsRoute() {
  return <DownloadsScreen />;
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: {
      paddingHorizontal: t.space[5],
      paddingVertical: t.space[4],
      gap: t.space[4],
      flexGrow: 1,
    },
    card: {
      gap: t.space[3],
      padding: t.space[4],
      borderRadius: t.radius.l,
      backgroundColor: t.color.surface,
      boxShadow: t.shadow.raised,
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: t.space[2] },
    grow: { flex: 1 },
    confirm: { gap: t.space[2] },
  });
