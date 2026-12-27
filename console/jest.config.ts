// Jest configuration for the review console's screens and components (spec 002 T012): the
// jest-expo web preset with React Testing Library, so components render through react-native-web
// into a DOM as they do in the browser.
import type { Config } from 'jest';

const config: Config = {
  preset: 'jest-expo/web',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
  testTimeout: 15_000,
  moduleNameMapper: {
    // react-native-svg's web build still imports React Native's old asset registry, which React
    // Native 0.88 no longer ships; react-native-web's registry is the web equivalent.
    '^@react-native/assets-registry/registry$':
      '<rootDir>/node_modules/react-native-web/dist/cjs/modules/AssetRegistry/index.js',
    // expo-audio's native module does not load in Node; the learner app's recording fake.
    '^expo-audio$': '<rootDir>/../frontend/tests/helpers/expo-audio.ts',
    // lucide-react-native's entry is ES modules (.mjs); tests use its CommonJS build.
    '^lucide-react-native$':
      '<rootDir>/../frontend/node_modules/lucide-react-native/dist/cjs/lucide-react-native.js',
  },
  transformIgnorePatterns: [
    'node_modules/(?!(?:.pnpm/[^/]+/node_modules/)?((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|react-native-svg|@formatjs/.*|react-intl|intl-messageformat|@noble/.*|zod|lucide-react-native|standard-navigation))',
  ],
};

export default config;
