// Spike R-07 probe (throwaway; see README.md). Copy to frontend/app/r07.tsx locally, never commit.
// Writes a marker to secure storage on first launch with the same options as the app's session
// store, and shows on every launch whether a marker survived.
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { Button, Platform, Text, View } from 'react-native';

const KEY = 'soro.r07.marker';
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

type Found = { marker: string; writtenAt: string; survived: boolean };

export default function ReinstallProbe() {
  const [found, setFound] = useState<Found | { error: string }>();

  useEffect(() => {
    void (async () => {
      try {
        const existing = await SecureStore.getItemAsync(KEY, OPTIONS);
        if (existing) {
          setFound({ ...(JSON.parse(existing) as Omit<Found, 'survived'>), survived: true });
          return;
        }
        const value = { marker: Crypto.randomUUID(), writtenAt: new Date().toISOString() };
        await SecureStore.setItemAsync(KEY, JSON.stringify(value), OPTIONS);
        setFound({ ...value, survived: false });
      } catch (e) {
        setFound({ error: String(e) });
      }
    })();
  }, []);

  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 12 }}>
      <Text style={{ fontSize: 22, fontWeight: '600' }}>R-07 reinstall probe</Text>
      <Text>
        {Platform.OS} {String(Platform.Version)}
      </Text>
      {!found ? (
        <Text>Reading…</Text>
      ) : 'error' in found ? (
        <Text>Error: {found.error}</Text>
      ) : (
        <>
          <Text>
            {found.survived
              ? 'FOUND a marker from before: it survived.'
              : 'No marker: wrote a new one.'}
          </Text>
          <Text selectable>Marker: {found.marker}</Text>
          <Text>Written at: {found.writtenAt}</Text>
        </>
      )}
      <Button
        title="Clear marker"
        onPress={() =>
          void SecureStore.deleteItemAsync(KEY, OPTIONS).then(() => setFound(undefined))
        }
      />
    </View>
  );
}
