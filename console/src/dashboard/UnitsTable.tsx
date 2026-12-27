// A course's units on the dashboard (spec 002 T061; US3; docs/design/console/Main.dc.html),
// grouped by section in plan order. Each unit shows its can-do, what it holds, where it stands on
// the six-step tracker and the one action it needs next; its other screens (text, audio, spot
// check and, for the maintainer, Draft) are in its "more actions" menu. A unit of the plan not
// generated yet is marked so. j/k move between rows (app/index.tsx).
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import type { UnitStatus } from '../gateway/types.ts';
import { useConsoleT, type ConsoleKey } from '../i18n/index.ts';
import { Action, card, Chip, fonts, Segment } from '../ui/controls.tsx';
import { Glyph } from '../ui/icons.tsx';
import { clickableRow } from '../ui/hover.ts';
import { Menu, type MenuItem } from '../ui/Menu.tsx';
import { STAGES, type Need, type UnitProgress } from './progress.ts';

export type UnitView = { unit: UnitStatus; progress: UnitProgress; n: number };

const enc = encodeURIComponent;

/** Where a unit's next action leads, and whether only the maintainer has it. */
export function actionHref(courseId: string, unitId: string, need: Need): string | undefined {
  const unit = `/c/${enc(courseId)}/u/${enc(unitId)}`;
  const draft = `/owner/c/${enc(courseId)}/u/${enc(unitId)}/draft`;
  switch (need) {
    case 'reviewText':
      return `${unit}/text`;
    case 'reviewAudio':
      return `${unit}/audio`;
    case 'spotCheck':
      return `${unit}/spot-check`;
    case 'draftItems':
    case 'draftSentences':
    case 'redoText':
    case 'voice':
      return draft;
    case 'release':
      return `/owner/c/${enc(courseId)}/release`;
    case 'released':
      return `/c/${enc(courseId)}/preview`;
    case 'notReady':
      return undefined;
  }
}

const OWNER_NEEDS: ReadonlySet<Need> = new Set([
  'draftItems',
  'draftSentences',
  'redoText',
  'voice',
  'release',
]);
export const ownerOnly = (need: Need) => OWNER_NEEDS.has(need);

/** The step's detail ("4 waiting"), or none. */
function detailKey(
  p: UnitProgress,
  u: UnitStatus,
): [ConsoleKey, Record<string, unknown>] | undefined {
  switch (p.need) {
    case 'reviewText':
    case 'redoText':
    case 'voice':
    case 'reviewAudio':
      return [`console.stage.detail.${p.need}`, { count: p.count }];
    case 'draftSentences':
    case 'notReady':
      return [`console.stage.detail.${p.need}`, {}];
    case 'draftItems':
      return u.sectionApproved ? undefined : ['console.stage.detail.designNotApproved', {}];
    case 'spotCheck':
      return u.spotCheck.at ? ['console.stage.detail.spotStale', {}] : undefined;
    case 'released':
      return u.released.packVersion !== undefined
        ? ['console.stage.detail.released', { version: u.released.packVersion }]
        : undefined;
    default:
      return undefined;
  }
}

export function UnitsTable({
  courseId,
  sectionIndex,
  units,
  nextUp,
  upNext,
  ownerLinks = false,
  hasAudio = true,
  menuFor,
  onMenu,
}: {
  courseId: string;
  sectionIndex: number;
  units: UnitView[];
  /** The unit number of the course's "Next up", if any. */
  nextUp?: number;
  /** The unit number labelled "Up next". */
  upNext?: number;
  ownerLinks?: boolean;
  hasAudio?: boolean;
  /** The unit whose menu is open. */
  menuFor?: string;
  onMenu: (unitId: string | undefined) => void;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text role="heading" aria-level={2} style={styles.sectionTitle}>
          {t('console.dashboard.section', { n: sectionIndex })}
        </Text>
        {units[0]?.unit.sectionLevel ? <Chip label={units[0].unit.sectionLevel} /> : null}
        <Text style={styles.sectionMeta} color="textMuted">
          {t('console.dashboard.sectionMeta', { count: units.length })}
        </Text>
      </View>
      <View
        role="list"
        aria-label={t('console.dashboard.unitsLabel', { n: sectionIndex })}
        style={styles.card}
      >
        {units.map((v, i) => (
          <UnitRow
            key={v.unit.unitId}
            view={v}
            first={i === 0}
            last={i === units.length - 1}
            courseId={courseId}
            current={v.n === nextUp}
            upNext={v.n === upNext}
            ownerLinks={ownerLinks}
            hasAudio={hasAudio}
            menuOpen={menuFor === v.unit.unitId}
            onMenu={(open) => onMenu(open ? v.unit.unitId : undefined)}
          />
        ))}
      </View>
    </View>
  );
}

function UnitRow({
  view: { unit: u, progress: p, n },
  first,
  last,
  courseId,
  current,
  upNext,
  ownerLinks,
  hasAudio,
  menuOpen,
  onMenu,
}: {
  view: UnitView;
  first: boolean;
  last: boolean;
  courseId: string;
  current: boolean;
  upNext: boolean;
  ownerLinks: boolean;
  hasAudio: boolean;
  menuOpen: boolean;
  onMenu: (open: boolean) => void;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const router = useRouter();
  const active = p.started || current;
  const stageName =
    p.stage >= STAGES.length
      ? t('console.stage.released')
      : active
        ? t(`console.stage.${STAGES[p.stage]!}`)
        : upNext
          ? t('console.stage.upNext')
          : t('console.stage.notStarted');
  const detail = active || p.need === 'released' ? detailKey(p, u) : undefined;
  const detailText = detail ? t(detail[0], detail[1] as never) : '';
  const href = actionHref(courseId, u.unitId, p.need);
  const showAction = !!href && (!ownerOnly(p.need) || ownerLinks);
  const actionLabel = t(`console.stage.action.${p.need as Exclude<Need, 'notReady'>}`);

  const enc2 = (s: string) => encodeURIComponent(s);
  const base = `/c/${enc2(courseId)}/u/${enc2(u.unitId)}`;
  const menu: MenuItem[] = [
    ...(u.generated || p.started
      ? [
          {
            key: 'text',
            label: t('console.dashboard.textItem'),
            accessibilityLabel: t('console.dashboard.textLink', { unitId: u.unitId }),
            href: `${base}/text`,
          },
          ...(hasAudio
            ? [
                {
                  key: 'audio',
                  label: t('console.dashboard.audioItem'),
                  accessibilityLabel: t('console.dashboard.audioLink', { unitId: u.unitId }),
                  href: `${base}/audio`,
                },
              ]
            : []),
          {
            key: 'spot',
            label: t('console.dashboard.spotItem'),
            accessibilityLabel: t('console.dashboard.spotLink', { unitId: u.unitId }),
            href: `${base}/spot-check`,
          },
        ]
      : []),
    ...(ownerLinks
      ? [
          {
            key: 'draft',
            label: t('console.dashboard.draftItem'),
            accessibilityLabel: t('console.dashboard.draftLink', { unitId: u.unitId }),
            href: `/owner/c/${enc2(courseId)}/u/${enc2(u.unitId)}/draft`,
          },
        ]
      : []),
  ];

  const meta = !u.generated
    ? t('console.dashboard.unitMetaNotDrafted', { unitId: u.unitId })
    : p.sentences
      ? t('console.dashboard.unitMetaSentences', {
          unitId: u.unitId,
          items: p.items,
          sentences: p.sentences,
        })
      : t('console.dashboard.unitMeta', { unitId: u.unitId, items: p.items });

  return (
    <View
      role="listitem"
      testID={`unit-${u.unitId}`}
      style={[
        styles.row,
        !first && styles.rowRule,
        first && styles.rowFirst,
        last && styles.rowLast,
        menuOpen && styles.rowRaised,
      ]}
      // The whole row opens its next step; its own link and menu keep theirs. Keyboard users reach
      // the same step through the row's action link.
      {...((showAction
        ? {
            ...clickableRow,
            onClick: (e: { target: EventTarget | null }) => {
              if ((e.target as Element | null)?.closest?.('a, [role="button"], [role="menu"]'))
                return;
              router.push(href as never);
            },
          }
        : {}) as object)}
    >
      <View style={styles.who}>
        <View style={[styles.num, current ? styles.numCurrent : styles.numIdle]}>
          <Text style={styles.numText} color={current ? 'onPrimary' : 'textMuted'}>
            {String(n)}
          </Text>
        </View>
        <View style={styles.whoText}>
          <Text style={styles.goal}>{u.title}</Text>
          <Text style={styles.meta} color="textMuted">
            {meta}
          </Text>
          {!u.sectionApproved ? (
            <Text style={styles.meta} color="incorrect">
              {t('console.dashboard.sectionNotApproved')}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={styles.track}>
        <View
          role="img"
          aria-label={
            detailText
              ? t('console.dashboard.trackerLabelDetail', {
                  n,
                  stage: stageName,
                  detail: detailText,
                })
              : t('console.dashboard.trackerLabel', { n, stage: stageName })
          }
          style={styles.segments}
        >
          {STAGES.map((s, i) => (
            <Segment
              key={s}
              height={6}
              state={i < p.stage ? 'done' : i === p.stage && active ? 'current' : 'todo'}
            />
          ))}
        </View>
        <Text style={styles.meta} color="textMuted" aria-hidden>
          <Text style={styles.stage}>{stageName}</Text>
          {detailText ? ` · ${detailText}` : ''}
        </Text>
      </View>
      <View style={styles.actions}>
        {showAction ? (
          <Action
            size="m"
            variant={current ? 'primary' : 'secondary'}
            label={actionLabel}
            accessibilityLabel={t('console.stage.actionLabel', { action: actionLabel, n })}
            href={href}
          />
        ) : null}
        {menu.length ? (
          <Menu
            label={t('console.dashboard.more', { n })}
            items={menu}
            open={menuOpen}
            onOpenChange={onMenu}
            triggerStyle={styles.more}
            tooltip
            trigger={<Glyph name="more" color="textMuted" />}
          />
        ) : (
          <View style={styles.morePlaceholder} />
        )}
      </View>
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    section: { gap: t.space[3] },
    head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
    sectionTitle: { fontFamily: f.semibold, fontSize: 20, lineHeight: 26 },
    sectionMeta: { fontFamily: f.regular, fontSize: 14, lineHeight: 20 },
    card: card(t),
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      rowGap: t.space[4],
      columnGap: t.space[6],
      paddingVertical: t.space[4],
      paddingHorizontal: t.space[5],
    },
    rowRule: { borderTopWidth: 1, borderTopColor: t.color.border },
    rowRaised: { zIndex: 10 },
    rowFirst: { borderTopLeftRadius: t.radius.l - 1, borderTopRightRadius: t.radius.l - 1 },
    rowLast: { borderBottomLeftRadius: t.radius.l - 1, borderBottomRightRadius: t.radius.l - 1 },
    who: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 320,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
    },
    num: {
      width: 36,
      height: 36,
      borderRadius: t.radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    numCurrent: { backgroundColor: t.color.primary },
    numIdle: { backgroundColor: t.color.surfaceSunken },
    numText: { fontFamily: f.semibold, fontSize: 15, lineHeight: 20 },
    whoText: { gap: 2, minWidth: 0, flexShrink: 1 },
    goal: { fontFamily: f.semibold, fontSize: 16, lineHeight: 22 },
    meta: { fontFamily: f.regular, fontSize: 13, lineHeight: 18 },
    stage: { fontFamily: f.semibold, fontSize: 13, lineHeight: 18 },
    track: { flexGrow: 0, flexShrink: 1, flexBasis: 240, gap: 6 },
    segments: { flexDirection: 'row', gap: t.space[1] },
    actions: { flexDirection: 'row', alignItems: 'center', gap: t.space[2], marginStart: 'auto' },
    more: {
      width: 44,
      height: 44,
      borderRadius: t.radius.m,
      alignItems: 'center',
      justifyContent: 'center',
    },
    morePlaceholder: { width: 44, height: 44 },
  });
};
