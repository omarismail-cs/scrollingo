import js from '@eslint/js';
import globals from 'globals';

export default [
  js.configs.recommended,
  {
    files: ['extension/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.browser, ...globals.webextensions, SCROLLINGO: 'readonly' },
    },
    rules: { 'no-empty': ['error', { allowEmptyCatch: true }] },
  },
  { files: ['extension/background.js'], languageOptions: { globals: globals.serviceworker } },
  { files: ['test/**/*.mjs'], languageOptions: { globals: globals.node } },
];
