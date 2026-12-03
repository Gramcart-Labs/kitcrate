import { currentGitHubLogin, gh, hasGitHubToken, runInteractive } from '../git/index.js';

/** The GitHub host every command here authenticates against. */
export const GITHUB_HOST = 'github.com';

/** The page GitHub's device flow asks the user to open, with a code to enter there. */
export const DEVICE_LOGIN_URL = 'https://github.com/login/device';

/**
 * Whether a GitHub token is configured at all, from gh's login, `GH_TOKEN`, or
 * a credential store.
 *
 * Asked locally, from the token's presence. `gh auth status` answers a different
 * question: it validates the token over the network, so an outage, a proxy, or
 * an offline laptop reads as "not logged in", and the login offered for it
 * could not work either.
 */
export async function isGitHubAuthenticated(cwd?: string): Promise<boolean> {
  return hasGitHubToken(GITHUB_HOST, cwd);
}

/** The login of the authenticated account, or null when gh could not name one. */
export async function authenticatedLogin(cwd?: string): Promise<string | null> {
  return currentGitHubLogin(cwd);
}

/** What a login attempt ended with. */
export interface LoginResult {
  /** Whether gh's login completed. */
  readonly ok: boolean;
  /** The account now authenticated, when gh could name one. */
  readonly login: string | null;
  /** Whether git was configured to use the login, so an https push has a credential. */
  readonly gitCredentials: boolean;
}

/**
 * Sign in through gh's browser flow, then let git use the same credentials.
 *
 * gh runs GitHub's device flow itself: it prints a one-time code, opens the
 * browser on the device page, and stores the token in the system credential
 * store. kitcrate never sees the token, which is why this is the login it
 * implements rather than one of its own.
 */
export async function loginWithGh(cwd: string): Promise<LoginResult> {
  const code = await runInteractive(
    'gh',
    ['auth', 'login', '--hostname', GITHUB_HOST, '--git-protocol', 'https', '--web'],
    cwd
  );
  if (code !== 0) return { ok: false, login: null, gitCredentials: false };

  const setup = await gh(['auth', 'setup-git', '--hostname', GITHUB_HOST], cwd);

  // The login is done either way: reading the account name needs the network,
  // and a flaky one must not turn a completed login into a failure.
  return { ok: true, login: await authenticatedLogin(cwd), gitCredentials: setup.code === 0 };
}

/** Remove the stored login for this host. Does not revoke the token on GitHub. */
export async function logoutFromGh(cwd: string): Promise<boolean> {
  const login = await authenticatedLogin(cwd);
  const args = ['auth', 'logout', '--hostname', GITHUB_HOST];
  if (login !== null) args.push('--user', login);
  const result = await gh(args, cwd);
  return result.code === 0;
}

/** What to say when a command needs GitHub and nothing is signed in. */
export function notLoggedInMessage(command: string): string {
  return (
    `kitcrate ${command} needs GitHub access, and gh has no token.\n` +
    `Sign in with \`kitcrate login\`, or set GH_TOKEN to a token you already have.`
  );
}

/** Whether a token comes from the environment, which gh uses instead of a stored login. */
export function tokenFromEnvironment(): boolean {
  return process.env['GH_TOKEN'] !== undefined || process.env['GITHUB_TOKEN'] !== undefined;
}
