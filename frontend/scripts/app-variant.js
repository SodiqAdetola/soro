// The app variant (T065), shared by app.config.ts and metro.config.js. A build is a dev build
// only when SORO_APP_VARIANT=dev; anything else, including unset, is production. Outside dev
// builds Metro resolves the dev seed module and its generated data to empty modules, so neither
// the seed packs nor the dev signing key can reach a production bundle.

/** @param {Record<string, string | undefined>} env */
function appVariant(env) {
  return env.SORO_APP_VARIANT === 'dev' ? 'dev' : 'prod';
}

const DEV_ONLY = /(^|\/)dev-seed(\.generated)?(\.ts)?$/;

/** @param {string} moduleName an import specifier */
function isDevOnlyModule(moduleName) {
  return DEV_ONLY.test(moduleName);
}

/** A Metro `resolveRequest` that empties dev-only modules outside dev builds.
 * @param {'dev' | 'prod'} variant */
function devOnlyResolver(variant) {
  return (context, moduleName, platform) => {
    if (variant !== 'dev' && isDevOnlyModule(moduleName)) return { type: 'empty' };
    return context.resolveRequest(context, moduleName, platform);
  };
}

module.exports = { appVariant, isDevOnlyModule, devOnlyResolver };
