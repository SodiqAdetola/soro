// T065: the dev-only pack seed. Seed packs go through the same verifyPack signature, hash and
// approval checks as real packs; a tampered or untrusted seed pack is refused. The production
// configuration contains neither the seed nor the dev key.
import { migrate } from '../../src/db/index.ts';
import { devTrustedKeys, installDevSeed, type DevSeed } from '../../src/packs/dev-seed.ts';
import { loadInstalledCourses } from '../../src/packs/installed.ts';
import { TRUSTED_KEYS } from '../../src/packs/trusted-keys.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import { buildLessonPack, memoryStore, readFixture, testKey, toHex } from '../helpers/packs.ts';

const fx = readFixture('yo-from-en-dev');
const devKey = testKey('dev-local');

function seedOf(packs = ['l1', 'l2'].map((l) => buildLessonPack(fx, l, devKey))): DevSeed {
  return {
    trustedKey: devKey.trusted,
    packs: packs.map((p) => ({
      packId: p.packId,
      packVersion: p.packVersion,
      files: Object.fromEntries([...p.files].map(([k, v]) => [k, toHex(v)])),
    })),
  };
}

async function setup() {
  const db = memoryDb();
  await migrate(db);
  return { db, store: memoryStore() };
}

describe('installDevSeed', () => {
  it('installs the seed packs through verifyPack and records them', async () => {
    const { db, store } = await setup();
    const seed = seedOf();
    const report = await installDevSeed(db, store, devTrustedKeys(seed), seed);
    expect(report).toEqual({
      installed: ['yo-from-en-dev.u1.l1', 'yo-from-en-dev.u1.l2'],
      skipped: [],
      refused: [],
    });
    const rows = await db.getAllAsync<{ pack_id: string; path: string }>(
      'SELECT pack_id, path FROM packs ORDER BY pack_id',
    );
    // Recorded relative to the documents folder (T302).
    expect(rows.map((r) => r.path)).toEqual([
      'packs/yo-from-en-dev.u1.l1@1',
      'packs/yo-from-en-dev.u1.l2@1',
    ]);
    const [course] = await loadInstalledCourses({
      db,
      source: store,
      trustedKeys: devTrustedKeys(seed),
    });
    expect(course?.courseId).toBe('yo-from-en-dev');
    expect(course?.profile.languageCode).toBe('yo');
    expect(course?.baseProfile.languageCode).toBe('en');
    expect([...course!.lessons.keys()].sort()).toEqual(['l1', 'l2']);
  });

  it('skips packs already installed at the same version', async () => {
    const { db, store } = await setup();
    const seed = seedOf();
    await installDevSeed(db, store, devTrustedKeys(seed), seed);
    const again = await installDevSeed(db, store, devTrustedKeys(seed), seed);
    expect(again.installed).toEqual([]);
    expect(again.skipped).toHaveLength(2);
  });

  it('reinstalls a pack recorded at the same version whose files no longer read', async () => {
    const { db, store } = await setup();
    const seed = seedOf();
    await installDevSeed(db, store, devTrustedKeys(seed), seed);
    for (const p of seed.packs) store.dirs.delete(`mem://packs/${p.packId}@${p.packVersion}`);
    const opts = { db, source: store, trustedKeys: devTrustedKeys(seed) };
    expect(await loadInstalledCourses(opts)).toEqual([]);

    const report = await installDevSeed(db, store, devTrustedKeys(seed), seed);
    expect(report).toEqual({
      installed: ['yo-from-en-dev.u1.l1', 'yo-from-en-dev.u1.l2'],
      skipped: [],
      refused: [],
    });
    const [course] = await loadInstalledCourses(opts);
    expect([...course!.lessons.keys()].sort()).toEqual(['l1', 'l2']);
  });

  // Spec 002 FR-046: a test build of one unit is the only course the phone shows.
  it('a test build of a unit removes the packs of earlier runs, and only a test build does', async () => {
    const { db, store } = await setup();
    const packs = seedOf().packs;
    const both = { ...seedOf(), packs };
    await installDevSeed(db, store, devTrustedKeys(both), both);
    const ids = async () =>
      (await db.getAllAsync<{ pack_id: string }>('SELECT pack_id FROM packs ORDER BY pack_id')).map(
        (r) => r.pack_id,
      );
    const one = { ...both, packs: [packs[0]!] };
    await installDevSeed(db, store, devTrustedKeys(one), one);
    expect(await ids()).toHaveLength(2);
    await installDevSeed(db, store, devTrustedKeys(one), { ...one, only: true });
    expect(await ids()).toEqual(['yo-from-en-dev.u1.l1']);
    expect(store.dirs.has('mem://packs/yo-from-en-dev.u1.l2@1')).toBe(false);
    expect(store.dirs.has('mem://packs/yo-from-en-dev.u1.l1@1')).toBe(true);
  });

  it('refuses a tampered seed pack, records nothing and leaves no files', async () => {
    const { db, store } = await setup();
    const seed = seedOf();
    const lesson = seed.packs[0]!.files['lesson.json']!;
    seed.packs[0]!.files['lesson.json'] =
      lesson.slice(0, -2) + (lesson.endsWith('7d') ? '7e' : '7d');
    const report = await installDevSeed(db, store, devTrustedKeys(seed), seed);
    expect(report.refused).toEqual(['yo-from-en-dev.u1.l1']);
    expect(report.installed).toEqual(['yo-from-en-dev.u1.l2']);
    expect(store.dirs.has('mem://packs/yo-from-en-dev.u1.l1@1')).toBe(false);
    expect(
      await db.getFirstAsync("SELECT 1 FROM packs WHERE pack_id = 'yo-from-en-dev.u1.l1'"),
    ).toBeNull();
  });

  it('refuses seed packs signed by a key that is not trusted', async () => {
    const { db, store } = await setup();
    const seed = seedOf(['l1'].map((l) => buildLessonPack(fx, l, testKey('dev-local'))));
    const report = await installDevSeed(db, store, devTrustedKeys(seedOf()), seed);
    expect(report.refused).toEqual(['yo-from-en-dev.u1.l1']);
  });

  it('does nothing when no seed has been generated', async () => {
    const { db, store } = await setup();
    expect(await installDevSeed(db, store, TRUSTED_KEYS, null)).toEqual({
      installed: [],
      skipped: [],
      refused: [],
    });
  });
});

describe('production configuration', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const variant = require('../../scripts/app-variant.js') as {
    appVariant(env: Record<string, string | undefined>): 'dev' | 'prod';
    isDevOnlyModule(moduleName: string): boolean;
  };

  it('is the default: only SORO_APP_VARIANT=dev makes a dev build', () => {
    expect(variant.appVariant({})).toBe('prod');
    expect(variant.appVariant({ SORO_APP_VARIANT: 'production' })).toBe('prod');
    expect(variant.appVariant({ SORO_APP_VARIANT: 'dev' })).toBe('dev');
  });

  it('app.config.ts carries no seed and no dev key, only the variant', () => {
    const appConfig = (
      require('../../app.config.ts') as { default: (c: object) => { extra?: object } }
    ).default;
    const prev = process.env.SORO_APP_VARIANT;
    try {
      delete process.env.SORO_APP_VARIANT;
      const config = appConfig({ config: { name: 'Soro', slug: 'soro' } });
      expect(config.extra).toEqual({
        variant: 'prod',
        backendUrl: '',
        backendPublishableKey: '',
        // T094, T097: public, non-secret settings; OAuth providers are hidden by default.
        oauthProviders: [],
        supportEmail: '',
      });
      expect(JSON.stringify(config)).not.toMatch(/seed|devKey|dev-local|publicKey/i);
    } finally {
      if (prev === undefined) delete process.env.SORO_APP_VARIANT;
      else process.env.SORO_APP_VARIANT = prev;
    }
  });

  it('Metro resolves the seed module and its generated data to empty modules outside dev', () => {
    for (const m of [
      './dev-seed.ts',
      './dev-seed',
      './dev-seed.generated.ts',
      '../packs/dev-seed.ts',
    ]) {
      expect([m, variant.isDevOnlyModule(m)]).toEqual([m, true]);
    }
    for (const m of ['./store.ts', './dev-seeds.ts', 'dev-seed-ish']) {
      expect([m, variant.isDevOnlyModule(m)]).toEqual([m, false]);
    }
    const resolveRequest = (
      require('../../scripts/app-variant.js') as {
        devOnlyResolver(
          v: 'dev' | 'prod',
        ): (ctx: unknown, name: string, platform: string) => unknown;
      }
    ).devOnlyResolver;
    const ctx = { resolveRequest: () => ({ type: 'sourceFile', filePath: 'x' }) };
    expect(resolveRequest('prod')(ctx, './dev-seed.ts', 'ios')).toEqual({ type: 'empty' });
    expect(resolveRequest('dev')(ctx, './dev-seed.ts', 'ios')).toEqual({
      type: 'sourceFile',
      filePath: 'x',
    });
    expect(resolveRequest('prod')(ctx, './store.ts', 'ios')).toEqual({
      type: 'sourceFile',
      filePath: 'x',
    });
  });

  it('with the seed module empty (as in production), only release keys are trusted', () => {
    jest.isolateModules(() => {
      jest.doMock('../../src/packs/dev-seed.ts', () => ({}));
      const keys =
        require('../../src/packs/trusted-keys.ts') as typeof import('../../src/packs/trusted-keys.ts');
      expect(keys.appTrustedKeys()).toEqual(keys.TRUSTED_KEYS);
    });
  });
  /* eslint-enable @typescript-eslint/no-require-imports */
});

describe('the generated seed (when build-dev-seed has been run locally)', () => {
  const generated = (() => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return (require('../../src/packs/dev-seed.generated.ts') as { DEV_SEED: DevSeed }).DEV_SEED;
    } catch {
      return undefined;
    }
  })();

  (generated ? it : it.skip)('installs every pack and yields the fixture course', async () => {
    const { db, store } = await setup();
    const report = await installDevSeed(db, store, devTrustedKeys(generated), generated);
    expect(report.refused).toEqual([]);
    const [course] = await loadInstalledCourses({
      db,
      source: store,
      trustedKeys: devTrustedKeys(generated),
    });
    expect(course?.outline.sections[0]?.units[0]?.lessons).toEqual(['l1', 'l2', 'l3', 'r1']);
  });
});
