import { confirm, isCancel } from '@clack/prompts';
import {
  authenticatedLogin,
  DEVICE_LOGIN_URL,
  isGitHubAuthenticated,
  loginWithGh,
  notLoggedInMessage,
  tokenFromEnvironment,
} from '../core/github-auth.js';
import { isInteractive } from '../core/terminal.js';
import type { CommandOptions } from '../core/options.js';

/** Usage text for `kitcrate login`. */
export const LOGIN_USAGE = `Usage: kitcrate login

Sign in to GitHub. The browser flow is gh's own: it prints a one-time code,
opens ${DEVICE_LOGIN_URL}, and stores the token in your system credential
store. kitcrate never holds the token.

Already signed in? Nothing happens, and the account is named.

Options:
  --json    Machine-readable output. It implies --yes, so it cannot run the
            interactive login
  --debug   Include stack traces on errors`;

/** A yes/no question and its answer; the CLI uses clack, tests pass their own. */
export type AskConfirm = (message: string, initialValue: boolean) => Promise<boolean | symbol>;

/** The prompt the CLI actually shows. */
export const askConfirm: AskConfirm = (message, initialValue) => confirm({ message, initialValue });

/** Handle the `kitcrate login` command. */
export async function loginCommand(_argv: string[], options: CommandOptions): Promise<number> {
  const cwd = process.cwd();
  if (await isGitHubAuthenticated(cwd)) {
    const login = await authenticatedLogin(cwd);
    if (login !== null) {
      if (options.json) console.log(JSON.stringify({ loggedIn: true, login }, null, 2));
      else console.log(`Already logged in to GitHub as ${login}.`);
      return 0;
    }
    // A token is configured but could not be used to name its account: it may
    // have expired, or GitHub may be unreachable. That is not a success.
    console.error(
      'A GitHub token is configured, but GitHub could not be reached to confirm it.\n' +
        'It may have expired: run `gh auth login` to sign in again, or check your connection.'
    );
    if (options.json) console.log(JSON.stringify({ loggedIn: false, login: null }, null, 2));
    return 1;
  }
  return (await runLogin(options)) ? 0 : 1;
}

/**
 * Run the browser login and report it. Shared by `login` and the gate that
 * offers it to a command which needs GitHub, so the two cannot show a
 * different flow.
 */
export async function runLogin(options: CommandOptions): Promise<boolean> {
  const cwd = process.cwd();
  // The flow prints a code and waits for the browser, and --json implies
  // --yes, so neither flag can run it.
  if (options.yes || options.json || !isInteractive()) {
    console.error(
      'GitHub login is interactive: it prints a code and waits for the browser.\n' +
        'Run `kitcrate login` from a terminal without --yes or --json, or set GH_TOKEN ' +
        'to a token you already have.'
    );
    if (options.json) console.log(JSON.stringify({ loggedIn: false, login: null }, null, 2));
    return false;
  }

  console.log(
    `Opening ${DEVICE_LOGIN_URL} in your browser. If it does not open, visit that address ` +
      'and enter the code gh prints below.'
  );
  const result = await loginWithGh(cwd);
  if (!result.ok) {
    console.error('GitHub login did not complete.');
    // gh refuses to store a login while a token is in the environment, so the
    // only remedy is the one kitcrate would otherwise never mention.
    if (tokenFromEnvironment()) {
      console.error(
        'GH_TOKEN or GITHUB_TOKEN is set, and gh uses it instead of storing a login. ' +
          'Unset it, then try again.'
      );
    }
    return false;
  }

  if (!result.gitCredentials) {
    console.error(
      'Signed in, but git was not configured to use the login (`gh auth setup-git` failed). ' +
        'An https push may ask for a username and password.'
    );
  }

  console.log(
    result.login === null ? 'Logged in to GitHub.' : `Logged in to GitHub as ${result.login}.`
  );
  return true;
}

/**
 * Make sure GitHub is usable before a command that needs it, offering the
 * login when it is not.
 *
 * A run that cannot ask says how to sign in instead of failing with whatever
 * gh's own error would be. Returns false when the command must not run.
 */
export async function ensureGitHubLogin(
  command: string,
  options: CommandOptions,
  ask: AskConfirm = askConfirm
): Promise<boolean> {
  if (await isGitHubAuthenticated()) return true;

  if (options.yes || options.json || !isInteractive()) {
    console.error(notLoggedInMessage(command));
    return false;
  }

  const answer = await ask('You are not logged into GitHub. Log in now?', true);
  if (isCancel(answer) || answer !== true) {
    console.error(notLoggedInMessage(command));
    return false;
  }
  return runLogin(options);
}
