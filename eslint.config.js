// ESLint flat config: the project's static analysis rules.
// Runs locally with `npm run lint` and in CI (.github/workflows/ci.yml), where any error or warning fails the build.
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  {
    ignores: ['node_modules/**', 'uploads/**', 'coverage/**', 'reports/**']
  },
  {
    files: ['**/*.js'],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'commonjs',
      globals: {
        ...globals.node
      }
    },
    linterOptions: {
      reportUnusedDisableDirectives: 'error'
    },
    rules: {
      ...js.configs.recommended.rules,
      // Bugs
      eqeqeq: ['error', 'always'],
      'no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          caughtErrors: 'all',
          caughtErrorsIgnorePattern: '^_',
          ignoreRestSiblings: true
        }
      ],
      'no-unreachable-loop': 'error',
      'no-promise-executor-return': 'error',
      'no-self-compare': 'error',
      'no-template-curly-in-string': 'error',
      'no-unmodified-loop-condition': 'error',
      'no-constructor-return': 'error',
      'array-callback-return': 'error',
      // Security
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-throw-literal': 'error',
      // Maintainability / code smells
      'no-var': 'error',
      'prefer-const': ['error', { ignoreReadBeforeAssign: true }],
      'no-shadow': ['error', { builtinGlobals: false }],
      'no-useless-concat': 'error',
      'no-useless-return': 'error',
      'no-lonely-if': 'error',
      'no-else-return': ['error', { allowElseIf: false }],
      'object-shorthand': ['error', 'properties'],
      'prefer-template': 'off',
      complexity: ['warn', 25],
      'max-depth': ['warn', 4],
      'max-params': ['warn', 5],
      'max-nested-callbacks': ['warn', 4]
    }
  },
  {
    files: ['frontend/js/**/*.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'script',
      globals: {
        ...globals.browser,
        module: 'readonly'
      }
    },
    rules: {
      // window.confirm is kept on purpose: it is the delete/replace confirmation required by AT-10.1.
      'no-script-url': 'error',
      'no-console': 'error'
    }
  },
  {
    files: ['tests/**/*.js'],
    rules: {
      // Test files nest describe/test/callbacks deeply by design, and use the
      // `new Promise(resolve => server.close(resolve))` idiom.
      'max-nested-callbacks': 'off',
      'no-promise-executor-return': 'off'
    }
  }
];
