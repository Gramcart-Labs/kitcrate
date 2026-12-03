import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['node_modules', 'dist'],
    // Keeps every suite off the machine's real keychain: see test/setup.ts.
    setupFiles: ['./test/setup.ts'],
    // The add/install/remove tests install real skills through the `skills`
    // package — including into the global scope, which links the skill into
    // every agent's directory. On a real machine a global install is genuinely
    // a few seconds of work, well past the 5 s default, so the integration
    // suites get a realistic budget instead of timing out on the write.
    testTimeout: 30_000,
  },
});
