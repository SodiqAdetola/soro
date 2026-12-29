// @ts-check
// ESLint flat config for the Soro monorepo.
//
// Package boundaries (plan.md "Structure decision", tasks T003):
//   content-schema <- engine <- {frontend, backend, tools}
//   content-schema <- ai     <- {backend, tools}
// - engine/src may import only relative modules and @soro/content-schema (research A2: the engine
//   runs unchanged in Hermes, Node and Deno, so no Node built-ins, React Native, Expo or Deno APIs).
// - Only backend/ and tools/ (and ai/ itself) may import @soro/ai.
// - frontend/ may import types only, and only from @soro/ai/interfaces.
// - No package reaches into another package through a relative path; use the package name.
//
// Each file group gets exactly one `@typescript-eslint/no-restricted-imports` entry, because a
// later flat-config entry for the same rule replaces an earlier one rather than merging with it.

import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import { fixupPluginRules } from '@eslint/compat';
import reactNativeA11y from 'eslint-plugin-react-native-a11y';
import soroRules from './eslint-rules/no-raw-colors.js';

const PACKAGES = [
  'engine',
  'content-schema',
  'ai',
  'backend',
  'frontend',
  'console',
  'tools',
  'evals',
];

/** Relative imports that climb into another workspace package. */
const crossPackageRelative = {
  regex: `^(\\.\\./)+(${PACKAGES.join('|')})(/|$)`,
  message: 'Import other workspace packages by name (@soro/<package>), not by relative path.',
};

const aiForbidden = {
  regex: '^@soro/ai(/|$)',
  message: 'Only backend/ and tools/ may import @soro/ai (plan.md Structure decision).',
};

/** @param {object[]} patterns */
const restrict = (patterns) => ({
  '@typescript-eslint/no-restricted-imports': ['error', { patterns }],
});

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/.expo/**',
      '.specify/**',
      '.claude/**',
      'specs/**',
      '**/.hermes-harness/**',
      'frontend/src/packs/dev-seed.generated.ts', // T065, generated and gitignored
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Node-only code: repo tooling, scripts and test runners.
    files: [
      '*.{js,ts}',
      'tools/**',
      'evals/**',
      '**/tests/**',
      'backend/**',
      'spikes/**',
      'scripts/**',
      'frontend/scripts/**/*.mjs',
    ],
    languageOptions: { globals: globals.node },
  },

  // Default for every package not listed below: no @soro/ai, no cross-package relative paths.
  { files: ['**/*.{ts,tsx,js,mjs}'], rules: restrict([aiForbidden, crossPackageRelative]) },

  // backend/, tools/ and ai/ may import @soro/ai.
  {
    files: ['backend/**', 'tools/**', 'ai/**'],
    rules: restrict([crossPackageRelative]),
  },

  // engine/src: ECMAScript standard library and @soro/content-schema only.
  {
    files: ['engine/src/**'],
    rules: restrict([
      {
        regex: '^(?!\\.{1,2}/|@soro/content-schema(/|$))',
        message:
          'engine/ may import only relative modules and @soro/content-schema (research A2: no Node, React Native, Expo, Deno or other packages).',
      },
      crossPackageRelative,
    ]),
  },

  // content-schema sits at the bottom of the graph: it may not import other workspace packages.
  {
    files: ['content-schema/**'],
    rules: restrict([
      {
        regex: '^@soro/(?!content-schema(/|$))',
        message: 'content-schema/ must not depend on other workspace packages.',
      },
      crossPackageRelative,
    ]),
  },

  // frontend/ and console/ (spec 002 T014): type-only imports from @soro/ai/interfaces; nothing
  // else from @soro/ai.
  {
    files: ['frontend/**', 'console/**'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@soro/ai/interfaces',
              allowTypeImports: true,
              message: 'frontend/ may import only types from @soro/ai/interfaces.',
            },
          ],
          patterns: [
            {
              regex: '^@soro/ai(?!/interfaces$)(/|$)',
              message:
                'frontend/ must not import @soro/ai runtime code or provider adapters; use `import type` from @soro/ai/interfaces.',
            },
            crossPackageRelative,
          ],
        },
      ],
    },
  },

  // The lesson runner, exercises and UI components (spec 002 T007; research D2): shared with the
  // review console, so they must not reach the app's storage, packs, sync, network or settings
  // store. The app wires those in through the runner's ports (src/lesson/runner/app-adapters.ts,
  // the one file here that may). The frontend/ rules above are repeated because this entry
  // replaces them for these files.
  {
    files: [
      'frontend/src/lesson/runner/**/*.{ts,tsx}',
      'frontend/src/exercises/**/*.{ts,tsx}',
      'frontend/src/ui/**/*.{ts,tsx}',
    ],
    ignores: ['frontend/src/lesson/runner/app-adapters.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@soro/ai/interfaces',
              allowTypeImports: true,
              message: 'frontend/ may import only types from @soro/ai/interfaces.',
            },
          ],
          patterns: [
            {
              regex: '^@soro/ai(?!/interfaces$)(/|$)',
              message:
                'frontend/ must not import @soro/ai runtime code or provider adapters; use `import type` from @soro/ai/interfaces.',
            },
            crossPackageRelative,
            {
              regex: '^(\\.{1,2}/)+(.*/)?(db|packs|sync|net)(/|$)',
              message:
                'The lesson runner, exercises and UI must not import the app’s storage, packs, sync or network; use the runner’s ports (spec 002 research D2).',
            },
            {
              regex: '^(\\.{1,2}/)+(.*/)?settings/store(\\.ts)?$',
              message:
                'The lesson runner, exercises and UI must not import the settings store; use the SettingsStore port.',
            },
            {
              regex: '^expo-sqlite(/|$)',
              message: 'The lesson runner, exercises and UI must not use SQLite.',
            },
          ],
        },
      ],
    },
  },

  // Console gateways (spec 002 T033, T035; research D3): review-only modules use only the
  // ReviewGateway, so a hosted build can leave every owner module out. Only app/owner/, src/owner/
  // and the owner gateway itself may import the owner gateway or owner modules. The frontend/ and
  // console/ rules above are repeated because this entry replaces them for these files.
  {
    files: ['console/app/**/*.{ts,tsx}', 'console/src/**/*.{ts,tsx}'],
    ignores: ['console/app/owner/**', 'console/src/owner/**', 'console/src/gateway/owner.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@soro/ai/interfaces',
              allowTypeImports: true,
              message: 'frontend/ may import only types from @soro/ai/interfaces.',
            },
          ],
          patterns: [
            {
              regex: '^@soro/ai(?!/interfaces$)(/|$)',
              message:
                'frontend/ must not import @soro/ai runtime code or provider adapters; use `import type` from @soro/ai/interfaces.',
            },
            crossPackageRelative,
            {
              regex: '(^|/)gateway/owner(\\.ts)?$',
              message:
                'Review-only console modules use the ReviewGateway only; the OwnerGateway is for app/owner/ and src/owner/ (research D3).',
            },
            {
              regex: '^(\\.{1,2}/)+(src/)?owner(/|$)',
              message:
                'Review-only console modules may not import owner modules: a hosted build leaves them out (FR-005b).',
            },
          ],
        },
      ],
    },
  },

  // CommonJS config and tooling scripts in frontend/ (Metro, Jest transforms).
  {
    files: [
      'frontend/*.config.js',
      'frontend/scripts/**/*.js',
      'frontend/tests/helpers/*.js',
      'console/*.config.js',
      'console/hosted.js',
    ],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },

  // frontend/: accessibility lint (T044; Principle X). The plugin predates flat config and
  // ESLint 9+, so its rules are wrapped with @eslint/compat.
  {
    files: ['frontend/**/*.tsx', 'console/**/*.tsx'],
    plugins: { 'react-native-a11y': fixupPluginRules(reactNativeA11y) },
    rules: {
      ...reactNativeA11y.configs.all.rules,
      // Hints are optional in Apple's and Android's guidance; requiring one on every labelled
      // control produces filler hints that make screen readers more verbose, not more usable.
      'react-native-a11y/has-accessibility-hint': 'off',
    },
  },

  // frontend/ and console/ screens and components: no user-facing string literals in JSX (T040;
  // Principle V; spec 002 T014).
  // Copy comes from locale files through useT().
  {
    files: [
      'frontend/app/**/*.tsx',
      'frontend/src/**/*.tsx',
      'console/app/**/*.tsx',
      'console/src/**/*.tsx',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXText[value=/\\S/]',
          message: 'User-facing text must come from a locale file (useT), not a JSX literal.',
        },
        {
          selector:
            ':matches(JSXElement, JSXFragment) > JSXExpressionContainer > Literal[value=/\\S/]',
          message: 'User-facing text must come from a locale file (useT), not a string literal.',
        },
        {
          selector: ':matches(JSXElement, JSXFragment) > JSXExpressionContainer > TemplateLiteral',
          message: 'User-facing text must come from a locale file (useT), not a template literal.',
        },
        {
          selector:
            'JSXAttribute[name.name=/^(accessibilityLabel|accessibilityHint|aria-label|title|placeholder|label)$/] > Literal',
          message: 'Labels and hints must come from a locale file (useT).',
        },
      ],
    },
  },

  // frontend/ screens and components: colours come from the generated theme through useTheme(),
  // never raw values or raw tokens (T215; spec SC-027; constitution Principle X v2.1.0).
  {
    files: [
      'frontend/app/**/*.{ts,tsx}',
      'frontend/src/**/*.{ts,tsx}',
      'console/app/**/*.{ts,tsx}',
      'console/src/**/*.{ts,tsx}',
    ],
    ignores: ['frontend/src/ui/theme.generated.ts'],
    plugins: { soro: soroRules },
    rules: { 'soro/no-raw-colors': 'error' },
  },

  prettier,
);
