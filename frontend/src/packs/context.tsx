// Content dependencies for screens: where packs are stored, which keys are trusted, and the
// start-up preparation (the dev seed in dev builds). In the app these are expo-file-system, the
// app's trusted keys and prepareContent; tests supply an in-memory store and their own keys.
import type { TrustedKey } from '@soro/content-schema';
import { createContext, useContext, type ReactNode } from 'react';
import type { Db } from '../db/index.ts';
import { expoPackStore } from './expo-file-source.ts';
import { prepareContent } from './prepare.ts';
import type { PackStore } from './store.ts';
import { appTrustedKeys } from './trusted-keys.ts';

export type ContentEnv = {
  store: PackStore;
  trustedKeys: readonly TrustedKey[];
  prepare: (db: Db, store: PackStore) => Promise<void>;
};

const ContentContext = createContext<ContentEnv | null>(null);

export function ContentProvider({ env, children }: { env: ContentEnv; children: ReactNode }) {
  return <ContentContext.Provider value={env}>{children}</ContentContext.Provider>;
}

let appEnv: ContentEnv | undefined;
const defaultEnv = (): ContentEnv =>
  (appEnv ??= { store: expoPackStore, trustedKeys: appTrustedKeys(), prepare: prepareContent });

export const useContentEnv = (): ContentEnv => useContext(ContentContext) ?? defaultEnv();
