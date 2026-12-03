import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

// Server has no React, so it takes typescript-eslint's recommended set only.
// `any` and unused variables are warnings for now: they are cleanup targets, not bugs.
export default defineConfig([
  globalIgnores(['dist/**', 'private-uploads/**', 'node_modules/**']),
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': 'warn',
      '@typescript-eslint/ban-ts-comment': 'warn',
      '@typescript-eslint/no-unused-expressions': 'warn',
    },
  },
]);
