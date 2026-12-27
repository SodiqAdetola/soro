// T214: `soro/no-raw-colors` (SC-027; constitution Principle X). UI code takes colour from the
// generated theme through useTheme(), never from a raw value or a primitive.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const eslint = new ESLint({ cwd: repoRoot });
const RULE = 'soro/no-raw-colors';

async function hits(file: string, code: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath: path.join(repoRoot, file) });
  return (result?.messages ?? []).filter((m) => m.ruleId === RULE).length;
}

describe('soro/no-raw-colors', () => {
  it.each([
    ['a 6-digit hex', "export const s = { color: '#1a1714' };"],
    ['a 3-digit hex', "export const s = { color: '#fff' };"],
    ['an 8-digit hex', "export const s = { backgroundColor: '#1a171480' };"],
    ['rgb()', "export const s = { color: 'rgb(0, 0, 0)' };"],
    ['rgba()', "export const s = { color: 'rgba(0,0,0,0.5)' };"],
    ['hsl()', "export const s = { color: 'hsl(10, 50%, 50%)' };"],
    ['hsla()', "export const s = { color: 'hsla(10, 50%, 50%, 0.5)' };"],
    ['a named colour', "export const s = { color: 'white' };"],
    ['a named colour in any case', "export const s = { borderColor: 'Red' };"],
    ['a colour inside a template literal', 'export const s = { boxShadow: `0 3px 0 #000` };'],
    [
      'a colour inside a shadow string',
      "export const s = { boxShadow: '0 1px 2px rgba(0,0,0,.1)' };",
    ],
  ])('rejects %s in frontend/src', async (_name, code) => {
    expect(await hits('frontend/src/ui/X.tsx', code)).toBe(1);
  });

  it('rejects a colour in a JSX prop in frontend/app', async () => {
    const code =
      'import { ActivityIndicator } from \'react-native\';\nexport const A = () => <ActivityIndicator color="#263b80" />;';
    expect(await hits('frontend/app/x.tsx', code)).toBe(1);
  });

  it('allows transparent, theme values and ordinary strings', async () => {
    const code = [
      'declare const c: { primary: string };',
      "export const s = { backgroundColor: 'transparent', color: c.primary, borderStyle: 'solid' };",
      "export const t = { boxShadow: `0 3px 0 ${c.primary}`, id: 'redirect', label: 'bed' };",
      "export const hash = '#';",
    ].join('\n');
    expect(await hits('frontend/src/ui/X.tsx', code)).toBe(0);
  });

  it('exempts the generated theme module', async () => {
    expect(
      await hits('frontend/src/ui/theme.generated.ts', "export const c = { bg: '#f6f0e6' };"),
    ).toBe(0);
  });

  it('does not apply outside frontend/app and frontend/src', async () => {
    expect(await hits('frontend/tests/components/x.test.tsx', "const c = '#fff';")).toBe(0);
    expect(await hits('tools/src/x.ts', "export const c = '#fff';")).toBe(0);
  });

  it.each([
    ["import tokens from '../../../docs/design/tokens.json';"],
    ["import { color } from './tokens.ts';"],
    ["import { color } from '../ui/tokens';"],
  ])('rejects importing raw tokens: %s', async (code) => {
    expect(await hits('frontend/src/ui/X.tsx', code)).toBe(1);
  });

  it('allows importing the theme', async () => {
    expect(await hits('frontend/src/ui/X.tsx', "import { useTheme } from './theme.tsx';")).toBe(0);
  });
});
