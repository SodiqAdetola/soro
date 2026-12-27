// Metro configuration for the review console (spec 002 T011). Expo's defaults handle the pnpm
// monorepo: workspace packages (@soro/frontend, @soro/engine, @soro/content-schema) are resolved
// and watched. The console reuses the learner app's components through @soro/frontend's subpath
// exports, which never import the app's storage (eslint.config.js "lesson runner boundary").
const { getDefaultConfig } = require('expo/metro-config');

module.exports = getDefaultConfig(__dirname);
