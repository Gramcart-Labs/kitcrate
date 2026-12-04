#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// The command modules are imported where they are run, not here. `skills` alone
// costs ~137 ms to load, and most commands need it; importing every command at
// startup made `kitcrate --help` and the GitHub-only commands pay for it.
import { checkTools, missingToolsMessage } from './core/tools.js';
import type { CommandOptions } from './core/options.js';

type CommandHandler = (argv: string[], opts: CommandOptions) => Promise<number>;

interface CommandEntry {
  readonly description: string;
  /** Load the module that runs the command, and read its usage string. */
  readonly load: () => Promise<CommandModule>;
}

interface CommandModule {
  readonly handler: CommandHandler;
  readonly usage: string;
}

const COMMANDS: Record<string, CommandEntry> = {
  add: {
    description: 'Fetch collection.json, install member skills, write kitcrate-lock.json',
    load: async () => {
      const m = await import('./commands/add.js');
      return { handler: m.addCommand, usage: m.ADD_USAGE };
    },
  },
  install: {
    description: 'Restore all collections from lockfiles; verify manifestHash',
    load: async () => {
      const m = await import('./commands/install.js');
      return { handler: m.installCommand, usage: m.INSTALL_USAGE };
    },
  },
  update: {
    description: 'Re-resolve ref, diff manifests, add/remove/bump skills, rewrite lock',
    load: async () => {
      const m = await import('./commands/update.js');
      return { handler: m.updateCommand, usage: m.UPDATE_USAGE };
    },
  },
  remove: {
    description: 'Remove a collection; delete only skills kitcrate installed itself',
    load: async () => {
      const m = await import('./commands/remove.js');
      return { handler: m.removeCommand, usage: m.REMOVE_USAGE };
    },
  },
  list: {
    description: 'Show installed collections and their skills',
    load: async () => {
      const m = await import('./commands/list.js');
      return { handler: m.listCommand, usage: m.LIST_USAGE };
    },
  },
  validate: {
    description: 'Check collection.json and referenced skills',
    load: async () => {
      const m = await import('./commands/validate.js');
      return { handler: m.validateCommand, usage: m.VALIDATE_USAGE };
    },
  },
  create: {
    description:
      'Publish flow: scan, validate, write collection.json, git init, tag, gh repo create',
    load: async () => {
      const m = await import('./commands/create.js');
      return { handler: m.createCommand, usage: m.CREATE_USAGE };
    },
  },
  publish: {
    description:
      'Publish a change to a collection that already exists: add skills, bump, tag, push',
    load: async () => {
      const m = await import('./commands/publish.js');
      return { handler: m.publishCommand, usage: m.PUBLISH_USAGE };
    },
  },
  login: {
    description: 'Sign in to GitHub through gh’s browser flow',
    load: async () => {
      const m = await import('./commands/login.js');
      return { handler: m.loginCommand, usage: m.LOGIN_USAGE };
    },
  },
  logout: {
    description: 'Sign out of GitHub on this machine',
    load: async () => {
      const m = await import('./commands/logout.js');
      return { handler: m.logoutCommand, usage: m.LOGOUT_USAGE };
    },
  },
  whoami: {
    description: 'Print the GitHub account gh acts as',
    load: async () => {
      const m = await import('./commands/whoami.js');
      return { handler: m.whoamiCommand, usage: m.WHOAMI_USAGE };
    },
  },
};

/** Print usage to stderr. */
function printUsage(): void {
  const names = Object.keys(COMMANDS).sort().join(', ');
  console.error(`Usage: kitcrate <command> [args]

Commands:
  ${names}

Options:
  --yes      Non-interactive use (skip confirmation prompts)
  --json     Machine-readable output
  --global   Install skills into ~/.agents/skills instead of the project (add only)
  --org      Publish the new repository under this GitHub organization (create only)
  --debug    Include stack traces on errors

Run \`kitcrate <command> --help\` for command-specific help.\n\nPrint the version with \`kitcrate --version\`.`);
}

/**
 * The version this build was cut from, read from the package.json beside the
 * bundle (or beside src/ when run through tsx). A CLI gets scripted against, so
 * `--version` has to answer even when nothing else can run.
 */
async function version(): Promise<string> {
  const manifest = new URL('../package.json', import.meta.url);
  const raw = await readFile(fileURLToPath(manifest), 'utf8');
  const parsed = JSON.parse(raw) as { version?: unknown };
  return typeof parsed.version === 'string' ? parsed.version : 'unknown';
}

/** Parse CLI flags from argv. `--org` takes the organization's login as its value. */
function parseFlags(argv: string[]): CommandOptions & {
  args: string[];
  org?: string;
  flagError?: string;
} {
  const args: string[] = [];
  let yes = false;
  let json = false;
  let debug = false;
  let global = false;
  let org: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = argv[i + 1];
    // `--org=acme` is the same flag spelled the long-option way.
    const inlineValue = arg?.startsWith('--org=') ? arg.slice('--org='.length) : undefined;
    if (arg === '--org' || inlineValue !== undefined) {
      const named = inlineValue ?? value;
      if (named === undefined || named === '' || named.startsWith('-')) {
        return {
          yes,
          json,
          debug,
          global,
          args,
          flagError: '--org needs the organization to publish under, as in --org acme.',
        };
      }
      org = named;
      if (inlineValue === undefined) i++;
    } else if (arg === '--yes') yes = true;
    else if (arg === '--json') json = true;
    else if (arg === '--debug') debug = true;
    else if (arg === '--global') global = true;
    // Secret findings never block a publish, so this flag has nothing left to
    // do. It is still accepted so scripts written against the old behaviour
    // keep working.
    else if (arg === '--allow-secrets') continue;
    else args.push(arg);
  }
  return org === undefined
    ? { yes, json, debug, global, args }
    : { yes, json, debug, global, org, args };
}

/** Main entry point. */
export async function main(argv: string[]): Promise<number> {
  const { yes, json, debug, global, args, org, flagError } = parseFlags(argv);

  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    printUsage();
    return args.length === 0 ? 1 : 0;
  }

  if (args[0] === '--version' || args[0] === '-v') {
    console.log(await version());
    return 0;
  }

  const [name, ...commandArgs] = args;
  const command = COMMANDS[name];
  if (!command) {
    console.error(`Unknown command: ${name}`);
    console.error(`Run \`kitcrate --help\` for available commands.`);
    return 1;
  }

  // Every command answers --help the same way, so the flag never reaches a
  // command as an argument it would try to act on.
  if (commandArgs.includes('--help') || commandArgs.includes('-h')) {
    const module = await command.load();
    console.error(module.usage);
    return 0;
  }

  if (flagError !== undefined) {
    console.error(flagError);
    return 1;
  }
  if (org !== undefined && name !== 'create') {
    console.error(
      `--org belongs to \`kitcrate create\`, which publishes a new repository. ` +
        `\`kitcrate ${name}\` does not.`
    );
    return 1;
  }

  // A command that shells out to a missing program would otherwise fail partway
  // through, after committing or after reaching for the network, with whatever
  // the missing program left behind. Ask first, and answer plainly.
  const tools = await checkTools(name);
  const toolMessage = missingToolsMessage(name, tools);
  if (toolMessage !== null) {
    console.error(toolMessage);
    return 1;
  }

  try {
    const module = await command.load();
    return await module.handler(commandArgs, {
      yes,
      json,
      debug,
      global,
      ...(org !== undefined && { org }),
    });
  } catch (error) {
    if (debug) {
      console.error(error);
    } else {
      const message = error instanceof Error ? error.message : String(error);
      console.error(message);
    }
    return 1;
  }
}

/**
 * True when this module is the program the user started, rather than a module
 * an importer loaded.
 *
 * Both sides are resolved through their real path: a package installed from the
 * registry is run through a symlink in `node_modules/.bin`, so `argv[1]` names
 * the symlink while `import.meta.url` names the file behind it. Comparing the
 * two unresolved made the CLI do nothing when it was installed rather than run
 * from a checkout. A path that cannot be resolved is compared as it stands, so
 * this never throws.
 */
function isEntryPoint(argv1: string | undefined): boolean {
  if (argv1 === undefined) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(argv1);
  } catch {
    return fileURLToPath(import.meta.url) === argv1;
  }
}

if (isEntryPoint(process.argv[1])) {
  process.exitCode = await main(process.argv.slice(2));
}
