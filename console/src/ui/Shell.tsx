// The console's frame (spec 002 T034; docs/design/console mockups): a sidebar with the main
// navigation, then the route. Review screens are reached with counts from the real status of the
// course shown: Text review and Audio review open the first unit with something waiting. Owner
// screens are listed for the maintainer only, where the build has them (owner-links.ts). The
// sidebar sits beside the route in a wide window and above it in a narrow one. `?` opens the
// keyboard help and `g d` goes to the dashboard.
import { Text } from '@soro/frontend/ui';
import { useStyles, useTheme, type Theme } from '@soro/frontend/theme';
import { Link, usePathname, useRouter } from 'expo-router';
import { createElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useConsoleDataOptional } from '../data/ConsoleData.tsx';
import { unitProgress } from '../dashboard/progress.ts';
import type { CourseStatus, CourseSummary } from '../gateway/types.ts';
import { useConsoleT } from '../i18n/index.ts';
import { Badge, fonts } from './controls.tsx';
import { Glyph, type ConsoleIcon } from './icons.tsx';
import { hover } from './hover.ts';
import { KeyboardHelp } from './KeyboardHelp.tsx';
import { initials, useNames } from './names.ts';
import { ThemeChoice } from './ThemeChoice.tsx';
import { useOwnerLinks } from './owner-links.ts';
import { isTyping } from './typing.ts';

type Item = {
  key: string;
  icon: ConsoleIcon;
  label: string;
  href?: string;
  badge?: number;
  current: boolean;
};

const unitHref = (courseId: string, unitId: string, screen: string) =>
  `/c/${encodeURIComponent(courseId)}/u/${encodeURIComponent(unitId)}/${screen}`;

/** Where Text review, Audio review and Spot checks lead, with their counts. */
function reviewTargets(course: CourseSummary | undefined, status: CourseStatus | undefined) {
  if (!course || !status) return {};
  // Units with something to open: generated, or drafted and waiting in review.
  const units = status.units.filter(
    (u) => u.generated || unitProgress(u, course.hasAudio !== false).started,
  );
  const sum = (f: (u: (typeof units)[number]) => number) => units.reduce((n, u) => n + f(u), 0);
  const first = (f: (u: (typeof units)[number]) => boolean) => units.find(f) ?? units[0];
  const textWaiting = sum((u) => u.counts.items.inReview + u.counts.sentences.inReview);
  const audioWaiting = sum((u) => u.counts.clips.inReview);
  const text = first((u) => u.counts.items.inReview + u.counts.sentences.inReview > 0);
  const audio = first((u) => u.counts.clips.inReview > 0);
  const spot = first((u) => unitProgress(u, course.hasAudio !== false).need === 'spotCheck');
  return {
    text: text && { href: unitHref(course.courseId, text.unitId, 'text'), count: textWaiting },
    audio:
      course.hasAudio === false
        ? undefined
        : audio && { href: unitHref(course.courseId, audio.unitId, 'audio'), count: audioWaiting },
    spot: spot && { href: unitHref(course.courseId, spot.unitId, 'spot-check') },
  };
}

export function Shell({ children }: { children: ReactNode }) {
  const t = useConsoleT();
  const auth = useAuth();
  const router = useRouter();
  const path = usePathname() ?? '';
  const styles = useStyles(makeStyles);
  const theme = useTheme();
  const names = useNames();
  const [help, setHelp] = useState(false);
  const main = useRef<HTMLElement | null>(null);
  const pendingG = useRef(false);
  const ownerLinks = useOwnerLinks();
  const data = useConsoleDataOptional();
  const ensure = data?.ensure;
  useEffect(() => ensure?.(), [ensure]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && help) return setHelp(false);
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '?') {
        e.preventDefault();
        return setHelp(true);
      }
      if (pendingG.current && e.key === 'd') {
        pendingG.current = false;
        return router.push('/');
      }
      pendingG.current = e.key === 'g';
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [help, router]);

  const session = auth.state.kind === 'signedIn' ? auth.state.session : undefined;
  const course = data?.course;
  const status = course ? data?.statuses[course.courseId]?.outcome.data : undefined;
  const targets = reviewTargets(course, status);
  const review: Item[] = [
    {
      key: 'dashboard',
      icon: 'dashboard',
      label: t('console.nav.dashboard'),
      href: '/',
      current: path === '/',
    },
    {
      key: 'text',
      icon: 'text',
      label: t('console.nav.text'),
      href: targets.text?.href,
      badge: targets.text?.count,
      current: /\/u\/[^/]+\/text$/.test(path),
    },
    ...(course?.hasAudio === false
      ? []
      : [
          {
            key: 'audio',
            icon: 'audio' as const,
            label: t('console.nav.audio'),
            href: targets.audio?.href,
            badge: targets.audio?.count,
            current: /\/u\/[^/]+\/audio$/.test(path),
          },
        ]),
    {
      key: 'spot',
      icon: 'spot',
      label: t('console.nav.spot'),
      href: targets.spot?.href,
      current: /\/u\/[^/]+\/spot-check$/.test(path),
    },
    {
      key: 'reports',
      icon: 'reports',
      label: t('console.nav.reports'),
      href: '/reports',
      current: path === '/reports',
    },
  ];
  const owner: Item[] = ownerLinks
    ? [
        {
          key: 'design',
          icon: 'design',
          label: t('console.nav.design'),
          href: '/owner/design',
          current: path === '/owner/design',
        },
        ...(course
          ? [
              {
                key: 'release',
                icon: 'release' as const,
                label: t('console.nav.release'),
                href: `/owner/c/${encodeURIComponent(course.courseId)}/release`,
                current: /^\/owner\/c\/[^/]+\/release$/.test(path),
              },
            ]
          : []),
      ]
    : [];

  return (
    <View style={styles.frame} testID="frame">
      {/* First on the page: past the sidebar to the screen's content (WCAG 2.4.1). */}
      {createElement(
        'a',
        {
          href: '#main',
          'data-skip': 'true',
          style: {
            padding: `${theme.space[2]}px ${theme.space[4]}px`,
            borderRadius: theme.radius.m,
            backgroundColor: theme.color.primary,
            color: theme.color.onPrimary,
            fontFamily: theme.type.bodyStrong.fontFamily,
            fontSize: 15,
            textDecoration: 'none',
          },
          onClick: (e: { preventDefault(): void }) => {
            e.preventDefault();
            main.current?.focus?.();
          },
        },
        t('console.nav.skip'),
      )}
      <View role="navigation" aria-label={t('console.nav.label')} style={styles.nav}>
        <View style={styles.brand}>
          <Text style={styles.wordmark}>{t('console.brand')}</Text>
          <Text style={styles.product} color="textMuted">
            {t('console.product')}
          </Text>
        </View>
        <NavGroup title={t('console.nav.reviewGroup')} items={review} />
        {owner.length ? <NavGroup title={t('console.nav.ownerGroup')} items={owner} /> : null}
        {session ? (
          <View style={styles.footer}>
            <View style={styles.who}>
              <View style={styles.avatar} aria-hidden>
                <Text style={styles.avatarText} color="onPrimarySubtle">
                  {initials(session.reviewerId)}
                </Text>
              </View>
              <View style={styles.whoText}>
                <Text style={styles.name} testID="reviewer-id">
                  {session.reviewerId}
                </Text>
                <Text style={styles.role} color="textMuted">
                  {t(session.isMaintainer ? 'console.nav.maintainer' : 'console.nav.reviewer', {
                    languages: session.languages.map(names.language).join(', '),
                  })}
                </Text>
              </View>
            </View>
            <ThemeChoice />
            <View style={styles.footLinks}>
              <Pressable
                role="button"
                onPress={() => setHelp(true)}
                style={styles.footLink}
                {...hover('link')}
              >
                <Text style={styles.footLinkText} color="link">
                  {t('console.nav.help')}
                </Text>
              </Pressable>
              <Pressable
                role="button"
                onPress={() => void auth.signOut()}
                style={styles.footLink}
                {...hover('link')}
              >
                <Text style={styles.footLinkText} color="link">
                  {t('console.nav.signOut')}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
      <View role="main" ref={main as never} tabIndex={-1} nativeID="main" style={styles.main}>
        <View style={styles.inner}>{children}</View>
      </View>
      {help ? <KeyboardHelp onClose={() => setHelp(false)} /> : null}
    </View>
  );
}

function NavGroup({ title, items }: { title: string; items: Item[] }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle} color="textMuted">
        {title}
      </Text>
      <View style={styles.items}>
        {items.map((it) => {
          const body = (
            <>
              <Glyph
                name={it.icon}
                color={it.current ? 'onPrimarySubtle' : it.href ? 'text' : 'textMuted'}
              />
              <Text
                style={[styles.itemText, it.current && styles.itemTextCurrent]}
                color={it.current ? 'onPrimarySubtle' : it.href ? 'text' : 'textMuted'}
              >
                {it.label}
              </Text>
              {it.badge ? <Badge count={it.badge} /> : null}
            </>
          );
          return it.href ? (
            <Link
              key={it.key}
              href={it.href as never}
              aria-current={it.current ? 'page' : undefined}
              testID={`nav-${it.key}`}
              style={[styles.item, it.current && styles.itemCurrent] as never}
              {...hover('quiet')}
            >
              {body}
            </Link>
          ) : (
            // Nothing to open yet (no unit generated): shown, not a link.
            <View
              key={it.key}
              style={[styles.item, it.current && styles.itemCurrent]}
              aria-disabled
              testID={`nav-${it.key}`}
            >
              {body}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    frame: {
      flexGrow: 1,
      flexShrink: 0,
      minHeight: '100vh',
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'stretch',
      alignContent: 'stretch',
      backgroundColor: t.color.bg,
    },
    nav: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 248,
      backgroundColor: t.color.surface,
      borderEndWidth: 1,
      borderEndColor: t.color.border,
      paddingVertical: t.space[6],
      paddingHorizontal: t.space[4],
      gap: t.space[6],
    },
    brand: { flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingHorizontal: 10 },
    wordmark: { fontFamily: f.display, fontSize: 30, lineHeight: 36 },
    product: { fontFamily: f.semibold, fontSize: 13, lineHeight: 18, letterSpacing: 0.26 },
    group: { gap: 6 },
    groupTitle: {
      fontFamily: f.semibold,
      fontSize: 12,
      lineHeight: 16,
      letterSpacing: 0.72,
      textTransform: 'uppercase',
      paddingHorizontal: t.space[3],
    },
    items: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space[1] },
    item: {
      display: 'flex',
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 200,
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[3],
      minHeight: 44,
      paddingHorizontal: t.space[3],
      borderRadius: t.radius.m,
      textDecorationLine: 'none',
    } as ViewStyle,
    itemCurrent: { backgroundColor: t.color.primarySubtle },
    itemText: { fontFamily: f.medium, fontSize: 15, lineHeight: 20 },
    itemTextCurrent: { fontFamily: f.semibold },
    footer: {
      marginTop: 'auto',
      borderTopWidth: 1,
      borderTopColor: t.color.border,
      paddingTop: t.space[4],
      paddingHorizontal: t.space[3],
      gap: 10,
    },
    who: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    whoText: { flexShrink: 1, minWidth: 0 },
    avatar: {
      width: 36,
      height: 36,
      borderRadius: t.radius.pill,
      backgroundColor: t.color.primarySubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: { fontFamily: f.semibold, fontSize: 13, lineHeight: 16 },
    name: { fontFamily: f.semibold, fontSize: 15, lineHeight: 20 },
    role: { fontFamily: f.regular, fontSize: 13, lineHeight: 18 },
    footLinks: { flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space[4], rowGap: 6 },
    footLink: { minHeight: 24, justifyContent: 'center' },
    footLinkText: {
      fontFamily: f.regular,
      fontSize: 14,
      lineHeight: 20,
      textDecorationLine: 'underline',
    },
    main: {
      flexGrow: 999,
      flexShrink: 1,
      flexBasis: 560,
      minWidth: 0,
      paddingTop: t.space[8],
      paddingBottom: 64,
      paddingHorizontal: 'clamp(20px, 4vw, 48px)' as never,
    },
    inner: { width: '100%', maxWidth: 1120, marginHorizontal: 'auto' },
  });
};
