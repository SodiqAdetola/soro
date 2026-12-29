// The review screens' frame (docs/design/console/TextReview.dc.html, AudioReview.dc.html): a
// way back to the dashboard, the pass and the unit, the screen's title and how much of the unit is
// decided; the current entry beside the unit's queue (beneath it in a narrow window); and the
// keyboard shortcuts in a line at the foot.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { Link } from 'expo-router';
import { createElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { hover } from '../ui/hover.ts';
import { useConsoleT } from '../i18n/index.ts';
import { card, fonts, Meter } from '../ui/controls.tsx';
import { Glyph } from '../ui/icons.tsx';

/** The way back to the dashboard, also above a review screen's loading, empty and error states. */
export function BackLink() {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  return (
    <Link href="/" style={styles.back as never}>
      <Glyph name="chevronBack" size={16} color="link" />
      <Text style={styles.backText} color="link">
        {t('console.text.back')}
      </Text>
    </Link>
  );
}

/** A review screen's state without entries (loading, empty, error), under the back link. */
export function ReviewState({ children }: { children: ReactNode }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.header}>
      <BackLink />
      {children}
    </View>
  );
}

export function ReviewHeader({
  eyebrow,
  title,
  done,
  total,
  rest,
  label,
}: {
  eyebrow: string;
  title: string;
  done: number;
  total: number;
  /** After the bold count: "reviewed · 4 left". */
  rest: string;
  /** The whole progress line, for screen readers. */
  label: string;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.header}>
      <BackLink />
      <View style={styles.titleRow}>
        <View style={styles.titles}>
          <Text style={styles.eyebrow} color="accentText">
            {eyebrow}
          </Text>
          <Text role="heading" aria-level={1} style={styles.h1}>
            {title}
          </Text>
        </View>
        <View style={styles.progress} role="img" aria-label={label}>
          <Text style={styles.progressText} color="textMuted">
            <Text style={styles.progressStrong}>{t('console.text.progress', { done, total })}</Text>{' '}
            {rest}
          </Text>
          <Meter value={total ? done / total : 0} />
        </View>
      </View>
    </View>
  );
}

/** The current entry and the unit's queue, side by side or stacked. */
export function ReviewColumns({ children }: { children: ReactNode }) {
  const styles = useStyles(makeStyles);
  return <View style={styles.columns}>{children}</View>;
}

export function EntryCard({
  children,
  label,
  regionRef,
}: {
  children: ReactNode;
  label: string;
  regionRef: { current: HTMLElement | null };
}) {
  const styles = useStyles(makeStyles);
  return (
    <View
      ref={regionRef as never}
      role="region"
      aria-label={label}
      tabIndex={-1}
      style={styles.entry}
    >
      {children}
    </View>
  );
}

export type QueueRow = {
  key: string;
  primary: ReactNode;
  secondary: string;
  state: 'decided' | 'requested' | 'current' | 'waiting';
  stateLabel: string;
  current: boolean;
  onPress: () => void;
};

export function Queue({ title, label, rows }: { title: string; label: string; rows: QueueRow[] }) {
  const styles = useStyles(makeStyles);
  // Beside the entry (wide window), the queue stays in view and scrolls on its own; stacked
  // under it (narrow), it is part of the page and scrolls with it.
  const { width } = useWindowDimensions();
  return (
    <View style={[styles.queue, width >= 1000 && styles.queueSticky]}>
      <Text role="heading" aria-level={2} style={styles.queueTitle}>
        {title}
      </Text>
      <View role="list" aria-label={label}>
        {rows.map((r) => (
          <View role="listitem" key={r.key}>
            <Pressable
              role="button"
              onPress={r.onPress}
              aria-current={r.current ? 'true' : undefined}
              style={[styles.queueRow, r.current && styles.queueRowCurrent]}
              {...hover('quiet')}
            >
              <StateMark state={r.state} label={r.stateLabel} />
              <View style={styles.queueText}>
                {r.primary}
                <Text style={styles.queueSecondary} color="textMuted" numberOfLines={1}>
                  {r.secondary}
                </Text>
              </View>
            </Pressable>
          </View>
        ))}
      </View>
    </View>
  );
}

function StateMark({ state, label }: { state: QueueRow['state']; label: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View role="img" aria-label={label} style={styles.mark}>
      {state === 'decided' ? (
        <Glyph name="check" size={18} color="correct" />
      ) : state === 'requested' ? (
        <Glyph name="cross" size={16} color="incorrect" />
      ) : (
        <View style={state === 'current' ? styles.dotNow : styles.dotWaiting} />
      )}
    </View>
  );
}

/** The screen's shortcuts in one line (all of them in the `?` help). */
export function ShortcutLegend({ items }: { items: [keys: string[], label: string][] }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.legend} testID="shortcut-legend">
      {items.map(([keys, label]) => (
        <Text key={label} style={styles.legendText} color="textMuted">
          {keys.map((k, i) => (
            <Text key={k}>
              {i ? ' / ' : ''}
              {createElement(
                'kbd',
                { style: { font: 'inherit' } },
                <Text style={styles.legendKey}>{k}</Text>,
              )}
            </Text>
          ))}{' '}
          {label}
        </Text>
      ))}
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    header: { gap: 10 },
    back: {
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 6,
      minHeight: 32,
      textDecorationLine: 'none',
    } as ViewStyle,
    backText: { fontFamily: f.semibold, fontSize: 15, lineHeight: 20 },
    titleRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      rowGap: t.space[3],
      columnGap: t.space[6],
    },
    titles: { gap: t.space[1] },
    eyebrow: { fontFamily: f.semibold, fontSize: 13, lineHeight: 18, letterSpacing: 0.26 },
    h1: { fontFamily: f.display, fontSize: 30, lineHeight: 36 },
    progress: { flexGrow: 0, flexShrink: 1, flexBasis: 280, gap: 6 },
    progressText: { fontFamily: f.regular, fontSize: 14, lineHeight: 20 },
    progressStrong: { fontFamily: f.semibold, color: t.color.text },
    columns: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: t.space[5],
      alignItems: 'flex-start',
      marginTop: t.space[6],
    },
    entry: {
      ...card(t),
      flexGrow: 2,
      flexShrink: 1,
      flexBasis: 520,
      minWidth: 0,
      padding: t.space[8],
      gap: 22,
    },
    queue: {
      ...card(t),
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 280,
      minWidth: 0,
      paddingTop: t.space[5],
      paddingHorizontal: t.space[2],
      paddingBottom: t.space[3],
    },
    queueSticky: {
      position: 'sticky' as ViewStyle['position'],
      top: t.space[6],
      maxHeight: 'calc(100vh - 48px)' as never,
      overflowY: 'auto',
    } as ViewStyle,
    queueTitle: {
      fontFamily: f.semibold,
      fontSize: 16,
      lineHeight: 22,
      marginBottom: t.space[2],
      paddingHorizontal: 14,
    },
    queueRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[3],
      minHeight: 44,
      paddingVertical: 6,
      paddingHorizontal: 14,
      borderRadius: t.space[3],
    },
    queueRowCurrent: { backgroundColor: t.color.primarySubtle },
    queueText: { minWidth: 0, flexShrink: 1 },
    queueSecondary: { fontFamily: f.regular, fontSize: 13, lineHeight: 18 },
    mark: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center' },
    dotNow: { width: 10, height: 10, borderRadius: t.radius.pill, backgroundColor: t.color.accent },
    dotWaiting: {
      width: 10,
      height: 10,
      borderRadius: t.radius.pill,
      borderWidth: 2,
      borderColor: t.color.borderStrong,
    },
    legend: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      rowGap: t.space[2],
      columnGap: t.space[5],
      marginTop: t.space[6],
    },
    legendText: { fontFamily: f.regular, fontSize: 13, lineHeight: 18 },
    legendKey: { fontFamily: f.semibold, color: t.color.text },
  });
};
