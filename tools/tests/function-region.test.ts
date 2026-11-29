// Edge Functions are pinned to London, next to the database (decided 2026-11-29; research R-03).
// Every place that calls an Edge Function must pin the region: with the `x-region` header, or,
// where a header would need a CORS change (the static deletion page), the `forceFunctionRegion`
// query parameter. supabase-js `functions.invoke` is not used, because it would bypass the pin.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FUNCTION_REGION as TOOLS_REGION } from '../src/commands/support-recover.ts';

const REGION = 'eu-west-2';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Source and config files that ship or deploy: not tests, specs, docs or spikes. */
function shippedFiles(): string[] {
  const all = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
  return all.filter(
    (f) =>
      /\.(ts|tsx|js|mjs|html|ya?ml)$/.test(f) &&
      !/(^|\/)(tests?|spikes|specs|docs|node_modules)\//.test(f) &&
      !f.endsWith('.test.ts'),
  );
}

describe('Edge Function region pinning', () => {
  const files = shippedFiles().map((f) => ({ f, text: readFileSync(path.join(root, f), 'utf8') }));

  it('every Edge Function call site pins London', () => {
    const callers = files.filter(({ text }) => text.includes('/functions/v1/'));
    // The app's transport, the support CLI and the deletion page workflow at least.
    expect(callers.map((c) => c.f)).toEqual(
      expect.arrayContaining([
        'frontend/src/api/client.ts',
        'tools/src/commands/support-recover.ts',
        '.github/workflows/deletion-page.yml',
      ]),
    );
    // tools/ commands call the backend through the shared client, which pins the region.
    const sharedClient = files.find((x) => x.f === 'tools/src/lib/backend.ts')!.text;
    expect(/['"]x-region['"]/.test(sharedClient) && sharedClient.includes(`'${REGION}'`)).toBe(
      true,
    );
    for (const { f, text } of callers) {
      const pinned =
        (/['"]x-region['"]/.test(text) && text.includes(`'${REGION}'`)) ||
        text.includes(`forceFunctionRegion=${REGION}`) ||
        (f.startsWith('tools/src/') && text.includes("from '../lib/backend.ts'"));
      expect(pinned, `${f} calls an Edge Function without pinning ${REGION}`).toBe(true);
    }
  });

  it('nothing calls supabase-js functions.invoke, which would bypass the pin', () => {
    const bypass = files.filter(({ text }) => /\.functions\s*\.\s*invoke\s*\(/.test(text));
    expect(bypass.map((b) => b.f)).toEqual([]);
  });

  it('the shared constants are London', () => {
    const client = readFileSync(path.join(root, 'frontend/src/api/client.ts'), 'utf8');
    expect(client).toMatch(/export const FUNCTION_REGION = 'eu-west-2'/);
    expect(TOOLS_REGION).toBe(REGION);
  });
});
