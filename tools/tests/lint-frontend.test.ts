// T040 and T044: the frontend lint rules. No string literals in JSX (Principle V), and the React
// Native accessibility rules (Principle X).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const eslint = new ESLint({ cwd: repoRoot });

async function ruleIds(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(repoRoot, file) });
  return (result?.messages ?? [])
    .map((m) => m.ruleId ?? m.message)
    .filter((id) => id !== '@typescript-eslint/no-unused-vars');
}

const header =
  "import { Text, TouchableOpacity } from 'react-native';\ndeclare const t: (k: string) => string;\n";

describe('no string literals in frontend JSX', () => {
  it.each([
    ['JSX text', 'export const A = () => <Text>Hello</Text>;'],
    ['a string expression', "export const A = () => <Text>{'Hello'}</Text>;"],
    ['a template literal', 'export const A = () => <Text>{`Hello`}</Text>;'],
    [
      'an accessibility label',
      'export const A = () => <Text accessibilityLabel="Hello">{t(\'x\')}</Text>;',
    ],
  ])('rejects %s', async (_name, code) => {
    expect(await ruleIds('frontend/src/ui/X.tsx', header + code)).toContain('no-restricted-syntax');
  });

  it('allows locale strings, whitespace and non-text attributes', async () => {
    const code =
      "export const A = () => (\n  <Text accessibilityRole=\"text\" accessibilityLabel={t('a')}>\n    {t('b')}\n  </Text>\n);";
    expect(await ruleIds('frontend/app/index.tsx', header + code)).toEqual([]);
  });

  it('does not apply to tests', async () => {
    expect(
      await ruleIds(
        'frontend/tests/components/x.test.tsx',
        header + 'export const A = () => <Text>Hello</Text>;',
      ),
    ).toEqual([]);
  });
});

describe('react-native-a11y rules', () => {
  it('rejects an invalid accessibility role', async () => {
    const code =
      'export const A = () => <TouchableOpacity accessibilityRole="clicky">{t(\'a\')}</TouchableOpacity>;';
    expect(await ruleIds('frontend/src/ui/X.tsx', header + code)).toContain(
      'react-native-a11y/has-valid-accessibility-role',
    );
  });

  it('rejects nested touchables', async () => {
    const code =
      "import { View } from 'react-native';\nexport const A = () => (\n  <View accessible={true}>\n    <TouchableOpacity accessibilityRole=\"button\" accessibilityLabel={t('b')} />\n  </View>\n);";
    expect(await ruleIds('frontend/src/ui/X.tsx', header + code)).toContain(
      'react-native-a11y/no-nested-touchables',
    );
  });
});
