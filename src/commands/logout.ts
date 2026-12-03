import { isCancel } from '@clack/prompts';
import {
  authenticatedLogin,
  isGitHubAuthenticated,
  logoutFromGh,
  tokenFromEnvironment,
} from '../core/github-auth.js';
import { isInteractive } from '../core/terminal.js';
import { askConfirm, type AskConfirm } from './login.js';
import type { CommandOptions } from '../core/options.js';

/** Usage text for `kitcrate logout`. */
export const LOGOUT_USAGE = `Usage: kitcrate logout

Sign out of GitHub on this machine. Removes the stored login; it does not
revoke the token on GitHub (do that at https://github.com/settings/applications).

Asks before it removes anything. --yes skips the question; --json only
changes the output, so a run with no terminal and no --yes removes nothing.

Options:
  --yes     Do not ask
  --json    Machine-readable output
  --debug   Include stack traces on errors`;

/** Handle the `kitcrate logout` command. */
export async function logoutCommand(
  _argv: string[],
  options: CommandOptions,
  ask: AskConfirm = askConfirm
): Promise<number> {
  const cwd = process.cwd();
  const authenticated = await isGitHubAuthenticated(cwd);
  const login = authenticated ? await authenticatedLogin(cwd) : null;

  if (!authenticated) {
    if (options.json) console.log(JSON.stringify({ loggedOut: true, login: null }, null, 2));
    else console.log('Not logged in to GitHub.');
    return 0;
  }

  if (!options.yes) {
    if (!isInteractive()) {
      console.error('Pass --yes to log out without a prompt.');
      return 1;
    }
    const answer = await ask(
      login === null ? 'Log out of GitHub?' : `Log out of GitHub as ${login}?`,
      false
    );
    if (isCancel(answer)) {
      console.log('Cancelled.');
      return 130;
    }
    if (answer !== true) {
      console.log('Cancelled.');
      return 0;
    }
  }

  const removed = await logoutFromGh(cwd);
  if (!removed) {
    console.error(
      tokenFromEnvironment()
        ? 'GitHub logout failed: GH_TOKEN or GITHUB_TOKEN is set, and gh reads it instead of a stored login. Unset it.'
        : 'GitHub logout failed. Try `gh auth logout --hostname github.com --user <account>`.'
    );
    return 1;
  }

  if (options.json) {
    console.log(JSON.stringify({ loggedOut: true, login }, null, 2));
  } else {
    console.log(login === null ? 'Logged out of GitHub.' : `Logged out of GitHub as ${login}.`);
  }
  return 0;
}
