// The dev seed installs whichever pack module the device loads first (T009 follow-up). Each case
// starts from a fresh module registry, loads one module first as a screen would, then runs the
// app's start-up path: prepareContent with the generated seed, then loadInstalledCourses with the
// app's own trusted keys (the release keys plus the seed's dev key). The generated seed is
// replaced by one built here from the dev fixture, so the test does not need `dev-seed`.
import type { DevSeed } from '../../src/packs/dev-seed.ts';
import type * as Installed from '../../src/packs/installed.ts';
import type * as Prepare from '../../src/packs/prepare.ts';
import { migrate } from '../../src/db/index.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import { buildLessonPack, memoryStore, readFixture, testKey, toHex } from '../helpers/packs.ts';

const fx = readFixture('yo-from-en-dev');
const devKey = testKey('dev-local');
const SEED: DevSeed = {
  trustedKey: devKey.trusted,
  packs: ['l1', 'l2'].map((l) => {
    const p = buildLessonPack(fx, l, devKey);
    return {
      packId: p.packId,
      packVersion: p.packVersion,
      files: Object.fromEntries([...p.files].map(([k, v]) => [k, toHex(v)])),
    };
  }),
};

// Every module in src/packs that the app imports, in the order a screen might load it first.
const FIRST = [
  'context.tsx',
  'reader.ts',
  'trusted-keys.ts',
  'store.ts',
  'dev-seed.ts',
  'prepare.ts',
  'installed.ts',
];

describe('the dev seed installs whatever module loads first', () => {
  it.each(FIRST)('loading %s first', async (first) => {
    let prepare!: typeof Prepare;
    let installed!: typeof Installed;
    /* eslint-disable @typescript-eslint/no-require-imports */
    jest.isolateModules(() => {
      jest.doMock('../../src/packs/dev-seed.generated.ts', () => ({ DEV_SEED: SEED }), {
        virtual: true,
      });
      require(`../../src/packs/${first}`);
      prepare = require('../../src/packs/prepare.ts');
      installed = require('../../src/packs/installed.ts');
    });
    /* eslint-enable @typescript-eslint/no-require-imports */
    const db = memoryDb();
    await migrate(db);
    const store = memoryStore();
    await prepare.prepareContent(db, store);
    const [course] = await installed.loadInstalledCourses({ db, source: store });
    expect(course?.courseId).toBe('yo-from-en-dev');
    expect([...course!.lessons.keys()].sort()).toEqual(['l1', 'l2']);
  });
});
