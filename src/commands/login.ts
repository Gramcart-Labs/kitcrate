import { spawn } from 'child_process';
import { confirm, isCancel } from '@clack/prompts';
import {
  authenticatedLogin,
  canPrompt,
  isGitHubAuthenticated,
  loginWithDeviceFlow,
  notLoggedInMessage,
  resolveGitHubToken,
} from '../core/github-auth.js';
import type { CommandOptions } from '../core/options.js';

/** Usage text for `kitcrate login`. */
export const LOGIN_USAGE = `Usage: kitcrate login

Sign in to GitHub with its device flow. kitcrate shows a URL and a one-time
code, opens the URL in your browser when it can, then waits for you to approve
it there. The token is stored in your system keychain, or in a private file
when the machine has no keychain.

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
  await resolveGitHubToken();

  if (await isGitHubAuthenticated(cwd)) {
    const login = await authenticatedLogin(cwd);
    if (login !== null) {
      if (options.json) console.log(JSON.stringify({ loggedIn: true, login }, null, 2));
      else console.log(`Already logged in to GitHub as ${login}.`);
      return 0;
    }
    // A token is configured but cannot name its account: it may have expired,
    // or GitHub may be unreachable. Only a new login can fix an expired one.
    if (!canPrompt() || options.yes || options.json) {
      console.error(
        'A GitHub token is configured, but GitHub could not be reached to confirm it.\n' +
          'It may have expired: run `kitcrate login` from a terminal to sign in again.'
      );
      if (options.json) console.log(JSON.stringify({ loggedIn: false, login: null }, null, 2));
      return 1;
    }
  }

  return (await runLogin(options)) ? 0 : 1;
}

/**
 * Run the device flow and report it. Shared by `login` and the gate that
 * offers it to a command which needs GitHub, so the two cannot show a
 * different flow.
 */
export async function runLogin(options: CommandOptions): Promise<boolean> {
  // The flow shows a code and waits for the browser, and --json implies --yes.
  if (options.yes || options.json || !canPrompt()) {
    console.error(
      'GitHub login is interactive: it prints a code and waits for the browser.\n' +
        'Run `kitcrate login` from a terminal without --yes or --json, or set GH_TOKEN ' +
        'to a token you already have.'
    );
    if (options.json) console.log(JSON.stringify({ loggedIn: false, login: null }, null, 2));
    return false;
  }

  const result = await loginWithDeviceFlow({
    onCode: (code) => {
      console.log(`Open ${code.verificationUri} and enter the code: ${code.userCode}`);
      openBrowser(code.verificationUri);
    },
  });

  if (!result.ok) {
    console.error(`GitHub login did not complete: ${result.reason ?? 'unknown reason'}.`);
    return false;
  }

  console.log(
    result.login === null
      ? `Logged in to GitHub (token in ${result.storage ?? 'storage'}).`
      : `Logged in to GitHub as ${result.login} (token in ${result.storage ?? 'storage'}).`
  );
  return true;
}

/** Open a URL in the browser, best effort: a machine with none still gets the URL. */
function openBrowser(url: string): void {
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]];
  const child = spawn(command as string, args as string[], { stdio: 'ignore', detached: true });
  child.on('error', () => {});
  child.unref();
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
  await resolveGitHubToken();
  if (await isGitHubAuthenticated()) return true;

  if (options.yes || options.json || !canPrompt()) {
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
