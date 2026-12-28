import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: [
      'dist/**/*',
      'node_modules/**/*',
      '.gmp_cache/**/*',
      '.playwright-cli/**/*',
      'src/**/*',
      'server/**/*',
      'backend/**/*',
      'server.ts',
      'vite.config.ts',
      'firestore.rules.test.ts',
    ],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
