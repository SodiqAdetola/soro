// The console's polite live region (spec 002 T034; contracts/console-ui.md "Accessibility" and
// "Interaction"): decisions and other results are said once to screen readers, only after the
// bridge said they were recorded, and shown at the bottom end of the window until dismissed (or
// replaced by the next result). The region itself is always in the page, so it is announced.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { useConsoleT } from '../i18n/index.ts';
import { fonts } from './controls.tsx';
import { hover } from './hover.ts';

type Announce = (message: string) => void;
const LiveContext = createContext<Announce>(() => {});
export const useAnnounce = () => useContext(LiveContext);

export function LiveRegion({ children }: { children: ReactNode }) {
  const t = useConsoleT();
  const [message, setMessage] = useState('');
  const styles = useStyles(makeStyles);
  const announce = useCallback<Announce>((m) => setMessage(m), []);
  return (
    <LiveContext.Provider value={announce}>
      {children}
      <View
        style={message ? styles.toast : styles.hidden}
        {...({ dataSet: { toast: 'true' } } as object)}
      >
        <View role="status" aria-live="polite" testID="live-region" style={styles.message}>
          {message ? <Text style={styles.text}>{message}</Text> : null}
        </View>
        {message ? (
          <Pressable
            role="button"
            onPress={() => setMessage('')}
            style={styles.dismiss}
            testID="live-region-dismiss"
            {...hover('link')}
          >
            <Text style={styles.text} color="link">
              {t('console.toast.dismiss')}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </LiveContext.Provider>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    // docs/design/README.md "Live-region message".
    toast: {
      position: 'fixed' as ViewStyle['position'],
      bottom: t.space[5],
      end: t.space[5],
      zIndex: 45,
      maxWidth: 480,
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[4],
      backgroundColor: t.color.surface,
      borderColor: t.color.borderStrong,
      borderWidth: 1,
      borderRadius: t.radius.m,
      paddingVertical: t.space[2],
      paddingStart: t.space[4],
      paddingEnd: t.space[2],
      ...(t.shadow.raised ? { boxShadow: t.shadow.raised } : {}),
    } as ViewStyle,
    hidden: { position: 'absolute', width: 1, height: 1, overflow: 'hidden' },
    message: { flexShrink: 1 },
    text: { fontFamily: f.regular, fontSize: 15, lineHeight: 20 },
    dismiss: {
      minHeight: 32,
      minWidth: 32,
      justifyContent: 'center',
      paddingHorizontal: t.space[2],
    },
  });
};
