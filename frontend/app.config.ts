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
  extra: {
    ...config.extra,
    variant: appVariant(process.env),
    // The backend (contracts/backend-api.md). The publishable key is public by design; no
    // secret ever goes in the app. Unset means "no backend": the app works from installed packs.
    backendUrl: process.env.SORO_BACKEND_URL ?? '',
    backendPublishableKey: process.env.SORO_BACKEND_PUBLISHABLE_KEY ?? '',
    // Google and Apple sign-in stay hidden until their R-02 check passes (T094), e.g.
    // SORO_OAUTH_PROVIDERS=google. Apple is shown on iOS only.
    oauthProviders: (process.env.SORO_OAUTH_PROVIDERS ?? '')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean),
    // Where learners write for account recovery (FR-043). Unset shows the generic wording.
    supportEmail: process.env.SORO_SUPPORT_EMAIL ?? '',
  },
});
