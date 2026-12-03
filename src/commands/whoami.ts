import {
  authenticatedLogin,
  isGitHubAuthenticated,
  resolveGitHubToken,
} from '../core/github-auth.js';
import type { CommandOptions } from '../core/options.js';

/** Usage text for `kitcrate whoami`. */
export const WHOAMI_USAGE = `Usage: kitcrate whoami

Print the GitHub account kitcrate's calls act as, or say that there is none.
Exits 1 when not logged in, and when logged in but the account cannot be read.

Options:
  --json    Machine-readable output: { loggedIn, login, error? }
  --debug   Include stack traces on errors`;

/** Handle the `kitcrate whoami` command. */
export async function whoamiCommand(_argv: string[], options: CommandOptions): Promise<number> {
  await resolveGitHubToken();

  if (!(await isGitHubAuthenticated())) {
    if (options.json) {
      console.log(JSON.stringify({ loggedIn: false, login: null }, null, 2));
    } else {
      console.error('Not logged in to GitHub. Run `kitcrate login` to sign in.');
    }
    return 1;
  }

  const login = await authenticatedLogin();
  if (login === null) {
    // gh is authenticated but would not say as whom, so this run failed. The
    // JSON must say so too: `login: null` alone reads as "logged in, name
    // unknown", which is a different thing from "signed in, but the answer did
    // not arrive". `error` carries that, next to the same exit code the human
    // message uses.
    if (options.json) {
      console.log(
        JSON.stringify(
          {
            loggedIn: true,
            login: null,
            error: 'logged in, but the account could not be read',
          },
          null,
          2
        )
      );
    } else {
      console.error('Logged in to GitHub, but the account could not be read. Is GitHub reachable?');
    }
    return 1;
  }

  if (options.json) {
    console.log(JSON.stringify({ loggedIn: true, login }, null, 2));
  } else {
    console.log(login);
  }
  return 0;
}
