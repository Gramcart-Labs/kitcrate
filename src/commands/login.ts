import { spawn } from 'child_process';
import { createInterface } from 'readline';
import { confirm, isCancel } from '@clack/prompts';
import {
  canPrompt,
  loginWithDeviceFlow,
  notLoggedInMessage,
  readAccount,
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
  const account = await readAccount(cwd);

  if (account.authenticated) {
    const login = account.login;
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
    onCode: async (code) => {
      console.log('');
      console.log('Open this page in your browser:');
      console.log('');
      console.log(`  ${code.verificationUri}`);
      console.log('');
      console.log('and enter this code:');
      console.log('');
      console.log(`  ${code.userCode}`);
      console.log('');
      console.log(
        (await copyToClipboard(code.userCode))
          ? 'The code is on your clipboard.'
          : 'The code could not be copied to your clipboard, so copy it from above.'
      );
      console.log(`Press Enter to open ${code.verificationUri} in your browser.`);
      await waitForEnter();
      openBrowser(code.verificationUri);
    },
  });

  if (!result.ok) {
    console.error(`GitHub login did not complete: ${result.reason ?? 'unknown reason'}.`);
    return false;
  }

  if (result.storage === 'file') {
    console.log(
      'The keychain was not usable, so the token is in kitcrate’s private config file, ' +
        'which only you can read.'
    );
  }
  console.log(
    result.login === null ? 'Logged in to GitHub.' : `Logged in to GitHub as ${result.login}.`
  );
  return true;
}

/** Wait for the Enter key, so the page opens only when the user is ready for it. */
async function waitForEnter(): Promise<void> {
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  await new Promise<void>((resolve) => lines.once('line', () => resolve()));
  lines.close();
}

/**
 * Put the code on the clipboard, best effort: whichever clipboard program the
 * platform has, or none. A machine without one gets the code on screen only.
 */
async function copyToClipboard(text: string): Promise<boolean> {
  const candidates: ReadonlyArray<readonly [string, readonly string[]]> =
    process.platform === 'darwin'
      ? [['pbcopy', []]]
      : process.platform === 'win32'
        ? [['clip', []]]
        : [
            ['wl-copy', []],
            ['xclip', ['-selection', 'clipboard']],
            ['xsel', ['--clipboard', '--input']],
          ];

  for (const [command, args] of candidates) {
    if (await writeToProgram(command, args, text)) return true;
  }
  return false;
}

/** Feed text to a program's stdin. False when it cannot start or exits nonzero. */
function writeToProgram(command: string, args: readonly string[], text: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(command, args as string[], { stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
    child.stdin.end(text);
  });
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
  // The gate runs on every create and publish, so it asks once: a named
  // account proves both that GitHub is usable and who we are.
  const account = await readAccount();
  if (account.authenticated) return true;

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
