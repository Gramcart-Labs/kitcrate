import { mkdtemp, writeFile, rm, chmod } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureGitHubLogin, loginCommand } from '../src/commands/login.js';
import { logoutCommand } from '../src/commands/logout.js';
import { whoamiCommand } from '../src/commands/whoami.js';
import { loginWithDeviceFlow, resolveGitHubToken } from '../src/core/github-auth.js';
import { fileTokenStore, type TokenStore } from '../src/core/token-store.js';
import { configureGitHubAuth } from '../src/git/index.js';
import * as terminal from '../src/core/terminal.js';
import type { CommandOptions } from '../src/core/options.js';

/**
 * A stand-in for `gh`. `auth token` answers from `$GH_STUB_LOGGED_IN` (logged
 * in by default) and prints a placeholder, and `api user` names the account,
 * or fails when `$GH_STUB_API_USER_FAILS` is 1.
 */
const GH_STUB = `#!/bin/sh
case "$1" in
  auth)
    case "$2" in
      token) [ "\${GH_STUB_LOGGED_IN:-1}" = "1" ] && { echo "stub-gh-token"; exit 0; } || exit 1 ;;
    esac
    exit 1 ;;
  api)
    case "$2" in
      user)
        # A real gh only answers this when signed in: with no login there is no
        # token for it to use, so it fails the same way the token check does.
        [ "\${GH_STUB_LOGGED_IN:-1}" = "1" ] || exit 1
        [ "\${GH_STUB_API_USER_FAILS:-0}" != "1" ] && echo "stub-user" || exit 1 ;;
    esac
    exit 0 ;;
esac
exit 1
`;

const OPTIONS: CommandOptions = { yes: true, json: true, debug: false, global: false };

describe('the GitHub auth commands', () => {
  let root: string;
  let configDir: string;
  let binDir: string;
  let originalPath: string | undefined;
  let originalEnv: Record<string, string | undefined> = {};

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'kitcrate-auth-'));
    binDir = await mkdtemp(join(tmpdir(), 'kitcrate-bin-'));
    configDir = await mkdtemp(join(tmpdir(), 'kitcrate-config-'));
    const stub = join(binDir, 'gh');
    await writeFile(stub, GH_STUB, 'utf8');
    await chmod(stub, 0o755);

    originalPath = process.env['PATH'];
    process.env['PATH'] = `${binDir}:${originalPath ?? ''}`;
    // The file store, so a test never writes to the machine's real keychain.
    setEnv('KITCRATE_CONFIG_DIR', configDir);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    configureGitHubAuth(undefined);
    if (originalPath === undefined) delete process.env['PATH'];
    else process.env['PATH'] = originalPath;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    originalEnv = {};
    await rm(root, { recursive: true, force: true });
    await rm(binDir, { recursive: true, force: true });
    await rm(configDir, { recursive: true, force: true });
  });

  function setEnv(name: string, value: string): void {
    if (!(name in originalEnv)) originalEnv[name] = process.env[name];
    process.env[name] = value;
  }

  /** Put a token where `kitcrate login` would store one. */
  async function storeToken(token = 'stored-token'): Promise<void> {
    await fileTokenStore(configDir).write(token);
  }

  async function run(
    command: (
      argv: string[],
      options: CommandOptions,
      ask?: (message: string, initialValue: boolean) => Promise<boolean | symbol>
    ) => Promise<number>,
    options: CommandOptions = OPTIONS,
    ask?: (message: string, initialValue: boolean) => Promise<boolean | symbol>
  ): Promise<{ code: number; stdout: string; stderr: string }> {
    const out: string[] = [];
    const err: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...parts: unknown[]) => {
      out.push(parts.map(String).join(' '));
    });
    vi.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => {
      err.push(parts.map(String).join(' '));
    });
    const code = ask === undefined ? await command([], options) : await command([], options, ask);
    return { code, stdout: out.join('\n'), stderr: err.join('\n') };
  }

  describe('whoami', () => {
    it('names the account of a stored token', async () => {
      await storeToken();

      const { code, stdout } = await run(whoamiCommand);

      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toEqual({ loggedIn: true, login: 'stub-user' });
    });

    it('names the account of a token in the environment', async () => {
      setEnv('GH_TOKEN', 'env-token');

      const { code, stdout } = await run(whoamiCommand);

      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toEqual({ loggedIn: true, login: 'stub-user' });
    });

    it('names the account of gh’s own login when kitcrate has no token', async () => {
      const { code, stdout } = await run(whoamiCommand);

      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toEqual({ loggedIn: true, login: 'stub-user' });
    });

    it('exits 1 when nothing is logged in', async () => {
      setEnv('GH_STUB_LOGGED_IN', '0');

      const { code, stdout } = await run(whoamiCommand);

      expect(code).toBe(1);
      expect(JSON.parse(stdout)).toEqual({ loggedIn: false, login: null });
    });

    it('exits 1 with a reachability message when a token exists but the account cannot be read', async () => {
      await storeToken();
      setEnv('GH_STUB_API_USER_FAILS', '1');

      const { code, stderr } = await run(whoamiCommand, { ...OPTIONS, json: false });

      expect(code).toBe(1);
      expect(stderr).toContain('could not be read');
    });

    it('reports the same failure in JSON, not a clean logged-in answer', async () => {
      // `login: null` on its own reads as "signed in, name unknown"; a run that
      // exited 1 must not look like a success to a script reading the JSON.
      await storeToken();
      setEnv('GH_STUB_API_USER_FAILS', '1');

      const { code, stdout } = await run(whoamiCommand, { ...OPTIONS, json: true });

      expect(code).toBe(1);
      expect(JSON.parse(stdout)).toEqual({
        loggedIn: true,
        login: null,
        error: 'logged in, but the account could not be read',
      });
    });
  });

  describe('login', () => {
    it('does nothing when already logged in, and names the account', async () => {
      await storeToken();

      const { code, stdout } = await run(loginCommand);

      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toEqual({ loggedIn: true, login: 'stub-user' });
    });

    it('refuses to start the interactive flow with no terminal, and says how to sign in', async () => {
      setEnv('GH_STUB_LOGGED_IN', '0');

      const { code, stderr } = await run(loginCommand, { ...OPTIONS, yes: false, json: false });

      expect(code).toBe(1);
      expect(stderr).toContain('interactive');
      expect(stderr).toContain('GH_TOKEN');
    });

    it('stores the token the device flow issues, and names the account', async () => {
      const answers = [
        {
          device_code: 'device-123',
          user_code: 'ABCD-1234',
          verification_uri: 'https://github.com/login/device',
          expires_in: 900,
          interval: 0.01,
        },
        { access_token: 'issued-token' },
      ];
      const fetchFn = async (): Promise<{
        ok: boolean;
        status: number;
        json(): Promise<unknown>;
      }> => ({
        ok: true,
        status: 200,
        json: async () => answers.shift(),
      });
      const codes: string[] = [];

      const result = await loginWithDeviceFlow(
        { onCode: (code) => codes.push(code.userCode) },
        { oauth: { fetchFn }, store: fileTokenStore(configDir) }
      );

      expect(result.ok).toBe(true);
      expect(result.login).toBe('stub-user');
      expect(result.storage).toBe('file');
      expect(codes).toEqual(['ABCD-1234']);
      expect(await fileTokenStore(configDir).read()).toBe('issued-token');
    });
  });

  it('reports a store that refuses the token instead of throwing', async () => {
    const refusing: TokenStore = {
      read: async () => null,
      write: async () => {
        throw new Error('disk is full');
      },
      remove: async () => false,
    };
    const answers: unknown[] = [
      {
        device_code: 'device-123',
        user_code: 'ABCD-1234',
        verification_uri: 'https://github.com/login/device',
        expires_in: 900,
        interval: 0.01,
      },
      { access_token: 'issued-token' },
    ];
    const fetchFn = async (): Promise<{
      ok: boolean;
      status: number;
      json(): Promise<unknown>;
    }> => ({ ok: true, status: 200, json: async () => answers.shift() });

    const result = await loginWithDeviceFlow(
      { onCode: () => {} },
      { oauth: { fetchFn }, store: refusing }
    );

    expect(result.ok).toBe(false);
    expect(result.reason).toContain('disk is full');
  });

  describe('logout', () => {
    it('removes the stored token with --yes', async () => {
      await storeToken();

      const { code } = await run(logoutCommand);

      expect(code).toBe(0);
      expect(await fileTokenStore(configDir).read()).toBeNull();
    });

    it('says there is nothing to remove when nothing is stored', async () => {
      const { code, stdout } = await run(logoutCommand);

      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toEqual({ loggedOut: true, login: null });
    });

    it('removes nothing when the confirmation is declined', async () => {
      await storeToken();
      vi.spyOn(terminal, 'isInteractive').mockReturnValue(true);
      const questions: string[] = [];

      const { code } = await run(
        logoutCommand,
        { ...OPTIONS, yes: false, json: false },
        async (message) => {
          questions.push(message);
          return false;
        }
      );

      expect(code).toBe(0);
      expect(questions).toEqual(['Log out of GitHub?']);
      expect(await fileTokenStore(configDir).read()).toBe('stored-token');
    });

    it('removes the token when the confirmation is accepted', async () => {
      await storeToken();
      vi.spyOn(terminal, 'isInteractive').mockReturnValue(true);

      const { code } = await run(
        logoutCommand,
        { ...OPTIONS, yes: false, json: false },
        async () => true
      );

      expect(code).toBe(0);
      expect(await fileTokenStore(configDir).read()).toBeNull();
    });

    it('refuses without --yes when it cannot ask, even under --json', async () => {
      await storeToken();

      const { code, stderr } = await run(logoutCommand, { ...OPTIONS, yes: false, json: true });

      expect(code).toBe(1);
      expect(stderr).toContain('Pass --yes');
      expect(await fileTokenStore(configDir).read()).toBe('stored-token');
    });
  });

  describe('resolving the token', () => {
    it('prefers the environment over the stored login', async () => {
      await storeToken('stored-token');
      setEnv('GH_TOKEN', 'env-token');

      expect(await resolveGitHubToken(await fileTokenStore(configDir))).toBe('env-token');
    });

    it('falls back to the stored login', async () => {
      await storeToken('stored-token');

      expect(await resolveGitHubToken(fileTokenStore(configDir))).toBe('stored-token');
    });
  });

  describe('the login gate', () => {
    it('starts no login when the question is declined', async () => {
      setEnv('GH_STUB_LOGGED_IN', '0');
      vi.spyOn(terminal, 'isInteractive').mockReturnValue(true);

      const allowed = await ensureGitHubLogin(
        'create',
        { ...OPTIONS, yes: false, json: false },
        async () => false
      );

      expect(allowed).toBe(false);
      expect(await fileTokenStore(configDir).read()).toBeNull();
    });

    it('lets the command run when GitHub is already authenticated', async () => {
      expect(await ensureGitHubLogin('create', OPTIONS)).toBe(true);
    });

    it('stops a run that cannot ask, and says how to sign in', async () => {
      setEnv('GH_STUB_LOGGED_IN', '0');
      const errors: string[] = [];
      vi.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => {
        errors.push(parts.map(String).join(' '));
      });

      const allowed = await ensureGitHubLogin('create', OPTIONS);

      expect(allowed).toBe(false);
      expect(errors.join('\n')).toContain('kitcrate login');
    });
  });
});
