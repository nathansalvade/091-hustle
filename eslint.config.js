import js from '@eslint/js';
import ts from 'typescript-eslint';

export default ts.config(
  { ignores: ['dist', 'release', 'node_modules', 'public', 'data', '.venv'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  { files: ['**/*.cjs', '**/*.mjs', '**/*.js'], languageOptions: { globals: { require: 'readonly', module: 'readonly', process: 'readonly', console: 'readonly', __dirname: 'readonly', setTimeout: 'readonly', setInterval: 'readonly', URL: 'readonly', Response: 'readonly', AbortSignal: 'readonly', setImmediate: 'readonly', fetch: 'readonly', performance: 'readonly', window: 'readonly', document: 'readonly' } }, rules: { '@typescript-eslint/no-require-imports': 'off' } },
);
