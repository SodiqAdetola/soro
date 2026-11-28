// Dynamic Expo config (T065). It extends app.json with the app variant only. The dev seed and
// the dev signing key are never part of the config: they live in a dev-only module that Metro
// empties outside dev builds (scripts/app-variant.js, metro.config.js).
import type { ConfigContext, ExpoConfig } from 'expo/config';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { appVariant } = require('./scripts/app-variant.js') as {
  appVariant(env: Record<string, string | undefined>): 'dev' | 'prod';
};

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: config.name ?? 'Soro',
  slug: config.slug ?? 'soro',
  extra: { ...config.extra, variant: appVariant(process.env) },
});
