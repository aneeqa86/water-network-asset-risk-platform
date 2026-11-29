import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import globals from 'globals'

export default tseslint.config(
  {
    ignores: [
      'experience-builder/**',
      'node_modules/**',
      'dist/**',
      'deploy/**',
      'coverage/**',
      // Widget runtime and setting code is linted by the Developer Edition's own ESLint config (pnpm exb:lint).
      'extensions/widgets/*/src/runtime/**',
      'extensions/widgets/*/src/setting/**',
      'extensions/widgets/*/tests/**',
      '**/translations/*.js'
    ]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } },
    rules: { '@typescript-eslint/no-require-imports': 'off' }
  },
  {
    files: ['**/*.{js,mjs,ts}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser }
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-console': 'off'
    }
  }
)
