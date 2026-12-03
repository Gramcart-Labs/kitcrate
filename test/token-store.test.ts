import { mkdtemp, rm, stat, writeFile, readFile } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createTokenStore,
  credentialsFile,
  fileTokenStore,
  resilientTokenStore,
  type TokenStore,
} from '../src/core/token-store.js';

describe('the token store', () => {
  let configDir: string;

  beforeEach(async () => {
    configDir = await mkdtemp(join(tmpdir(), 'kitcrate-tokens-'));
  });

  afterEach(async () => {
    await rm(configDir, { recursive: true, force: true });
  });

  it('round-trips a token through the file store and removes it', async () => {
    const store = fileTokenStore(configDir);

    expect(await store.read()).toBeNull();
    await store.write('gho_test_token');
    expect(await store.read()).toBe('gho_test_token');
    expect(await store.remove()).toBe(true);
    expect(await store.read()).toBeNull();
    // Nothing left to remove.
    expect(await store.remove()).toBe(false);
  });

  it('writes the file readable by its owner only', async () => {
    await fileTokenStore(configDir).write('gho_test_token');

    const mode = (await stat(credentialsFile(configDir))).mode & 0o777;
    expect(mode).toBe(0o600);
  });

  it('tightens a file that was already there with looser permissions', async () => {
    const path = credentialsFile(configDir);
    await writeFile(path, '{"token":"old"}\n', { mode: 0o644 });

    await fileTokenStore(configDir).write('new');

    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(await readFile(path, 'utf8')).toContain('new');
  });

  it('falls back to the file when the keychain refuses the write', async () => {
    // What a locked keyring or a dismissed unlock prompt looks like.
    const lockedKeychain: TokenStore = {
      read: async () => {
        throw new Error('Secret Service: unlock prompt was dismissed');
      },
      write: async () => {
        throw new Error('Secret Service: unlock prompt was dismissed');
      },
      remove: async () => {
        throw new Error('Secret Service: unlock prompt was dismissed');
      },
    };
    const store = resilientTokenStore(lockedKeychain, fileTokenStore(configDir));

    expect(await store.write('kept-anyway')).toBe('file');
    expect(await store.read()).toBe('kept-anyway');
    expect(await store.remove()).toBe(true);
    expect(await store.read()).toBeNull();
  });

  it('keeps the token in the keychain when it takes it', async () => {
    let kept: string | null = null;
    const keychain: TokenStore = {
      read: async () => kept,
      write: async (token) => {
        kept = token;
        return 'keychain';
      },
      remove: async () => {
        const had = kept !== null;
        kept = null;
        return had;
      },
    };
    const store = resilientTokenStore(keychain, fileTokenStore(configDir));

    expect(await store.write('in-keychain')).toBe('keychain');
    expect(await store.read()).toBe('in-keychain');
    // The file was never touched.
    expect(await fileTokenStore(configDir).read()).toBeNull();
  });

  it('reads a corrupt file as no token rather than throwing', async () => {
    await writeFile(credentialsFile(configDir), 'not json', 'utf8');

    expect(await fileTokenStore(configDir).read()).toBeNull();
  });

  it('uses the file when an explicit directory is given, and never the keychain', async () => {
    const store = await createTokenStore({ configDir });

    await store.write('a-token');
    expect(await store.read()).toBe('a-token');
    expect((await stat(credentialsFile(configDir))).mode & 0o777).toBe(0o600);
  });
});
