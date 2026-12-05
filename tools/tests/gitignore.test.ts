// T290 (and T157): private content is never committed here. Drafts and approved courses are
// git-ignored, so even a file written there by mistake cannot be added.
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './helpers/bundle.ts';

const ignored = (rel: string) => {
  try {
    execFileSync('git', ['check-ignore', '--no-index', '-q', rel], { cwd: repoRoot });
    return true;
  } catch {
    return false;
  }
};

describe('.gitignore', () => {
  it.each(['content/drafts/zz-synthetic-dev/run1.json', 'content/courses/yo-from-en/items.json'])(
    'ignores %s',
    (rel) => {
      expect(ignored(rel)).toBe(true);
    },
  );

  it('does not ignore fixtures or bundles', () => {
    expect(ignored('content/fixtures/zz-synthetic-dev/items.json')).toBe(false);
    expect(ignored('content/languages/yo/tts.json')).toBe(false);
  });
});
