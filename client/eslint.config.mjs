import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

// Same base as the other Falchion projects (eslint-config-next + typescript).
// The legacy SPA in src/ was written before any linter existed, so the rule classes that
// describe style debt rather than bugs are warnings. Each one is a cleanup target; flip it
// to 'error' once its count reaches zero. Real-bug rules (rules-of-hooks, etc.) stay errors.
export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores(['.next/**', 'out/**', 'build/**', 'dist/**', 'next-env.d.ts', 'public/**']),
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': 'warn',
      '@typescript-eslint/ban-ts-comment': 'warn',
      '@typescript-eslint/no-unused-expressions': 'warn',
      '@typescript-eslint/no-require-imports': 'warn',
      'react/no-unescaped-entities': 'warn',
      'react-hooks/exhaustive-deps': 'warn',
      '@next/next/no-img-element': 'warn',
      '@typescript-eslint/no-empty-object-type': 'warn',
      // React Compiler advisory rules (eslint-plugin-react-hooks 6+). They flag patterns the
      // compiler cannot optimise, not crashes; the SPA has dozens of them.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/immutability': 'warn',
    },
  },
]);
