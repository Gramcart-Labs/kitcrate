import { mkdtemp, writeFile, readFile, rm, chmod } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureGitHubLogin, loginCommand } from '../src/commands/login.js';
import { loginWithGh } from '../src/core/github-auth.js';
import * as terminal from '../src/core/terminal.js';
import { runInteractive } from '../src/git/index.js';
import { logoutCommand } from '../src/commands/logout.js';
import { whoamiCommand } from '../src/commands/whoami.js';
import type { CommandOptions } from '../src/core/options.js';

/**
 * A stand-in for the `gh` calls the auth commands make. `auth token` answers
 * from `$GH_STUB_LOGGED_IN` (logged in by default) and prints a placeholder,
 * `auth login`, `auth setup-git` and `auth logout` record their arguments (and
 * `auth login` fails when `$GH_STUB_LOGIN_FAILS` is 1), and `api user` names
 * the account, or fails when no login exists.
 */
const GH_STUB = `#!/bin/sh
log="$GH_STUB_LOG"
case "$1" in
  auth)
    case "$2" in
      token) [ "\${GH_STUB_LOGGED_IN:-1}" = "1" ] && { echo "stub-token"; exit 0; } || exit 1 ;;
      login|setup-git|logout)
        if [ "$2" = "login" ] && [ "\${GH_STUB_LOGIN_FAILS:-0}" = "1" ]; then
          printf 'auth login failed\n' >> "$log"
          exit 1
        fi
        printf 'auth %s' "$2" >> "$log"
        shift 2
        while [ $# -gt 0 ]; do printf ' %s' "$1" >> "$log"; shift; done
        printf '\\n' >> "$log"
        exit 0 ;;
    esac
    exit 1 ;;
  api)
    case "$2" in
      user) [ "\${GH_STUB_LOGGED_IN:-1}" = "1" ] && [ "\${GH_STUB_API_USER_FAILS:-0}" != "1" ] && echo "stub-user" || exit 1 ;;
    esac
    exit 0 ;;
esac
exit 1
`;

const OPTIONS: CommandOptions = { yes: true, json: true, debug: false, global: false };

describe('the GitHub auth commands', () => {
  let root: string;
  let binDir: string;
  let originalPath: string | undefined;
  let originalEnv: Record<string, string | undefined> = {};

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'kitcrate-auth-'));
    binDir = await mkdtemp(join(tmpdir(), 'kitcrate-bin-'));
    const stub = join(binDir, 'gh');
    await writeFile(stub, GH_STUB, 'utf8');
    await chmod(stub, 0o755);

    originalPath = process.env['PATH'];
    process.env['PATH'] = `${binDir}:${originalPath ?? ''}`;
    setStubEnv('GH_STUB_LOG', join(root, 'gh.log'));
    await writeFile(join(root, 'gh.log'), '', 'utf8');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (originalPath === undefined) delete process.env['PATH'];
    else process.env['PATH'] = originalPath;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    originalEnv = {};
    await rm(root, { recursive: true, force: true });
    await rm(binDir, { recursive: true, force: true });
  });

  function setStubEnv(name: string, value: string): void {
    if (!(name in originalEnv)) originalEnv[name] = process.env[name];
    process.env[name] = value;
  }

  async function ghLog(): Promise<string> {
    return readFile(join(root, 'gh.log'), 'utf8');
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
    it('names the account gh acts as', async () => {
      const { code, stdout } = await run(whoamiCommand);

      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toEqual({ loggedIn: true, login: 'stub-user' });
    });

    it('exits 1 when nothing is logged in', async () => {
      setStubEnv('GH_STUB_LOGGED_IN', '0');

      const { code, stdout } = await run(whoamiCommand);

      expect(code).toBe(1);
      expect(JSON.parse(stdout)).toEqual({ loggedIn: false, login: null });
    });

    it('exits 1 with a reachability message when logged in but the account cannot be read', async () => {
      // A token is configured; naming the account needs the network.
      setStubEnv('GH_STUB_API_USER_FAILS', '1');

      const { code, stderr } = await run(whoamiCommand, { ...OPTIONS, json: false });

      expect(code).toBe(1);
      expect(stderr).toContain('could not be read');
    });
  });

  describe('login', () => {
    it('does nothing when already logged in, and names the account', async () => {
      const { code, stdout } = await run(loginCommand);

      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toEqual({ loggedIn: true, login: 'stub-user' });
      // The browser flow was not started.
      expect(await ghLog()).not.toContain('auth login');
    });

    it('refuses to start a browser flow with no terminal, and says how to sign in', async () => {
      setStubEnv('GH_STUB_LOGGED_IN', '0');

      // Neither --yes nor --json: the missing terminal is the only refusal.
      const { code, stderr } = await run(loginCommand, { ...OPTIONS, yes: false, json: false });

      expect(code).toBe(1);
      expect(stderr).toContain('interactive');
      expect(stderr).toContain('GH_TOKEN');
      expect(await ghLog()).not.toContain('auth login');
    });

    it('does not claim success when a token is configured but the account cannot be read', async () => {
      setStubEnv('GH_STUB_API_USER_FAILS', '1');

      const { code, stderr } = await run(loginCommand, { ...OPTIONS, json: false });

      expect(code).toBe(1);
      expect(stderr).toContain('could not be reached');
      expect(await ghLog()).not.toContain('auth login');
    });
  });

  describe('logout', () => {
    it('removes the stored login for the account and the host', async () => {
      const { code, stdout } = await run(logoutCommand);

      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toEqual({ loggedOut: true, login: 'stub-user' });
      expect((await ghLog()).trim()).toBe('auth logout --hostname github.com --user stub-user');
    });

    it('says there is nothing to remove when not logged in', async () => {
      setStubEnv('GH_STUB_LOGGED_IN', '0');

      const { code, stdout } = await run(logoutCommand);

      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toEqual({ loggedOut: true, login: null });
      expect(await ghLog()).not.toContain('auth logout');
    });

    it('removes nothing when the confirmation is declined', async () => {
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
      expect(questions).toEqual(['Log out of GitHub as stub-user?']);
      expect(await ghLog()).not.toContain('auth logout');
    });

    it('removes the login when the confirmation is accepted', async () => {
      vi.spyOn(terminal, 'isInteractive').mockReturnValue(true);

      const { code } = await run(
        logoutCommand,
        { ...OPTIONS, yes: false, json: false },
        async () => true
      );

      expect(code).toBe(0);
      expect((await ghLog()).trim()).toBe('auth logout --hostname github.com --user stub-user');
    });

    it('removes nothing under --json without --yes when it cannot ask', async () => {
      const { code, stderr } = await run(logoutCommand, {
        ...OPTIONS,
        yes: false,
        json: true,
      });

      expect(code).toBe(1);
      expect(stderr).toContain('Pass --yes');
      expect(await ghLog()).not.toContain('auth logout');
    });

    it('refuses to remove the login without --yes when it cannot ask', async () => {
      const { code, stderr } = await run(logoutCommand, { ...OPTIONS, yes: false, json: false });

      expect(code).toBe(1);
      expect(stderr).toContain('Pass --yes');
      expect(await ghLog()).not.toContain('auth logout');
    });
  });

  describe('the login gate', () => {
    it('starts no login when the question is declined', async () => {
      setStubEnv('GH_STUB_LOGGED_IN', '0');
      vi.spyOn(terminal, 'isInteractive').mockReturnValue(true);

      const allowed = await ensureGitHubLogin(
        'create',
        { ...OPTIONS, yes: false, json: false },
        async () => false
      );

      expect(allowed).toBe(false);
      expect(await ghLog()).not.toContain('auth login');
    });

    it('lets the command run when GitHub is already authenticated', async () => {
      expect(await ensureGitHubLogin('create', OPTIONS)).toBe(true);
    });

    it('stops a run that cannot ask, and says how to sign in', async () => {
      setStubEnv('GH_STUB_LOGGED_IN', '0');
      const errors: string[] = [];
      vi.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => {
        errors.push(parts.map(String).join(' '));
      });

      const allowed = await ensureGitHubLogin('create', OPTIONS);

      expect(allowed).toBe(false);
      expect(errors.join('\n')).toContain('kitcrate login');
    });
  });

  describe('loginWithGh', () => {
    it('runs the browser login, then lets git use it', async () => {
      const result = await loginWithGh(root);

      expect(result).toEqual({ ok: true, login: 'stub-user', gitCredentials: true });
      expect((await ghLog()).trim().split('\n')).toEqual([
        'auth login --hostname github.com --git-protocol https --web',
        'auth setup-git --hostname github.com',
      ]);
    });

    it('reports a failed login and leaves git alone', async () => {
      setStubEnv('GH_STUB_LOGIN_FAILS', '1');

      const result = await loginWithGh(root);

      expect(result.ok).toBe(false);
      expect(await ghLog()).not.toContain('setup-git');
    });
  });
});

describe('runInteractive', () => {
  it('reports a program that cannot be started as exit code 1', async () => {
    expect(await runInteractive('kitcrate-no-such-program', [])).toBe(1);
  });
});
