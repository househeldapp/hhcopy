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
          // Keyboard-Done wall (KEYBOARD_DONE_APPWIDE_RECON §5): every text
          // input goes through the shared wrapper, which mints the
          // per-instance attached Done accessory. Raw inputs regressed the
          // double-bar/gap class screen-by-screen — never again.
          {
            name: 'react-native',
            importNames: ['TextInput'],
            message:
              'Use the shared TextInput wrapper (src/components/ui/TextInput, `bare` for bespoke styling) — it carries the per-instance keyboard Done accessory.',
          },
        ],
      },
    ],
    // Keyboard-frame listeners are how hand-rolled "floating" Done bars and
    // stale-height gaps happen. The only sanctioned consumers are the two
    // hooks in src/hooks (boolean layout signal + raw height for an Android
    // inset) — never a positioned bar.
    'no-restricted-syntax': [
      'error',
      {
        selector:
          "CallExpression[callee.object.name='Keyboard'][callee.property.name='addListener']",
        message:
          'Keyboard listeners live only in src/hooks/useKeyboardVisible.ts and src/hooks/useKeyboardHeight.ts. Consume those hooks. Done bars are per-instance InputAccessoryViews, never listener-positioned views.',
      },
    ],
  },
  overrides: [
    {
      files: ['src/services/telemetry.ts'],
      rules: { 'no-restricted-imports': 'off' },
    },
    {
      // The one door for raw RN TextInput: the shared wrapper itself, plus
      // the two sanctioned numeric-stepper owners that predate it (QA-5
      // #267 prod mileage). Each raw input in these files must carry its
      // OWN co-mounted accessory — one InputAccessoryView binds to exactly
      // one TextInput on Fabric, so a shared nativeID silently leaves the
      // later inputs with no Done bar. RecurrenceConfig is deliberately NOT
      // on this list any more: its interval editor now lives in
      // RecurrenceIntervalRow, which owns the input/accessory pair.
      files: [
        'src/components/ui/TextInput.tsx',
        'src/components/ui/PointStepper.tsx',
        'src/components/chores/RecurrenceIntervalRow.tsx',
      ],
      rules: {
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
    },
    {
      // The two sanctioned keyboard-listener hooks. useKeyboardHeight joined
      // useKeyboardVisible when Android's enforced edge-to-edge (targetSdk 36)
      // made every KeyboardAvoidingView a no-op there and login.tsx needed a
      // real inset — see the DEFERRED.md entry. The wall itself is unchanged
      // and still bars listeners in screens and components, which is where
      // hand-rolled floating Done bars actually come from.
      files: ['src/hooks/useKeyboardVisible.ts', 'src/hooks/useKeyboardHeight.ts'],
      rules: { 'no-restricted-syntax': 'off' },
    },
    {
      files: ['__tests__/**', 'jest.setup.js'],
      rules: { 'no-restricted-imports': 'off', 'no-restricted-syntax': 'off' },
    },
    {
      // Expo config plugins are build-time Node modules, loaded by the config
      // resolver with require() before any bundler runs — CommonJS is the
      // contract, not a style choice, so no-var-requires cannot apply here.
      // Scoped to plugins/ only; app code is untouched by this exception.
      files: ['plugins/**'],
      rules: { '@typescript-eslint/no-var-requires': 'off' },
    },
  ],
  settings: {
    react: {
      version: 'detect',
    },
  },
};
