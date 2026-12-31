// Smallest useful rule set (no formatting, no style): floating promises, explicit `any`
// without a `// legacy:` reason, and focused tests. Run with `pnpm lint`.
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

/** AGENTS.md: `any` only with a `// legacy: <reason>` comment on the same line or the line above. */
const noUnlabeledAny = {
  meta: { type: 'problem', schema: [], messages: { unlabeled: '`any` needs a `// legacy: <reason>` comment on the same line or the line above.' } },
  create(context) {
    const { sourceCode } = context;
    const hasReason = (line) => sourceCode.getAllComments().some(c => c.loc.end.line === line && /^\s*legacy:\s*\S/.test(c.value));
    return {
      TSAnyKeyword(node) {
        const line = node.loc.start.line;
        if (!hasReason(line) && !hasReason(line - 1)) context.report({ node, messageId: 'unlabeled' });
      },
    };
  },
};

export default defineConfig(
  { ignores: ['**/node_modules/**', '**/dist/**', '**/dist-cloud/**', '**/coverage/**', 'legacy/**', 'tests/visual/__out__/**', 'tests/visual/__refs__/**', 'scripts/**',
    // rota worker checkouts and scratch files: the flat config does not read .gitignore (#1003).
    '.worktrees/**', '.rota/**', '.claude/**', 'tmp/**'] },
  { linterOptions: { reportUnusedDisableDirectives: 'off' } },
  {
    files: ['**/*.ts'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      'no-restricted-syntax': ['error', { selector: "CallExpression > MemberExpression.callee[property.name='only']", message: 'Remove `.only` before committing.' }],
    },
  },
  {
    // #3162: these suites take `test` from the shared fixture, which fails a test on any unhandled error of a page.
    files: ['tests/visual/**/*.ts', 'tests/ui-library/**/*.ts', 'tests/accounts/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: ['@playwright/test', 'playwright/test'].map(name => ({
        name, importNames: ['test', 'default'], message: 'Import `test` from tests/support/test (it fails on unhandled page errors).',
      })) }],
    },
  },
  {
    files: ['src/**/*.ts', 'packages/*/src/**/*.ts', 'packages/shared/**/*.ts'],
    plugins: { wobble: { rules: { 'no-unlabeled-any': noUnlabeledAny } } },
    rules: { 'wobble/no-unlabeled-any': 'error' },
  },
);
