import js from '@eslint/js';
import globals from 'globals';

const script = (environment) => ({
  languageOptions: {
    sourceType: 'script',
    globals: { ...environment, ...globals.webextensions, SCROLLINGO: 'readonly' },
  },
  rules: { 'no-empty': ['error', { allowEmptyCatch: true }] },
});

export default [
  js.configs.recommended,
  // The service worker has no window or document.
  { files: ['extension/**/*.js'], ignores: ['extension/background.js'], ...script(globals.browser) },
  { files: ['extension/background.js'], ...script(globals.serviceworker) },
  { files: ['test/**/*.mjs'], languageOptions: { globals: globals.node } },
];
