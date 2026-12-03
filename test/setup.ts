import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

/**
 * No test may read or write the machine's real GitHub login, which lives in the
 * OS keychain. An explicit config directory selects the file store instead, so
 * every suite gets a scratch one, and it is removed when the run ends.
 */
const configDir = mkdtempSync(join(tmpdir(), 'kitcrate-test-config-'));
process.env['KITCRATE_CONFIG_DIR'] = configDir;
process.on('exit', () => rmSync(configDir, { recursive: true, force: true }));
