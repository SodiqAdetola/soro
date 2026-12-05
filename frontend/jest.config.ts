// Jest configuration for frontend component and unit tests (T038; research A16).
import type { Config } from 'jest';

const config: Config = {
  preset: 'jest-expo',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
  testPathIgnorePatterns: ['/node_modules/', '/tests/e2e/'],
  // The first screen test in a file loads the screen and verifies its packs; under a full,
  // parallel run on a slow machine that can pass 5 s. Assertions still use their own waits.
  testTimeout: 15_000,
  transform: {
    '\\.sql$': '<rootDir>/tests/helpers/sql-jest-transform.js',
  },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json', 'sql'],
  moduleNameMapper: {
    // expo-audio's native module does not load in Node; tests use a recording fake (T107).
    '^expo-audio$': '<rootDir>/tests/helpers/expo-audio.ts',
    // lucide-react-native's React Native entry is ES modules (.mjs); tests use its CommonJS build.
    '^lucide-react-native$':
      '<rootDir>/node_modules/lucide-react-native/dist/cjs/lucide-react-native.js',
  },
  transformIgnorePatterns: [
    'node_modules/(?!(?:.pnpm/[^/]+/node_modules/)?((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|react-native-svg|@formatjs/.*|react-intl|intl-messageformat|@noble/.*|zod))',
  ],
};

export default config;
