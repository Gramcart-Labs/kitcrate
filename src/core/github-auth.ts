import { configureGitHubAuth, currentGitHubLogin, hasGitHubToken } from '../git/index.js';
import { createTokenStore, type TokenLocation, type TokenStore } from './token-store.js';
import {
  pollForAccessToken,
  requestDeviceCode,
  type DeviceCode,
  type OAuthOptions,
} from './github-oauth.js';

/** The GitHub host every command here authenticates against. */
export const GITHUB_HOST = 'github.com';

/** Re-exported so a command shows the same page the flow was given. */
export { VERIFICATION_URL as DEVICE_LOGIN_URL } from './github-oauth.js';

/** The token from the environment, which gh prefers over any stored login. */
export function tokenFromEnvironment(): string | undefined {
  return process.env['GH_TOKEN'] ?? process.env['GITHUB_TOKEN'];
}

/**
 * The token kitcrate's gh and git calls run with: the environment's, else the
 * stored login. Also configures the process, so every later call carries it.
 */
export async function resolveGitHubToken(store?: TokenStore): Promise<string | undefined> {
  const token =
    tokenFromEnvironment() ?? (await (store ?? (await createTokenStore())).read()) ?? undefined;
  configureGitHubAuth(token);
  return token;
}

/**
 * Whether GitHub is usable at all: kitcrate holds a token, or gh has a login
 * of its own. The second is asked locally of `gh auth token`'s exit code.
 */
export async function isGitHubAuthenticated(cwd?: string): Promise<boolean> {
  if (tokenFromEnvironment() !== undefined) return true;
  if ((await (await createTokenStore()).read()) !== null) return true;
  return hasGitHubToken(GITHUB_HOST, cwd);
}

/** The login of the account the gh calls act as, or null when gh could not name one. */
export async function authenticatedLogin(cwd?: string): Promise<string | null> {
  return currentGitHubLogin(cwd);
}

/** Whether a browser login can be shown and its progress read. */
export function canPrompt(): boolean {
  return process.stdin.isTTY === true && process.stdout.isTTY === true;
}

/** What a login attempt ended with. */
export interface LoginResult {
  /** Whether GitHub issued a token and kitcrate stored it. */
  readonly ok: boolean;
  /** The account now authenticated, when gh could name one. */
  readonly login: string | null;
  /** Where the token was kept, when the login succeeded. */
  readonly storage?: TokenLocation;
  /** Why it stopped, when it did. */
  readonly reason?: string;
}

/** What the CLI does around the flow: show the code, and report the wait. */
export interface LoginHooks {
  /** The code was received: show the URL and the code to type. */
  readonly onCode: (code: DeviceCode) => void;
  /** About to wait this many seconds before polling again. */
  readonly onWait?: (seconds: number) => void;
}

/**
 * Sign in with GitHub's device flow and store the token.
 *
 * The flow is the one the issue describes: request a code, show the URL and
 * the code, poll until the user finishes in the browser, then keep the token.
 * The client id is public; there is no client secret anywhere in kitcrate.
 */
export async function loginWithDeviceFlow(
  hooks: LoginHooks,
  options: { readonly oauth?: OAuthOptions; readonly store?: TokenStore } = {}
): Promise<LoginResult> {
  const store = options.store ?? (await createTokenStore());
  const oauth = options.oauth ?? {};

  const code = await requestDeviceCode(oauth);
  hooks.onCode(code);

  const outcome = await pollForAccessToken({
    ...oauth,
    deviceCode: code.deviceCode,
    interval: code.interval,
    expiresIn: code.expiresIn,
    ...(hooks.onWait !== undefined && { onWait: hooks.onWait }),
  });
  if (!outcome.ok) {
    const reason =
      outcome.reason === 'expired'
        ? 'the code expired before it was entered'
        : outcome.reason === 'denied'
          ? 'the login was refused in the browser'
          : outcome.reason === 'timeout'
            ? 'no answer came before the code expired'
            : `GitHub answered with an error: ${outcome.detail ?? 'unknown'}`;
    return { ok: false, login: null, reason };
  }

  let storage: TokenLocation;
  try {
    storage = await store.write(outcome.token);
  } catch (error) {
    // Neither the keychain nor the file would take it: say so plainly rather
    // than let a platform error end the command that asked for the login.
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, login: null, reason: `the token could not be stored: ${detail}` };
  }
  configureGitHubAuth(outcome.token);
  return { ok: true, login: await authenticatedLogin(), storage };
}

/** Remove kitcrate's stored token. True when one was there. */
export async function logoutStoredLogin(store?: TokenStore): Promise<boolean> {
  const removed = await (store ?? (await createTokenStore())).remove();
  configureGitHubAuth(tokenFromEnvironment());
  return removed;
}

/** What to say when a command needs GitHub and nothing is signed in. */
export function notLoggedInMessage(command: string): string {
  return (
    `kitcrate ${command} needs GitHub access, and no login is stored.\n` +
    `Sign in with \`kitcrate login\`, or set GH_TOKEN to a token you already have.`
  );
}
