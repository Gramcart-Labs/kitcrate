import { chmod, mkdir, readFile, rm, writeFile } from 'fs/promises';
import { homedir } from 'os';
import { dirname, join } from 'path';

/** The keychain entry's service and account, which name kitcrate's GitHub login. */
const SERVICE = 'kitcrate';
const ACCOUNT = 'github.com';

/** Where a stored GitHub token lives: the OS keychain, or a file when there is none. */
export interface TokenStore {
  /** A short description of the storage, for the message after a login. */
  readonly location: string;
  read(): Promise<string | null>;
  write(token: string): Promise<void>;
  /** Remove the token. True when one was there. */
  remove(): Promise<boolean>;
}

/** The slice of `@napi-rs/keyring` this module uses. */
interface KeyringEntry {
  getPassword(): string | null;
  setPassword(value: string): void;
  deletePassword(): boolean;
}
interface Keyring {
  Entry: new (service: string, account: string) => KeyringEntry;
}

/** The default config directory, following XDG on Linux. */
export function defaultConfigDir(): string {
  return join(process.env['XDG_CONFIG_HOME'] ?? join(homedir(), '.config'), 'kitcrate');
}

/** The file the token is written to when no keychain answers. */
export function credentialsFile(configDir = defaultConfigDir()): string {
  return join(configDir, 'credentials.json');
}

/**
 * The OS keychain, or null when this machine has none (a headless server, a
 * container, a platform the native module does not build for). The import is
 * dynamic because a missing native binding fails at load, not at use.
 */
async function loadKeyring(): Promise<Keyring | null> {
  try {
    const module = (await import('@napi-rs/keyring')) as unknown as Keyring;
    // A keychain that cannot reach its secret service throws here rather than
    // at import, so probe it once before promising it works.
    new module.Entry(SERVICE, '__probe__').getPassword();
    return module;
  } catch {
    return null;
  }
}

/** A token file only this user can read, in a directory only this user can enter. */
async function writePrivateFile(path: string, token: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, `${JSON.stringify({ token }, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  // An existing file keeps its old mode, so set it again.
  await chmod(path, 0o600);
}

/** The token in the file, or null when the file or the token is missing. */
async function readPrivateFile(path: string): Promise<string | null> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  try {
    const parsed = JSON.parse(raw) as { token?: unknown };
    return typeof parsed.token === 'string' && parsed.token !== '' ? parsed.token : null;
  } catch {
    return null;
  }
}

/** A file-backed store, for a machine with no keychain and for tests. */
export function fileTokenStore(configDir = defaultConfigDir()): TokenStore {
  const path = credentialsFile(configDir);
  return {
    location: `file ${path} (mode 0600)`,
    read: () => readPrivateFile(path),
    write: (token) => writePrivateFile(path, token),
    remove: async () => {
      const existed = (await readPrivateFile(path)) !== null;
      await rm(path, { force: true });
      return existed;
    },
  };
}

/** A keychain-backed store. */
function keychainTokenStore(keyring: Keyring): TokenStore {
  const entry = (): KeyringEntry => new keyring.Entry(SERVICE, ACCOUNT);
  return {
    location: 'the system keychain',
    read: async () => entry().getPassword(),
    write: async (token) => entry().setPassword(token),
    remove: async () => entry().deletePassword(),
  };
}

/**
 * The store to use: the OS keychain when it answers, a private file otherwise.
 * `configDir` is only read by the file store, which is how a test stays out of
 * the real keychain.
 */
export async function createTokenStore(
  options: { readonly configDir?: string } = {}
): Promise<TokenStore> {
  // An explicit directory means a file: that is how a machine with no keychain
  // (and a test, which must not touch the real one) asks for it.
  const configDir = options.configDir ?? process.env['KITCRATE_CONFIG_DIR'];
  if (configDir !== undefined) return fileTokenStore(configDir);
  const keyring = await loadKeyring();
  return keyring === null ? fileTokenStore() : keychainTokenStore(keyring);
}
