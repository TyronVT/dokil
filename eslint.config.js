// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // Deno checks these itself: see the server tests and `deno check` in README.md.
    ignores: ['dist/*', 'supabase/*', 'scripts/*'],
  },
  {
    rules: {
      'react/no-unescaped-entities': 'off', // React Native has no HTML, so an apostrophe is only an apostrophe
      // These are for the React Compiler, which this app does not use.
      'react-hooks/refs': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/purity': 'off',
    },
  },
]);
