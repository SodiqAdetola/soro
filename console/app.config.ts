// The review console's Expo config (spec 002 T011; research D2): a web-only Expo Router app,
// exported as static files (`expo export -p web`) that `soro console` serves on 127.0.0.1.
// SORO_CONSOLE_MODE=hosted builds the review-only console (FR-005a, FR-005b; T035).
import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Soro Review Console',
  slug: 'soro-console',
  version: '1.0.0',
  platforms: ['web'],
  userInterfaceStyle: 'automatic',
  scheme: 'soro-console',
  web: { output: 'static', bundler: 'metro' },
  plugins: [['expo-router', { root: './app' }]],
  experiments: { typedRoutes: false },
  extra: {
    ...config.extra,
    mode: process.env.SORO_CONSOLE_MODE === 'hosted' ? 'hosted' : 'local',
    // The backend for sign-in (supabase-js email code). The publishable key is public by design;
    // no secret ever goes in the console (FR-004).
    backendUrl: process.env.SORO_BACKEND_URL ?? '',
    backendPublishableKey: process.env.SORO_BACKEND_PUBLISHABLE_KEY ?? '',
  },
});
