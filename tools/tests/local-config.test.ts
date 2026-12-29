// backend/supabase/config.jsonc raises the sign-in limits for local development only. The hosted
// project's settings are made in its dashboard, so nothing here may push this file to it.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');

describe('the local Supabase config', () => {
  it('is never pushed to a hosted project by a script, workflow or package command', () => {
    const files = execFileSync(
      'git',
      ['ls-files', '.github', 'scripts', 'package.json', '*/package.json', '*/scripts/*'],
      { cwd: root, encoding: 'utf8' },
    )
      .split('\n')
      .filter((f) => /\.(ya?ml|json|mjs|js|ts|sh)$/.test(f));
    expect(files.length).toBeGreaterThan(5);
    const pushes = files.filter((f) =>
      /config['",\s]+push/.test(readFileSync(path.join(root, f), 'utf8')),
    );
    expect(pushes).toEqual([]);
  });
});
