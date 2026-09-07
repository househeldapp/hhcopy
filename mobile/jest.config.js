// Jest config for the HouseHeld mobile app.
// Uses the jest-expo preset (handles RN + Expo module transforms) plus a
// setup file that mocks native modules with no JS fallback in the test env.
module.exports = {
  preset: 'jest-expo',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  // ★ Only *.test.ts(x) are suites. The preset's default pattern treats every
  // file under __tests__/ as a suite, which fails shared helpers with "your
  // test suite must contain at least one test" (see __tests__/helpers/).
  // Verified before narrowing: every existing test file already ends in
  // `.test.ts` or `.test.tsx`, so nothing is dropped from the run.
  testMatch: ['**/__tests__/**/*.test.[jt]s?(x)', '**/?(*.)+(spec|test).[jt]s?(x)'],
  // Coverage scope: app source only — exclude type decls, the Expo Router
  // entry, and generated/native dirs.
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    'app/**/*.{ts,tsx}',
    '!**/*.d.ts',
    '!**/node_modules/**',
  ],
  coverageReporters: ['text', 'lcov'],
};
