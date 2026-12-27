// A course's units on the dashboard (spec 002 T061; US3; docs/design/README.md "Data table"): each
// unit's review state counts (items and sentences together, clips apart), its spot check and
// whether it is ready, with links to its text and audio review and, for the maintainer, to draft
// it. A unit of the plan not generated yet is marked so. j/k move between rows.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import type { StateCounts, UnitStatus } from '../gateway/types.ts';
import { useConsoleT, type ConsoleKey } from '../i18n/index.ts';

const sum = (a: StateCounts, b: StateCounts, k: keyof StateCounts) => a[k] + b[k];

const COLUMNS: [keyof StateCounts, ConsoleKey][] = [
  ['inReview', 'console.dashboard.col.inReview'],
  ['changesRequested', 'console.dashboard.col.changes'],
  ['drafted', 'console.dashboard.col.drafted'],
  ['approved', 'console.dashboard.col.approved'],
  ['voiced', 'console.dashboard.col.voiced'],
  ['released', 'console.dashboard.col.released'],
];

export function UnitsTable({
  courseId,
  units,
  ownerLinks = false,
}: {
  courseId: string;
  units: UnitStatus[];
  /** The maintainer's Draft link on each row (owner-links.ts). */
  ownerLinks?: boolean;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const header = (key: ConsoleKey, numeric = false) => (
    <View role="columnheader" style={[styles.cell, styles.head, numeric && styles.num]} key={key}>
      <Text variant="label" color="textMuted">
        {t(key)}
      </Text>
    </View>
  );
  return (
    <View
      role="table"
      aria-label={t('console.dashboard.tableLabel', { courseId })}
      style={styles.table}
    >
      <View role="row" style={styles.row}>
        {header('console.dashboard.col.unit')}
        {COLUMNS.map(([, key]) => header(key, true))}
        {header('console.dashboard.col.clips', true)}
        {header('console.dashboard.col.spotCheck')}
        {header('console.dashboard.col.ready')}
        {header('console.dashboard.col.open')}
      </View>
      {units.map((u) => (
        <View role="row" key={u.unitId} style={styles.row} testID={`unit-${u.unitId}`}>
          <View role="rowheader" style={[styles.cell, styles.unit]}>
            <Text>{t('console.dashboard.unit', { unitId: u.unitId, title: u.title })}</Text>
            {!u.generated ? (
              <Text variant="bodyS" color="textMuted">
                {t('console.dashboard.notGenerated')}
              </Text>
            ) : null}
            {!u.sectionApproved ? (
              <Text variant="bodyS" color="incorrect">
                {t('console.dashboard.sectionNotApproved')}
              </Text>
            ) : null}
          </View>
          {COLUMNS.map(([k]) => (
            <View role="cell" key={k} style={[styles.cell, styles.num]}>
              <Text>{String(sum(u.counts.items, u.counts.sentences, k))}</Text>
            </View>
          ))}
          <View role="cell" style={[styles.cell, styles.num]}>
            <Text>{String(u.counts.clips.inReview)}</Text>
          </View>
          <View role="cell" style={styles.cell}>
            <Text variant="bodyS" color={u.spotCheck.coversCurrentScope ? 'text' : 'textMuted'}>
              {u.spotCheck.coversCurrentScope
                ? t('console.dashboard.spotCovered', { at: (u.spotCheck.at ?? '').slice(0, 10) })
                : u.spotCheck.at
                  ? t('console.dashboard.spotStale')
                  : t('console.dashboard.spotNone')}
            </Text>
          </View>
          <View role="cell" style={styles.cell}>
            <Text variant="label" color={u.ready ? 'correct' : 'textMuted'}>
              {u.ready ? t('console.dashboard.ready') : t('console.dashboard.notReady')}
            </Text>
          </View>
          <View role="cell" style={[styles.cell, styles.links]}>
            <Link
              href={`/c/${encodeURIComponent(courseId)}/u/${encodeURIComponent(u.unitId)}/text`}
              aria-label={t('console.dashboard.textLink', { unitId: u.unitId })}
              style={styles.link}
            >
              <Text color="link">{t('console.dashboard.text')}</Text>
            </Link>
            <Link
              href={`/c/${encodeURIComponent(courseId)}/u/${encodeURIComponent(u.unitId)}/audio`}
              aria-label={t('console.dashboard.audioLink', { unitId: u.unitId })}
              style={styles.link}
            >
              <Text color="link">{t('console.dashboard.audio')}</Text>
            </Link>
            <Link
              href={`/c/${encodeURIComponent(courseId)}/u/${encodeURIComponent(u.unitId)}/spot-check`}
              aria-label={t('console.dashboard.spotLink', { unitId: u.unitId })}
              style={styles.link}
            >
              <Text color="link">{t('console.dashboard.spot')}</Text>
            </Link>
            {ownerLinks ? (
              <Link
                href={`/owner/c/${encodeURIComponent(courseId)}/u/${encodeURIComponent(u.unitId)}/draft`}
                aria-label={t('console.dashboard.draftLink', { unitId: u.unitId })}
                style={styles.link}
              >
                <Text color="link">{t('console.dashboard.draft')}</Text>
              </Link>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    table: {
      backgroundColor: t.color.surface,
      borderRadius: t.radius.m,
      borderWidth: 1,
      borderColor: t.color.border,
    },
    row: {
      flexDirection: 'row',
      borderBottomWidth: 1,
      borderBottomColor: t.color.border,
      alignItems: 'center',
    },
    head: { backgroundColor: t.color.surfaceSunken },
    cell: { paddingVertical: t.space[2], paddingHorizontal: t.space[3], flex: 1, minHeight: 24 },
    unit: { flex: 3 },
    num: { alignItems: 'flex-end' },
    links: { flexDirection: 'row', gap: t.space[3] },
    link: { minHeight: 24, minWidth: 24, justifyContent: 'center' },
  });
