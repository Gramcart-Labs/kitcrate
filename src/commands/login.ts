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
  --json    Machine-readable output
  --debug   Include stack traces on errors`;

/** One line of the machine-readable answer, on success and on failure alike. */
function reportLogin(json: boolean, loggedIn: boolean, login: string | null): void {
  if (json) console.log(JSON.stringify({ loggedIn, login }, null, 2));
}

/** Handle the `kitcrate login` command. */
export async function loginCommand(_argv: string[], options: CommandOptions): Promise<number> {
  const cwd = process.cwd();
  if (await isGitHubAuthenticated(cwd)) {
    const login = await authenticatedLogin(cwd);
    if (options.json) {
      reportLogin(true, true, login);
    } else if (login !== null) {
      console.log(`Already logged in to GitHub as ${login}.`);
    } else {
      console.log('Already logged in to GitHub.');
    }
    return 0;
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
  if (options.yes || options.json || !isInteractive()) {
    console.error(
      'A GitHub login needs a terminal: it prints a code and waits for the browser.\n' +
        'Run `kitcrate login` from a terminal, or set GH_TOKEN to a token you already have.'
    );
    reportLogin(options.json, false, null);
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
    reportLogin(options.json, false, null);
    return false;
  }

  if (!result.gitCredentials) {
    console.error(
      'Signed in, but git was not configured to use the login (`gh auth setup-git` failed). ' +
        'An https push may ask for a username and password.'
    );
  }

  if (options.json) {
    reportLogin(true, true, result.login);
  } else {
    console.log(
      result.login === null ? 'Logged in to GitHub.' : `Logged in to GitHub as ${result.login}.`
    );
  }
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
  options: CommandOptions
): Promise<boolean> {
  if (await isGitHubAuthenticated()) return true;

  if (options.yes || options.json || !isInteractive()) {
    console.error(notLoggedInMessage(command));
    return false;
  }

  const answer = await confirm({
    message: 'You are not logged into GitHub. Log in now?',
    initialValue: true,
  });
  if (isCancel(answer) || !answer) {
    console.error(notLoggedInMessage(command));
    return false;
  }
  return runLogin(options);
}
