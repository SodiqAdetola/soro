// T012 / R-01 spike: a self-check screen that proves each planned Expo Go module loads and works
// on a real device. Replaced by the real app scaffold in T038.
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Constants from 'expo-constants';
import { Image } from 'expo-image';
import { createAudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { getLocales } from 'expo-localization';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';

type Result = { name: string; ok: boolean; detail: string };

const checks: Record<string, () => Promise<string>> = {
  'expo-sqlite': async () => {
    const db = await SQLite.openDatabaseAsync(':memory:');
    const row = await db.getFirstAsync<{ x: number }>('SELECT 1 + 1 AS x');
    await db.closeAsync();
    if (row?.x !== 2) throw new Error(`got ${JSON.stringify(row)}`);
    return 'SELECT 1 + 1 = 2';
  },
  'expo-secure-store': async () => {
    await SecureStore.setItemAsync('r01', 'ok');
    const v = await SecureStore.getItemAsync('r01');
    await SecureStore.deleteItemAsync('r01');
    if (v !== 'ok') throw new Error(`got ${v}`);
    return 'set/get/delete';
  },
  'expo-file-system': async () => {
    const f = new File(Paths.document, 'r01.txt');
    await f.write('ọ́kọ̀');
    const text = await f.text();
    f.delete();
    if (text !== 'ọ́kọ̀') throw new Error(`got ${text}`);
    return 'write/read/delete in documents';
  },
  'expo-localization': async () => getLocales()[0]?.languageTag ?? 'no locale',
  'expo-audio': async () => {
    const p = createAudioPlayer(null);
    p.release();
    return 'player created and released';
  },
  'Hermes NFC': async () => {
    const ok = 'ọ́'.normalize('NFC') === 'ọ́';
    if (!ok) throw new Error('ọ + U+0301 did not compose');
    return 'ọ́ composes correctly';
  },
};

export default function App() {
  const [results, setResults] = useState<Result[]>([]);

  useEffect(() => {
    (async () => {
      const out: Result[] = [];
      for (const [name, run] of Object.entries(checks)) {
        try {
          out.push({ name, ok: true, detail: await run() });
        } catch (e) {
          out.push({ name, ok: false, detail: String(e) });
        }
      }
      setResults(out);
    })();
  }, []);

  const env = Constants.executionEnvironment;
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Soro R-01 check</Text>
      <Text>
        Environment: {env} {env === 'storeClient' ? '(Expo Go)' : ''}
      </Text>
      <Text>SDK: {Constants.expoConfig?.sdkVersion ?? 'unknown'}</Text>
      <View style={styles.row}>
        <Image source={require('./assets/icon.png')} style={styles.icon} />
        <Text>expo-image renders the icon on the left</Text>
      </View>
      {results.length === 0 && <Text>Running checks…</Text>}
      {results.map((r) => (
        <Text key={r.name} style={r.ok ? styles.pass : styles.fail}>
          {r.ok ? 'PASS' : 'FAIL'} {r.name}: {r.detail}
        </Text>
      ))}
      {results.length > 0 && (
        <Text style={styles.title}>
          {results.filter((r) => r.ok).length}/{results.length} passed
        </Text>
      )}
      <StatusBar style="auto" />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, paddingTop: 72, gap: 8, backgroundColor: '#fff' },
  title: { fontSize: 20, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  icon: { width: 40, height: 40 },
  pass: { color: '#106b21' },
  fail: { color: '#b00020', fontWeight: '600' },
});
