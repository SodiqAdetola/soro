// The console's frame (spec 002 T034): a header with the main navigation and the signed-in
// reviewer, the route beneath, the keyboard help (`?`) and `g d` to the dashboard.
import { Button, Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { Link, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useConsoleT } from '../i18n/index.ts';
import { KeyboardHelp } from './KeyboardHelp.tsx';
import { useOwnerLinks } from './owner-links.ts';
import { isTyping } from './typing.ts';

export function Shell({ children }: { children: ReactNode }) {
  const t = useConsoleT();
  const auth = useAuth();
  const router = useRouter();
  const styles = useStyles(makeStyles);
  const [help, setHelp] = useState(false);
  const pendingG = useRef(false);
  const ownerLinks = useOwnerLinks();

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
  return (
    <View style={styles.frame}>
      <View role="banner" style={styles.header}>
        <Text variant="bodyStrong">{t('console.title')}</Text>
        <View role="navigation" aria-label={t('console.nav.label')} style={styles.nav}>
          <Link href="/" style={styles.link}>
            <Text color="link">{t('console.nav.dashboard')}</Text>
          </Link>
          <Link href="/reports" style={styles.link}>
            <Text color="link">{t('console.nav.reports')}</Text>
          </Link>
          {ownerLinks ? (
            <Link href="/owner/design" style={styles.link}>
              <Text color="link">{t('console.nav.design')}</Text>
            </Link>
          ) : null}
        </View>
        <View style={styles.end}>
          {session ? (
            <Text variant="bodyS" color="textMuted">
              {t('console.nav.signedInAs', { reviewerId: session.reviewerId })}
            </Text>
          ) : null}
          <Button label={t('console.nav.help')} variant="ghost" onPress={() => setHelp(true)} />
          <Button
            label={t('console.nav.signOut')}
            variant="ghost"
            onPress={() => void auth.signOut()}
          />
        </View>
      </View>
      <View role="main" style={styles.main}>
        {children}
      </View>
      {help ? <KeyboardHelp onClose={() => setHelp(false)} /> : null}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    frame: { flex: 1, minHeight: '100%', backgroundColor: t.color.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[5],
      paddingHorizontal: t.space[5],
      paddingVertical: t.space[2],
      backgroundColor: t.color.surface,
      borderBottomWidth: 1,
      borderBottomColor: t.color.border,
    },
    nav: { flexDirection: 'row', gap: t.space[4] },
    link: { minHeight: 24, justifyContent: 'center' },
    end: { marginStart: 'auto', flexDirection: 'row', alignItems: 'center', gap: t.space[2] },
    main: { flex: 1, padding: t.space[5] },
  });
