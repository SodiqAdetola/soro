// Verifies the package-boundary rules in eslint.config.js (tasks T003, plan.md Structure decision).
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const eslint = new ESLint({ cwd: repoRoot });

async function restrictedImportErrors(file: string, code: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath: path.join(repoRoot, file) });
  return (result?.messages ?? []).filter(
    (m) => m.ruleId === '@typescript-eslint/no-restricted-imports',
  ).length;
}

describe('engine/src boundary', () => {
  const file = 'engine/src/example.ts';

  it.each([
    ["import { readFileSync } from 'node:fs';", 'Node built-in (node: scheme)'],
    ["import fs from 'fs';", 'Node built-in (bare)'],
    ["import { Text } from 'react-native';", 'React Native'],
    ["import * as FS from 'expo-file-system';", 'Expo module'],
    ["import { route } from '@soro/ai';", 'ai package'],
    ["import { z } from 'zod';", 'third-party package'],
    ["import x from '../../ai/src/index';", 'cross-package relative path'],
  ])('rejects %s (%s)', async (code) => {
    expect(await restrictedImportErrors(file, `${code}\nexport {};\n`)).toBeGreaterThan(0);
  });

  it.each([
    "import { thing } from './normalize';",
    "import { thing } from '../profile/load';",
    "import type { Profile } from '@soro/content-schema';",
    "import { profileSchema } from '@soro/content-schema/profile';",
  ])('allows %s', async (code) => {
    expect(await restrictedImportErrors(file, `${code}\nexport {};\n`)).toBe(0);
  });

  it('does not restrict engine tests (they need vitest, fast-check and Node)', async () => {
    const code =
      "import { it } from 'vitest';\nimport fc from 'fast-check';\nimport fs from 'node:fs';\nexport {};\n";
    expect(await restrictedImportErrors('engine/tests/unit/x.test.ts', code)).toBe(0);
  });
});

describe('@soro/ai import rules', () => {
  const runtime = "import { route } from '@soro/ai';\nexport {};\n";
  const adapter = "import { adapter } from '@soro/ai/providers/example';\nexport {};\n";

  it.each(['backend/supabase/functions/ai-gateway/index.ts', 'tools/src/commands/draft.ts'])(
    'allows %s to import ai runtime and provider adapters',
    async (file) => {
      expect(await restrictedImportErrors(file, runtime)).toBe(0);
      expect(await restrictedImportErrors(file, adapter)).toBe(0);
    },
  );

  it.each(['engine/tests/unit/x.test.ts', 'evals/src/run.ts', 'content-schema/src/item.ts'])(
    'forbids %s from importing ai',
    async (file) => {
      expect(await restrictedImportErrors(file, runtime)).toBeGreaterThan(0);
    },
  );

  describe('frontend/', () => {
    const file = 'frontend/src/speech/source.ts';

    it('allows type-only imports from @soro/ai/interfaces', async () => {
      const code = "import type { SpeechSource } from '@soro/ai/interfaces';\nexport {};\n";
      expect(await restrictedImportErrors(file, code)).toBe(0);
    });

    it('rejects value imports from @soro/ai/interfaces', async () => {
      const code = "import { SpeechSource } from '@soro/ai/interfaces';\nexport {};\n";
      expect(await restrictedImportErrors(file, code)).toBeGreaterThan(0);
    });

    it('rejects provider adapters and the ai root, even as types', async () => {
      expect(await restrictedImportErrors(file, adapter)).toBeGreaterThan(0);
      expect(await restrictedImportErrors(file, runtime)).toBeGreaterThan(0);
      const typeOnly = "import type { Router } from '@soro/ai';\nexport {};\n";
      expect(await restrictedImportErrors(file, typeOnly)).toBeGreaterThan(0);
    });
  });
});

describe('content-schema boundary', () => {
  it('rejects imports of other workspace packages', async () => {
    const code = "import { validate } from '@soro/engine';\nexport {};\n";
    expect(await restrictedImportErrors('content-schema/src/item.ts', code)).toBeGreaterThan(0);
  });

  it('allows its own subpaths', async () => {
    const code = "import { x } from '@soro/content-schema/profile';\nexport {};\n";
    expect(await restrictedImportErrors('content-schema/src/item.ts', code)).toBe(0);
  });
});

describe('lesson runner, exercises and UI boundary (spec 002 T007)', () => {
  const shared = [
    'frontend/src/lesson/runner/LessonRunner.tsx',
    'frontend/src/exercises/Example.tsx',
    'frontend/src/ui/Example.tsx',
  ];
  const fromRunner = (target: string) => `import x from '../../${target}';\nexport {};\n`;

  it.each(
    shared.flatMap((file) =>
      [
        'db/index.ts',
        'packs/installed.ts',
        'sync/reports.ts',
        'net/network.ts',
        'settings/store.ts',
      ].map((t) => [file, t]),
    ),
  )('%s may not import src/%s', async (file, target) => {
    expect(await restrictedImportErrors(file, fromRunner(target))).toBeGreaterThan(0);
  });

  it.each(shared)('%s may not import expo-sqlite', async (file) => {
    const code = "import * as SQLite from 'expo-sqlite';\nexport {};\n";
    expect(await restrictedImportErrors(file, code)).toBeGreaterThan(0);
  });

  it.each(shared)('%s keeps the frontend ai rule', async (file) => {
    const code = "import { route } from '@soro/ai';\nexport {};\n";
    expect(await restrictedImportErrors(file, code)).toBeGreaterThan(0);
  });

  it.each([
    "import { useT } from '../../i18n/index.ts';",
    "import { Button } from '../../ui/Button.tsx';",
    "import { LISTENING_SETTING_KEY } from '../../settings/keys.ts';",
    "import { speakingGate } from '../../speech/availability.ts';",
    "import type { SpeechSource } from '@soro/ai/interfaces';",
  ])('allows %s', async (code) => {
    expect(await restrictedImportErrors(shared[0]!, `${code}\nexport {};\n`)).toBe(0);
  });

  it('the app adapters may import storage; app screens are not restricted', async () => {
    const code = fromRunner('db/index.ts');
    expect(await restrictedImportErrors('frontend/src/lesson/runner/app-adapters.ts', code)).toBe(
      0,
    );
    expect(await restrictedImportErrors('frontend/src/lesson/Example.tsx', code)).toBe(0);
  });
});

describe('console gateways (spec 002 T033)', () => {
  const owner = "import { localOwnerGateway } from '../gateway/owner.ts';\nexport {};\n";
  const ownerFromApp = "import { OwnerProvider } from '../src/owner/context.tsx';\nexport {};\n";
  const review = "import { localReviewGateway } from '../gateway/review.ts';\nexport {};\n";

  it.each(['console/src/review/x.tsx', 'console/src/auth/x.tsx'])(
    '%s may not import the owner gateway',
    async (file) => {
      expect(await restrictedImportErrors(file, owner)).toBeGreaterThan(0);
      expect(await restrictedImportErrors(file, review)).toBe(0);
    },
  );

  it('review-only routes may not import owner modules', async () => {
    expect(await restrictedImportErrors('console/app/reports.tsx', ownerFromApp)).toBeGreaterThan(
      0,
    );
  });

  it.each(['console/src/owner/x.tsx', 'console/app/owner/x.tsx'])(
    '%s may use the owner gateway and owner modules',
    async (file) => {
      expect(await restrictedImportErrors(file, owner)).toBe(0);
    },
  );

  it('console files keep the ai rule', async () => {
    const code = "import { route } from '@soro/ai';\nexport {};\n";
    expect(await restrictedImportErrors('console/src/review/x.tsx', code)).toBeGreaterThan(0);
  });
});
