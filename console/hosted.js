// The hosted build's exclusions (spec 002 T035; research D3; FR-005a, FR-005b). A hosted console
// is review-only: the owner routes (app/owner/), owner modules (src/owner/) and the owner gateway
// are left out of the build entirely, so no owner code or route can be reached from it.
const path = require('node:path');

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Patterns for Metro's blockList, for files under `root`. */
function hostedBlockList(root) {
  const base = escapeRe(path.resolve(root) + path.sep);
  return [
    new RegExp(`^${base}app${escapeRe(path.sep)}owner(${escapeRe(path.sep)}.*)?$`),
    new RegExp(`^${base}src${escapeRe(path.sep)}owner(${escapeRe(path.sep)}.*)?$`),
    new RegExp(`^${base}src${escapeRe(path.sep)}gateway${escapeRe(path.sep)}owner\\.ts$`),
  ];
}

const isHosted = (env = process.env) => env.SORO_CONSOLE_MODE === 'hosted';

module.exports = { hostedBlockList, isHosted };
