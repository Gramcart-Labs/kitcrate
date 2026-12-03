import { currentGitHubLogin, gh } from '../git/index.js';

/**
 * The topic every collection repository kitcrate creates carries, so a
 * repository that holds a `collection.json` can be told apart from an ordinary
 * skill repository.
 */
export const COLLECTION_TOPIC = 'kitcrate-collection';

/** A new GitHub repository for a collection. */
export interface NewCollectionRepository {
  /** Directory the repository is created from: the author's tree, or a publish clone. */
  readonly sourceDir: string;
  /** Repository name, which is the collection's name. */
  readonly name: string;
  /**
   * The organization that owns the repository, or null for the authenticated
   * user's own account.
   */
  readonly owner: string | null;
  readonly visibility: 'private' | 'public';
  /** Remote name `gh` adds, already checked against the names in use. */
  readonly remote: string;
}

/** A repository `gh` created, and whether it took the collection topic. */
export type CreatedRepository =
  | {
      readonly ok: true;
      /**
       * The account the repository belongs to: the organization, or the
       * authenticated user. Null when `gh` could not name that account, which
       * costs the topic and leaves `repository` as the name `gh` resolved it
       * under.
       */
      readonly owner: string | null;
      readonly repository: string;
      readonly topic: boolean;
    }
  | { readonly ok: false; readonly reason: string };

/**
 * `owner/name`, or just `name` when the repository belongs to the user's own
 * account. `gh repo create` reads the slash as the owner, so this is the whole
 * of "where the repository goes".
 */
export function repositorySlug(owner: string | null, name: string): string {
  return owner === null ? name : `${owner}/${name}`;
}

/** Create the GitHub repository, push the branch, and tag it as a collection. */
export async function createCollectionRepository(
  request: NewCollectionRepository
): Promise<CreatedRepository> {
  const { sourceDir, name, owner, visibility, remote } = request;
  const slug = repositorySlug(owner, name);
  const visibilityFlag = visibility === 'public' ? '--public' : '--private';

  const created = await gh(
    ['repo', 'create', slug, visibilityFlag, '--source', sourceDir, '--remote', remote, '--push'],
    sourceDir
  );
  if (created.code !== 0) {
    const detail = created.stderr.trim() || created.stdout.trim();
    return { ok: false, reason: `Failed to create GitHub repo: ${detail}` };
  }

  // `gh repo create` reads a bare name as the authenticated user's own account,
  // but `gh repo edit` takes `[HOST/]OWNER/REPO` and nothing else. The
  // repository exists by now, so a login `gh` cannot give us costs the topic
  // and nothing else.
  const account = owner ?? (await currentGitHubLogin(sourceDir));
  const topic =
    account === null ? false : await addCollectionTopic(sourceDir, `${account}/${name}`);

  return {
    ok: true,
    owner: account,
    repository: account === null ? slug : `${account}/${name}`,
    topic,
  };
}

/** Tag the new repository with the collection topic. True when gh accepted it. */
async function addCollectionTopic(sourceDir: string, slug: string): Promise<boolean> {
  const tagged = await gh(['repo', 'edit', slug, '--add-topic', COLLECTION_TOPIC], sourceDir);
  return tagged.code === 0;
}

/**
 * The organizations the authenticated user belongs to, or the reason `gh` could
 * not list them. A user with no organizations is a success with an empty list.
 */
export type Organizations =
  | { readonly ok: true; readonly logins: readonly string[] }
  | { readonly ok: false; readonly reason: string };

/**
 * Ask `gh` which organizations this user belongs to. The answer decides which
 * organizations `create` offers, and a user who passed `--org` never asks, so a
 * failure here only costs the choice.
 */
export async function listUserOrganizations(cwd: string): Promise<Organizations> {
  const result = await gh(['api', 'user/orgs', '--paginate', '--jq', '.[].login'], cwd);
  if (result.code !== 0) {
    const detail = result.stderr.trim() || result.stdout.trim();
    return { ok: false, reason: detail === '' ? 'gh could not list your organizations' : detail };
  }
  return { ok: true, logins: parseOrganizationLogins(result.stdout) };
}

/** One login per line, with the blank lines `gh --jq` leaves dropped. */
export function parseOrganizationLogins(stdout: string): readonly string[] {
  return stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

/** True when this user may push to a GitHub repository. */
export async function canPushTo(repo: string, cwd?: string): Promise<boolean> {
  const result = await gh(['api', `repos/${repo}`, '--jq', '.permissions.push'], cwd);
  if (result.code !== 0) return false;
  return result.stdout.trim() === 'true';
}
