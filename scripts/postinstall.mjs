/**
 * Run the bundled postinstall, if this checkout has been built.
 *
 * `npm install` runs this after installing the package, but the same hook also
 * runs when a contributor installs dependencies in the repository itself — and
 * there `dist/` does not exist until the first build. A postinstall that throws
 * fails the whole install, so a missing build is a no-op rather than an error:
 * the skill is a convenience, and nothing about installing the tool depends on
 * it.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const bundle = fileURLToPath(new URL('../dist/setup/postinstall.js', import.meta.url));

if (!existsSync(bundle)) {
  process.exit(0);
}

try {
  await import(bundle);
} catch {
  // The bundle reports its own problems in one line; never fail the install.
  process.exit(0);
}
