// Metro configuration for the review console (spec 002 T011, T035). Expo's defaults handle the
// pnpm monorepo: workspace packages (@soro/frontend, @soro/engine, @soro/content-schema) are
// resolved and watched. The console reuses the learner app's components through @soro/frontend's
// subpath exports, which never import the app's storage (eslint.config.js "lesson runner
// boundary"). A hosted build (SORO_CONSOLE_MODE=hosted) leaves every owner module out (hosted.js).
const { getDefaultConfig } = require('expo/metro-config');
const { hostedBlockList, isHosted } = require('./hosted.js');

const config = getDefaultConfig(__dirname);
if (isHosted()) {
  const existing = config.resolver.blockList;
  config.resolver.blockList = [
    ...(Array.isArray(existing) ? existing : existing ? [existing] : []),
    ...hostedBlockList(__dirname),
  ];
}

module.exports = config;
