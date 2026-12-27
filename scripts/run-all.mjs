#!/usr/bin/env node
// Runs several named commands one after another and keeps going when one fails, so a failure can
// never hide the result of a later suite. At the end it prints one summary of every result and
// exits 1 if any command failed (2 for a usage error).
//
// usage: node scripts/run-all.mjs "<name>=<command>" ["<name>=<command>" ...]
// Used by the root `test`, `lint` and `typecheck` scripts (package.json).
import { spawnSync } from 'node:child_process';

const suites = process.argv.slice(2).map((arg) => {
  const i = arg.indexOf('=');
  if (i <= 0) {
    console.error(`run-all: expected "<name>=<command>", got ${JSON.stringify(arg)}`);
    process.exit(2);
  }
  return { name: arg.slice(0, i), command: arg.slice(i + 1) };
});
if (suites.length === 0) {
  console.error('run-all: no suites given');
  process.exit(2);
}

const results = [];
for (const { name, command } of suites) {
  console.log(`\n━━ ${name}: ${command}`);
  const r = spawnSync(command, { shell: true, stdio: 'inherit' });
  const code = r.status ?? 1;
  results.push({ name, code, signal: r.signal });
}

console.log('\n━━ Summary');
for (const { name, code, signal } of results) {
  console.log(
    code === 0 ? `✓ ${name}` : `✗ ${name} (${signal ? `signal ${signal}` : `exit ${code}`})`,
  );
}
const failed = results.filter((r) => r.code !== 0);
console.log(
  failed.length === 0
    ? `all ${results.length} passed`
    : `${failed.length} of ${results.length} failed: ${failed.map((f) => f.name).join(', ')}`,
);
process.exit(failed.length === 0 ? 0 : 1);
