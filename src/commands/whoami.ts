import {
  authenticatedLogin,
  isGitHubAuthenticated,
  resolveGitHubToken,
} from '../core/github-auth.js';
import type { CommandOptions } from '../core/options.js';

/** Usage text for `kitcrate whoami`. */
export const WHOAMI_USAGE = `Usage: kitcrate whoami

Print the GitHub account kitcrate's calls act as, or say that there is none.
Exits 1 when not logged in.

Options:
  --json    Machine-readable output: { loggedIn, login }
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
    if (options.json) {
      console.log(JSON.stringify({ loggedIn: true, login: null }, null, 2));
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
