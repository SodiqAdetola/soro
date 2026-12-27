// Network state for downloads (Wi-Fi only, FR-059) and sync triggers (on reconnect, T080), via
// expo-network.
import * as Network from 'expo-network';
import type { NetworkState } from '../packs/manager.ts';

function toState(s: Network.NetworkState): NetworkState {
  const connected = s.isConnected === true && s.isInternetReachable !== false;
  const type =
    s.type === Network.NetworkStateType.WIFI || s.type === Network.NetworkStateType.ETHERNET
      ? 'wifi'
      : s.type === Network.NetworkStateType.CELLULAR
        ? 'cellular'
        : s.type === Network.NetworkStateType.NONE
          ? 'none'
          : s.type === Network.NetworkStateType.UNKNOWN || s.type === undefined
            ? 'unknown'
            : 'other';
  return { connected, type };
}

export async function currentNetwork(): Promise<NetworkState> {
  try {
    return toState(await Network.getNetworkStateAsync());
  } catch {
    return { connected: false, type: 'unknown' };
  }
}

/** Calls `onOnline` each time the device goes from offline to online. Returns an unsubscribe. */
export function onReconnect(onOnline: () => void): () => void {
  let online: boolean | undefined;
  const sub = Network.addNetworkStateListener((e) => {
    const now = toState(e).connected;
    if (now && online === false) onOnline();
    online = now;
  });
  void currentNetwork().then((s) => {
    online ??= s.connected;
  });
  return () => sub.remove();
}
