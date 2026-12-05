// R-04 Hermes test harness (tasks T010).
//
// Bundles each engine test file with esbuild, replacing `vitest` with `vitest-shim.ts`, then runs
// the bundle in the Hermes CLI and reports the results. The same test files also run in Node
// under Vitest, so every engine suite is checked in both runtimes.
//
// Usage:
//   pnpm test:hermes                       # all engine suites
//   pnpm test:hermes tests/unit/foo.test.ts
// Hermes binary: $HERMES_BIN, or the one built by build-hermes.sh for the pinned tag.
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const engineRoot = path.resolve(here, '../..');
const outDir = path.join(engineRoot, '.hermes-harness');

// Must match the tag in build-hermes.sh (React Native 0.88.1 / Expo SDK 58).
const HERMES_TAG = 'hermes-v260318099.0.5';

const SUITES = ['unit', 'property', 'synthetic', 'hermes'].map((d) => `tests/${d}/**/*.test.ts`);

interface Result {
  file: string;
  name?: string;
  status?: 'passed' | 'failed' | 'skipped';
  message?: string;
  done?: boolean;
}

function hermesBinary(): string {
  const fromEnv = process.env.HERMES_BIN;
  if (fromEnv) return fromEnv;
  const cached = path.join(homedir(), '.cache/soro/hermes', HERMES_TAG, 'build/bin/hermes');
  if (existsSync(cached)) return cached;
  console.error(
    `No Hermes binary found. Build it with engine/tests/hermes/build-hermes.sh, or set HERMES_BIN.`,
  );
  process.exit(2);
}

async function bundle(testFile: string): Promise<string> {
  const rel = path.relative(engineRoot, testFile);
  const result = await build({
    stdin: {
      contents: [
        `import ${JSON.stringify('./' + rel)};`,
        `import { __runHermesTests } from 'vitest';`,
        `__runHermesTests(${JSON.stringify(rel)});`,
      ].join('\n'),
      resolveDir: engineRoot,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    target: 'es2020',
    alias: { vitest: path.join(here, 'vitest-shim.ts') },
    logLevel: 'error',
  });
  const out = path.join(outDir, rel.replace(/[\\/]/g, '__').replace(/\.ts$/, '.js'));
  writeFileSync(out, result.outputFiles[0]!.text);
  return out;
}

function runInHermes(hermes: string, bundlePath: string, rel: string): Result[] {
  const proc = spawnSync(hermes, [bundlePath], { encoding: 'utf8' });
  const results: Result[] = [];
  for (const line of proc.stdout.split('\n')) {
    if (!line.startsWith('{')) continue;
    try {
      results.push(JSON.parse(line) as Result);
    } catch {
      // Not a harness line.
    }
  }
  if (!results.some((r) => r.done)) {
    results.push({
      file: rel,
      name: '(harness)',
      status: 'failed',
      message: `Hermes exited with ${proc.status} before finishing.\n${proc.stderr}`,
    });
  }
  return results;
}

async function main(): Promise<void> {
  const hermes = hermesBinary();
  const patterns = process.argv.length > 2 ? process.argv.slice(2) : SUITES;
  const files = patterns.flatMap((p) => globSync(p, { cwd: engineRoot })).sort();
  if (files.length === 0) {
    console.error('No test files matched.');
    process.exit(1);
  }
  mkdirSync(outDir, { recursive: true });

  console.log(`Hermes: ${hermes} (expected tag ${HERMES_TAG})\n`);
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  for (const rel of files) {
    // A file whose first line is `// @hermes-skip: <reason>` is Node-only (e.g. it reads source
    // files with node:fs) and is not bundled for Hermes.
    const firstLine = readFileSync(path.join(engineRoot, rel), 'utf8').split('\n', 1)[0] ?? '';
    if (firstLine.startsWith('// @hermes-skip')) {
      console.log(`- ${rel} (skipped: ${firstLine.replace(/^\/\/ @hermes-skip:?\s*/, '')})`);
      continue;
    }
    const results = runInHermes(hermes, await bundle(path.join(engineRoot, rel)), rel);
    for (const r of results) {
      if (r.done) continue;
      if (r.status === 'passed') passed++;
      if (r.status === 'skipped') skipped++;
      if (r.status === 'failed') {
        failed++;
        console.log(`  ✗ ${rel} > ${r.name}\n      ${r.message}`);
      }
    }
    console.log(`${results.some((r) => r.status === 'failed') ? '✗' : '✓'} ${rel}`);
  }
  console.log(`\nHermes: ${passed} passed, ${failed} failed, ${skipped} skipped`);
  process.exit(failed > 0 ? 1 : 0);
}

await main();
