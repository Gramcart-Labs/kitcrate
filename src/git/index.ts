import { execFile, spawn } from 'child_process';

/** Result of a git command. */
export interface GitResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number;
}

/** Extra environment for one command, on top of this process's. */
type ExtraEnv = Readonly<Record<string, string>> | undefined;

/** Run a command and return its result instead of throwing on failure. */
function run(
  command: string,
  args: readonly string[],
  cwd?: string,
  extraEnv?: ExtraEnv
): Promise<GitResult> {
  const env = extraEnv === undefined ? process.env : { ...process.env, ...extraEnv };
  return new Promise((resolve) => {
    execFile(
      command,
      args as string[],
      { cwd, env, encoding: 'utf8', maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
        resolve({ stdout: stdout ?? '', stderr: stderr ?? '', code });
      }
    );
  });
}

/**
 * The GitHub token kitcrate's own commands run with, set once per process by
 * `configureGitHubAuth`. It is either the environment's or the stored login.
 */
let githubToken: string | undefined;

/** Give every gh and git call this process makes the same GitHub token. */
export function configureGitHubAuth(token: string | undefined): void {
  githubToken = token;
}

/** The token the commands run with, for the code that reports it. */
export function githubAuthToken(): string | undefined {
  return githubToken;
}

/**
 * The git credential helper, used only while kitcrate holds a token: an https
 * push then has a credential without writing one into git's config. The token
 * travels in the environment, never on the command line, so it cannot show up
 * in a process listing.
 */
const CREDENTIAL_HELPER =
  '!f() { test "$1" = get && printf "username=x-access-token\\npassword=%s\\n" "$KITCRATE_GITHUB_TOKEN"; }; f';

/** The `-c` arguments that add the credential helper, before the subcommand. */
function authArgs(): string[] {
  return githubToken === undefined
    ? []
    : ['-c', `credential.https://github.com.helper=${CREDENTIAL_HELPER}`];
}

/** Run a git command and return its result. */
export function git(args: readonly string[], cwd?: string): Promise<GitResult> {
  return run(
    'git',
    [...authArgs(), ...args],
    cwd,
    githubToken === undefined ? undefined : { KITCRATE_GITHUB_TOKEN: githubToken }
  );
}

/**
 * Whether gh has a token for a host: from its stored login, a credential
 * store, or GH_TOKEN.
 *
 * Only the exit code is read. `gh auth token` prints the token itself, so its
 * output is sent to /dev/null rather than captured: nothing here can put a
 * token in a log, an error message, or a variable. `gh auth status` is not used
 * for this, because it validates the token over the network and reports an
 * unreachable GitHub as an invalid login.
 */
export function hasGitHubToken(host: string, cwd?: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn('gh', ['auth', 'token', '--hostname', host], {
      cwd,
      env: githubToken === undefined ? process.env : { ...process.env, GH_TOKEN: githubToken },
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
  });
}

/**
 * Run a GitHub CLI command and return its result. When kitcrate holds a GitHub
 * token, gh sees it as GH_TOKEN, so the command acts as that account.
 */
export function gh(args: readonly string[], cwd?: string): Promise<GitResult> {
  return run('gh', args, cwd, githubToken === undefined ? undefined : { GH_TOKEN: githubToken });
}

/** The login of the GitHub account `gh` is authenticated as, or null when it cannot be read. */
export async function currentGitHubLogin(cwd?: string): Promise<string | null> {
  const result = await gh(['api', 'user', '--jq', '.login'], cwd);
  const login = result.stdout.trim();
  return result.code === 0 && login !== '' ? login : null;
}

/** Resolve a ref (branch/tag/commit) to a full commit SHA in a remote repo. */
export async function resolveRef(url: string, ref: string): Promise<string> {
  const result = await git(['ls-remote', url, ref]);
  if (result.code !== 0 || !result.stdout.trim()) {
    throw new Error(
      `Failed to resolve ref "${ref}" from ${url}: ${result.stderr.trim() || result.stdout.trim()}`
    );
  }
  // ls-remote output: "<commit>\t"
  const line = result.stdout.trim().split('\n')[0];
  const commit = line.split('\t')[0];
  if (!commit || commit.length < 6) {
    throw new Error(`Could not parse commit SHA from ls-remote output for ${ref} in ${url}`);
  }
  return commit;
}

/** Read a file's contents at a specific commit from a local git repo. */
export async function showFileAtCommit(
  cwd: string,
  commit: string,
  filePath: string
): Promise<string> {
  const result = await git(['show', `${commit}:${filePath}`], cwd);
  if (result.code !== 0) {
    throw new Error(`Failed to read ${filePath} at ${commit}: ${result.stderr.trim()}`);
  }
  return result.stdout;
}

/** Clone a repo (shallow at a ref if provided) into a directory. */
export async function cloneRepo(url: string, dir: string, ref?: string): Promise<void> {
  const args: string[] = ['clone'];
  if (ref) {
    args.push('--branch', ref, '--depth', '1');
  }
  args.push(url, dir);
  const result = await git(args);
  if (result.code !== 0) {
    throw new Error(`Failed to clone ${url} into ${dir}: ${result.stderr.trim()}`);
  }
}

/** Names of the configured remotes. Empty when there is no repository or no remote. */
export async function listRemotes(cwd: string): Promise<string[]> {
  const result = await git(['remote'], cwd);
  if (result.code !== 0) return [];
  return result.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/** The commit a tag points at, or null when the tag does not exist. */
export async function resolveTagCommit(cwd: string, tag: string): Promise<string | null> {
  const result = await git(['rev-parse', '-q', '--verify', `refs/tags/${tag}^{commit}`], cwd);
  const commit = result.stdout.trim();
  return result.code === 0 && commit ? commit : null;
}

/** True when the directory is inside a git repository. */
export async function isGitRepo(cwd: string): Promise<boolean> {
  const result = await git(['rev-parse', '--git-dir'], cwd);
  return result.code === 0;
}

/** True when the repository has at least one commit. */
export async function hasCommits(cwd: string): Promise<boolean> {
  const result = await git(['rev-parse', '--verify', 'HEAD'], cwd);
  return result.code === 0;
}

/** Files tracked in the git index: what the next commit would contain. */
export async function listTrackedFiles(cwd: string): Promise<string[]> {
  const result = await git(['ls-files', '-z'], cwd);
  if (result.code !== 0) return [];
  return result.stdout.split('\0').filter(Boolean);
}

/** Files committed in HEAD. Used to catch credentials hiding in history. */
export async function listCommittedFiles(cwd: string): Promise<string[]> {
  const result = await git(['ls-tree', '-r', '--name-only', '-z', 'HEAD'], cwd);
  if (result.code !== 0) return [];
  return result.stdout.split('\0').filter(Boolean);
}

/** Stage specific paths. Never use `git add .` here. */
export async function stagePaths(cwd: string, paths: readonly string[]): Promise<void> {
  if (paths.length === 0) return;
  const result = await git(['add', '--', ...paths], cwd);
  if (result.code !== 0) {
    throw new Error(`Failed to stage files: ${result.stderr.trim()}`);
  }
}

/**
 * Files that are staged but not yet committed: the content the next commit
 * would sweep in. In a repository with no commits this is every tracked file.
 */
export async function listStagedChanges(cwd: string): Promise<string[]> {
  const result = await git(['diff', '--cached', '--name-only', '-z'], cwd);
  if (result.code !== 0) return [];
  return result.stdout.split('\0').filter(Boolean);
}

/** Remove a path from the index, keeping the file in the working tree. */
export async function unstagePath(cwd: string, path: string): Promise<void> {
  const result = await git(['rm', '--cached', '--quiet', '--', path], cwd);
  if (result.code !== 0) {
    throw new Error(`Failed to unstage ${path}: ${result.stderr.trim()}`);
  }
}
