// Metro configuration (T038). Expo's defaults already handle the pnpm monorepo (workspace packages
// such as @soro/engine are resolved and watched). Additionally:
// - `.sql` files are bundled as strings so migrations stay plain SQL (T046);
// - outside dev builds the dev pack seed is resolved to an empty module (T065).
const { getDefaultConfig } = require('expo/metro-config');
const { appVariant, devOnlyResolver } = require('./scripts/app-variant.js');

const config = getDefaultConfig(__dirname);
config.resolver.sourceExts.push('sql');
config.resolver.resolveRequest = devOnlyResolver(appVariant(process.env));
config.transformer.babelTransformerPath = require.resolve('./scripts/sql-babel-transformer.js');

module.exports = config;
