// The console's polite live region (spec 002 T034; contracts/console-ui.md "Accessibility"):
// decisions and other results are announced once and shown briefly, only after the bridge said
// they were recorded.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

type Announce = (message: string) => void;
const LiveContext = createContext<Announce>(() => {});
export const useAnnounce = () => useContext(LiveContext);

export function LiveRegion({ children, holdMs = 4000 }: { children: ReactNode; holdMs?: number }) {
  const [message, setMessage] = useState('');
  const styles = useStyles(makeStyles);
  const announce = useCallback<Announce>((m) => setMessage(m), []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), holdMs);
    return () => clearTimeout(timer);
  }, [message, holdMs]);
  return (
    <LiveContext.Provider value={announce}>
      {children}
      <View
        role="status"
        aria-live="polite"
        testID="live-region"
        style={message ? styles.toast : styles.hidden}
      >
        {message ? <Text variant="bodyS">{message}</Text> : null}
      </View>
    </LiveContext.Provider>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    // docs/design/README.md "Live-region message".
    toast: {
      position: 'absolute',
      bottom: t.space[5],
      end: t.space[5],
      backgroundColor: t.color.surface,
      borderColor: t.color.borderStrong,
      borderWidth: 1,
      borderRadius: t.radius.m,
      paddingVertical: t.space[2],
      paddingHorizontal: t.space[4],
    },
    hidden: { position: 'absolute', width: 1, height: 1, overflow: 'hidden' },
  });
