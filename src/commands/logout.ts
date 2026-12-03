import { isCancel } from '@clack/prompts';
import { createTokenStore } from '../core/token-store.js';
import {
  authenticatedLogin,
  logoutStoredLogin,
  resolveGitHubToken,
  tokenFromEnvironment,
} from '../core/github-auth.js';
import { isInteractive } from '../core/terminal.js';
import { askConfirm, type AskConfirm } from './login.js';
import type { CommandOptions } from '../core/options.js';

/** Usage text for `kitcrate logout`. */
export const LOGOUT_USAGE = `Usage: kitcrate logout

Sign out of GitHub on this machine: remove the token kitcrate stored. It does
not revoke the token on GitHub (do that at https://github.com/settings/applications),
and it does not touch a login gh keeps for itself.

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
  const store = await createTokenStore();
  const token = await store.read();
  await resolveGitHubToken(store);

  if (token === null) {
    // Nothing of kitcrate's to remove. Say so, and say what gh still has.
    const ghLogin = await authenticatedLogin();
    const detail =
      ghLogin === null
        ? ''
        : ` gh has its own login (${ghLogin}); remove it with \`gh auth logout\`.`;
    if (options.json) console.log(JSON.stringify({ loggedOut: true, login: null }, null, 2));
    else console.log(`No stored login to remove.${detail}`);
    return 0;
  }

  if (!options.yes) {
    if (!isInteractive()) {
      console.error('Pass --yes to log out without a prompt.');
      return 1;
    }
    const answer = await ask('Log out of GitHub?', false);
    if (isCancel(answer)) {
      console.log('Cancelled.');
      return 130;
    }
    if (answer !== true) {
      console.log('Cancelled.');
      return 0;
    }
  }

  const removed = await logoutStoredLogin(store);
  if (!removed) {
    console.error(`No token was found in ${store.location}.`);
    return 1;
  }

  if (options.json) {
    console.log(JSON.stringify({ loggedOut: true }, null, 2));
  } else {
    console.log(`Logged out of GitHub (removed the token from ${store.location}).`);
    if (tokenFromEnvironment() !== undefined) {
      console.log('GH_TOKEN or GITHUB_TOKEN is still set, and gh keeps using it.');
    }
  }
  return 0;
}
