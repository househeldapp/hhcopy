// Jest config for the HouseHeld mobile app.
// Uses the jest-expo preset (handles RN + Expo module transforms) plus a
// setup file that mocks native modules with no JS fallback in the test env.
module.exports = {
  preset: 'jest-expo',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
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
