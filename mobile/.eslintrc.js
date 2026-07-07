module.exports = {
  root: true,
  extends: [
    'expo',
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
    'plugin:react/recommended',
    'plugin:react-hooks/recommended',
    'prettier',
  ],
  plugins: ['@typescript-eslint', 'react', 'react-hooks'],
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaVersion: 2021,
    sourceType: 'module',
    ecmaFeatures: {
      jsx: true,
    },
  },
  env: {
    node: true,
  },
  globals: {
    __DEV__: 'readonly',
  },
  rules: {
    'react/react-in-jsx-scope': 'off', // Not needed in React Native
    'react/prop-types': 'off', // We use TypeScript for prop validation
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    '@typescript-eslint/explicit-module-boundary-types': 'off',
    'no-console': ['warn', { allow: ['warn', 'error'] }],
    'react-hooks/rules-of-hooks': 'error',
    'react-hooks/exhaustive-deps': 'warn',
    // Telemetry choke-point: src/services/telemetry.ts is the only module
    // allowed to touch the Sentry SDK, so the Kids-Category decision stays
    // a one-var flip (see docs/sweeps/ANALYTICS_SENTRY_FLIP_RECON.md).
    'no-restricted-imports': [
      'error',
      {
        paths: [
          {
            name: '@sentry/react-native',
            message:
              'Import from src/services/telemetry instead — the single telemetry choke-point.',
          },
        ],
      },
    ],
  },
  overrides: [
    {
      files: ['src/services/telemetry.ts'],
      rules: { 'no-restricted-imports': 'off' },
    },
  ],
  settings: {
    react: {
      version: 'detect',
    },
  },
};
