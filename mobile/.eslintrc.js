module.exports = {
  root: true,
  extends: ['expo', 'plugin:@typescript-eslint/recommended'],
  parser: '@typescript-eslint/parser',
  plugins: ['@typescript-eslint'],
  ignorePatterns: [
    'node_modules/',
    'test-mocks/',
    'dist/',
    '.expo/',
    '*.config.js',
    '*.config.ts',
    '.eslintrc.js',
  ],
  rules: {
    '@typescript-eslint/no-unused-vars': [
      'error',
      { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
    ],
    '@typescript-eslint/no-explicit-any': 'off',
    '@typescript-eslint/no-require-imports': 'off',
    // Purely stylistic (Array<T> vs T[]); don't churn correct code over it.
    '@typescript-eslint/array-type': 'off',
    // The expo config's eslint-plugin-import rules need a TS resolver that
    // isn't wired up here; disable the ones that require module resolution.
    'import/no-unresolved': 'off',
    'import/namespace': 'off',
    'import/default': 'off',
    'import/no-named-as-default': 'off',
    'import/no-named-as-default-member': 'off',
  },
};
