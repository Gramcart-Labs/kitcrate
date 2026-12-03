import { readFile, writeFile } from 'fs/promises';
import { existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'path';
import { confirm, isCancel, log, select, text } from '@clack/prompts';
import {
  excludeCredentialFiles,
  isCredentialFileName,
  scanFilesForSecrets,
} from '../core/secrets.js';
import { ensureEnvIgnoreRules, type GitignoreStatus } from '../core/gitignore.js';
import { safeParseCollectionManifest, type CollectionManifest } from '../core/manifest.js';
import { computeManifestHash } from '../core/hash.js';
import { normalizeCollectionName } from '../core/name.js';
import { collectionInstallCommand, renderCollectionReadme } from '../core/collection-readme.js';
import { isInteractive } from '../core/terminal.js';
import { withProgress } from './progress.js';
import { chooseRemoteName } from '../core/remote.js';
import { ensureReleaseTag } from '../core/release.js';
import {
  COLLECTION_TOPIC,
  createCollectionRepository,
  listUserOrganizations,
} from '../core/repositories.js';
import { resolveMemberSources } from '../core/member-sources.js';
import { githubOwnerRepo } from '../core/source.js';
import { discoverSkillsInDirectory, type DiscoveredSkill } from '../skills/index.js';
import { pickSkills } from './pick-skills.js';
import { ensureGitHubLogin } from './login.js';
import {
  currentGitHubLogin,
  git,
  hasCommits,
  listCommittedFiles,
  listRemotes,
  listStagedChanges,
  listTrackedFiles,
  stagePaths,
} from '../git/index.js';
import type { CommandOptions } from '../core/options.js';

/** Human-readable output, suppressed when the caller asked for JSON. */
function say(json: boolean, message: string): void {
  if (!json) console.log(message);
}

/** Usage text for `kitcrate create`. */
export const CREATE_USAGE = `Usage: kitcrate create [path]

Publish a collection. Point it at a directory and it discovers the skills
inside, prompts for the collection's details, and lets you choose which
skills to include. Point it at an existing collection.json (or a directory
that holds one) and it publishes that collection as written: the manifest
already chose the members, so there is nothing to pick.

Arguments:
  [path]   Directory to publish, or the collection.json to publish from.
           Defaults to the current directory.

Options:
  --yes     Non-interactive use: take every discovered skill, publish private
  --json    Machine-readable output
  --org <org-name> Publish the repository under this GitHub organization instead of
            your own account. Takes precedence over --yes and --json.
  --debug   Include stack traces on errors`;

/** Handle the `kitcrate create` command. */
export async function createCommand(argv: string[], options: CommandOptions): Promise<number> {
  const target = argv[0] ?? process.cwd();

  try {
    // A path that names nothing fails before any question is asked.
    if (!existsSync(resolve(target))) {
      console.error(`Could not find ${target}.`);
      return 1;
    }

    // Everything below reaches GitHub, so a missing login is offered here
    // rather than failing inside gh later.
    if (!(await ensureGitHubLogin('create', options))) return 1;

    // Step 0. Which GitHub account owns the repository: everything after it
    // publishes there.
    const owner = await chooseRepositoryOwner(options);
    if (!owner.ok) return owner.exitCode;

    // A manifest the author already wrote publishes from that manifest: no
    // discovery and no picker, because the manifest already named the members.
    // Anything else is the discovery flow.
    const manifestPath = manifestTargetFor(target);
    if (manifestPath !== null) {
      return await publishFromManifest(manifestPath, options, owner.owner);
    }

    return await publishFromDiscovery(target, options, owner.owner);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Failed to create collection: ${message}`);
    return 1;
  }
}

/**
 * The `collection.json` this run publishes from, or null when the target names
 * none and the run is a discovery instead.
 *
 * A `*.json` path is a manifest wherever it sits; otherwise a directory is a
 * manifest only when it holds one at its root. Neither case is inferred from
 * the file's content, so a directory of skills with a `collection.json` the
 * author meant to edit by hand publishes that manifest unchanged.
 */
function manifestTargetFor(target: string): string | null {
  if (target.endsWith('.json')) return target;
  const atRoot = join(target, 'collection.json');
  return existsSync(atRoot) ? atRoot : null;
}

/**
 * Publish a collection from a manifest the author already wrote.
 *
 * The manifest names every member, so there is nothing to discover and nothing
 * to choose: a member whose source is a GitHub `owner/repo` is installed by
 * consumers from that repository and has no folder here, and only a local
 * member (`.` or a path beside the manifest) has one to stage.
 */
async function publishFromManifest(
  manifestPath: string,
  options: CommandOptions,
  owner: string | null
): Promise<number> {
  const { yes, json } = options;
  const sourceDir = dirname(resolve(manifestPath));

  // 1. Read the manifest. A manifest kitcrate cannot use is a hard stop: it is
  // never quietly reinterpreted as a directory of skills to discover.
  let raw: string;
  try {
    raw = await readFile(manifestPath, 'utf8');
  } catch (error) {
    const detail =
      (error as NodeJS.ErrnoException).code === 'ENOENT'
        ? 'no such file'
        : error instanceof Error
          ? error.message
          : String(error);
    console.error(`Could not read collection.json at ${manifestPath}: ${detail}`);
    return 1;
  }

  let document: unknown;
  try {
    document = JSON.parse(raw);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`Invalid collection.json at ${manifestPath}:`);
    console.error(`  ${detail}`);
    return 1;
  }

  const parsed = safeParseCollectionManifest(document);
  if (!parsed.success) {
    console.error(`Invalid collection.json at ${manifestPath}:`);
    for (const issue of parsed.error.issues) {
      const at = issue.path.join('.');
      console.error(`  ${at === '' ? 'collection.json' : at}: ${issue.message}`);
    }
    return 1;
  }
  const manifest = parsed.data;

  // 2. Split the members. A reference is installed by consumers from its own
  // repository, so nothing is staged for it and no folder of that name has to
  // exist here. A local member has to have its folder beside the manifest.
  const localMembers = manifest.skills.filter((member) => githubOwnerRepo(member.source) === null);
  const skillFolders: string[] = [];
  if (localMembers.length > 0) {
    const discovered = await discoverSkillsInDirectory(sourceDir);
    for (const member of localMembers) {
      const found = discovered.find((skill) => skill.name === member.skill);
      if (found === undefined) {
        console.error(
          `The collection lists "${member.skill}" from "${member.source}", but no skill by that name was found in ${sourceDir}.`
        );
        console.error(
          'A member whose source is not owner/repo must be a directory with a SKILL.md beside collection.json.'
        );
        return 1;
      }
      if (!skillFolders.includes(found.path)) skillFolders.push(found.path);
    }
  }

  // 3. Visibility is the only thing the manifest does not decide. The picker is
  // skipped: the manifest already chose the members.
  const visibility = await collectVisibility(manifest.name, yes || json || !isInteractive());
  if (!visibility.ok) return visibility.exitCode;

  const gitignoreStatus = await ensureEnvIgnoreRules(sourceDir);

  return await publishCollection({
    sourceDir,
    manifest,
    visibility: visibility.visibility,
    owner,
    skillFolders,
    gitignoreStatus,
    json,
  });
}

/**
 * Publish a collection by discovering the skills in a directory.
 *
 * The author is prompted for the collection's name, description, and
 * visibility, then chooses which skills go in. Everything after that is the
 * same publish gate the manifest mode runs.
 */
async function publishFromDiscovery(
  sourceDir: string,
  options: CommandOptions,
  owner: string | null
): Promise<number> {
  const { yes, json } = options;

  // 1. Discover skills with the `skills` CLI's own discovery.
  const skipped: string[] = [];
  const discovered = await discoverSkillsInDirectory(sourceDir, {
    onWarning: (warning) => skipped.push(warning.message),
  });
  if (skipped.length > 0) {
    console.error(`Skipped ${skipped.length} invalid skill(s):`);
    for (const warning of skipped) {
      console.error(`  ${warning}`);
    }
  }
  if (discovered.length === 0) {
    console.error(
      `No skills found in ${sourceDir}. Each skill must be in a directory with SKILL.md.`
    );
    return 1;
  }

  const defaultName = deriveDefaultName(sourceDir);
  const defaultDescription = `Collection of ${discovered.length} skill(s)`;

  // Steps 2 to 4: validate each skill, prompt for the collection's details,
  // and choose which skills to include.
  const inputs = await collectInputs({
    discovered,
    nonInteractive: yes || json || !isInteractive(),
    json,
    defaultName,
    defaultDescription,
  });
  if (!inputs.ok) return inputs.exitCode;

  const { name, description, visibility, selectedSkills } = inputs;

  // A skill at the source root is the whole directory, so everything in it
  // is published. Say so rather than let the author discover it later.
  const rootSkills = selectedSkills.filter((skill) => isRootPath(skill.path));
  if (rootSkills.length > 0) {
    say(
      json,
      `Note: ${rootSkills.map((skill) => skill.name).join(', ')} lives at the source root, so every file in that directory is published.`
    );
  }

  // Step 5: write the .gitignore.
  const gitignoreStatus = await ensureEnvIgnoreRules(sourceDir);

  // Step 6. Write collection.json. Each member records where the skill itself
  // came from, so the installers fetch it from its own repository instead of
  // this one.
  const sources = await withProgress(json, 'Reading where these skills came from', () =>
    resolveMemberSources(selectedSkills)
  );
  if (sources.unattributed.length > 0) {
    say(
      json,
      `Recording source "." for ${sources.unattributed.length} skill(s), which installs them from this collection:`
    );
    for (const { skill, reason } of sources.unattributed) {
      say(json, `  - ${skill}: ${reason}`);
    }
  }

  const manifest: CollectionManifest = {
    name,
    version: '0.1.0',
    description,
    skills: selectedSkills.map((s) => ({
      source: sources.byName.get(s.name) ?? '.',
      skill: s.name,
    })),
  };

  // Steps 7 to 11: commit exactly the collection's files, tag the release, and
  // create the GitHub repository.
  return await publishCollection({
    sourceDir,
    manifest,
    visibility,
    owner,
    skillFolders: selectedSkills.map((skill) => skill.path),
    gitignoreStatus,
    json,
  });
}

/** The README a collection repository opens on. Written once, beside the manifest. */
const README_FILE = 'README.md';

/** The members as the README lists them: the skill, and where it comes from. */
function readmeMembers(manifest: CollectionManifest): readonly {
  readonly skill: string;
  readonly source: string;
}[] {
  return manifest.skills.map((member) => ({ skill: member.skill, source: member.source }));
}

/**
 * Write the README the collection is published with.
 *
 * A README the author already wrote is theirs: it is still staged, so it ships
 * with the collection, and kitcrate says so rather than silently replacing it.
 */
async function writeCollectionReadme(
  sourceDir: string,
  readme: string,
  json: boolean
): Promise<void> {
  const path = join(sourceDir, README_FILE);

  try {
    await readFile(path, 'utf8');
    say(json, `Keeping the README already written at ${path}.`);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  await writeFile(path, readme, 'utf8');
}

/** The collection being published, and everything the caller already decided. */
interface PublishRequest {
  /** Directory holding the collection: where the files are and the commits happen. */
  readonly sourceDir: string;
  /** The manifest to publish, written to `sourceDir/collection.json` as it stands. */
  readonly manifest: CollectionManifest;
  readonly visibility: 'private' | 'public';
  /** The organization that owns the new repository, or null for the user's account. */
  readonly owner: string | null;
  /** Member folders to stage, relative to `sourceDir`. Nothing else is staged. */
  readonly skillFolders: readonly string[];
  readonly gitignoreStatus: GitignoreStatus;
  readonly json: boolean;
}

/**
 * The publish tail both `create` modes run: write `collection.json` and the
 * README, commit exactly the collection's files, tag the release, create the
 * GitHub repository, and report where to install the collection from.
 *
 * Both modes arrive here having chosen the members, so nothing downstream of it
 * can tell a manifest-driven publish from a discovered one — which is what
 * keeps the gate (never `git add .`, no credential file, secret findings that
 * do not block) the same for both.
 */
async function publishCollection(request: PublishRequest): Promise<number> {
  const { sourceDir, manifest, visibility, owner, skillFolders, gitignoreStatus, json } = request;
  const { name, version } = manifest;
  const tag = `v${version}`;

  const collectionJson = serializeManifest(manifest);
  const manifestHash = computeManifestHash(collectionJson);

  await writeFile(join(sourceDir, 'collection.json'), collectionJson, 'utf8');

  // The README the published repository opens on. Its install command names the
  // account that owns the repository, so it is the organization when one was
  // chosen and the authenticated user otherwise; `gh` reads a bare name as that
  // same account, which is all that is left when it cannot be read.
  const installTarget = {
    name,
    version,
    owner: owner ?? (await currentGitHubLogin(sourceDir)),
  };
  const readme = renderCollectionReadme({
    ...installTarget,
    description: manifest.description,
    skills: readmeMembers(manifest),
  });
  await writeCollectionReadme(sourceDir, readme, json);

  // Step 7. git init, then stage only what belongs in the collection.
  const initResult = await git(['init'], sourceDir);
  if (initResult.code !== 0) {
    const detail = initResult.stderr.trim() || initResult.stdout.trim();
    console.error(`Failed to initialize a git repository in ${sourceDir}: ${detail}`);
    return 1;
  }

  // The new repository's remote has to be a name `gh` can add. A free preferred
  // name wins; otherwise a generated one, so a repository that already has
  // `origin` and `github` still publishes (its own remotes are never touched).
  const remote = chooseRemoteName(await listRemotes(sourceDir));

  // The commit takes the whole index, so anything the author had already
  // staged would be published too. Refuse rather than publish their files.
  const preStaged = await listStagedChanges(sourceDir);
  if (preStaged.length > 0) {
    console.error(
      'This repository already has staged changes. kitcrate create publishes only the collection files:'
    );
    for (const path of preStaged) {
      console.error(`  - ${path}`);
    }
    console.error('Unstage them with `git reset`, then run kitcrate create again.');
    return 1;
  }

  await stagePaths(sourceDir, ['collection.json', '.gitignore', README_FILE, ...skillFolders]);

  // Step 8. Publish gate: nothing credential-shaped may reach the remote.
  const excluded = await excludeCredentialFiles(sourceDir);
  if (excluded.length > 0) {
    say(json, `Excluded ${excluded.length} credential file(s) from the publish:`);
    for (const path of excluded) {
      say(json, `  - ${path}`);
    }
  }

  const tracked = await listTrackedFiles(sourceDir);
  const contentFindings = await scanFilesForSecrets(sourceDir, tracked);
  if (!contentFindings.clean) {
    console.error(
      `Secret scan found ${contentFindings.findings.length} potential secret(s) in files that would be pushed:`
    );
    for (const f of contentFindings.findings) {
      console.error(`  ! ${f.path}: ${f.message}`);
    }
  }

  // Step 8, continued. Warn when the history already holds credentials.
  // Publishing is not blocked, but the author should know those commits go to
  // the remote too.
  if (await hasCommits(sourceDir)) {
    const committed = await listCommittedFiles(sourceDir);
    const leaked = committed.filter((p) => isCredentialFileName(basename(p)));
    if (leaked.length > 0) {
      console.error(
        `Warning: this repository's history already contains ${leaked.length} credential file(s):`
      );
      for (const p of leaked) {
        console.error(`  ! ${p}`);
      }
      console.error('Publishing will push them along with the new commit.');
    }
  }

  // Step 9. Commit and tag the release.
  // A retry after a failed publish finds the collection already committed.
  // Compare the index against HEAD instead of reading git's refusal, which
  // comes out in the user's language and in more than one wording.
  const alreadyCommitted =
    (await git(['diff', '--cached', '--quiet', 'HEAD'], sourceDir)).code === 0;
  if (!alreadyCommitted) {
    const commitResult = await git(
      ['commit', '-m', `chore: initial collection ${name} ${tag}`],
      sourceDir
    );
    if (commitResult.code !== 0) {
      console.error(
        `Failed to commit: ${commitResult.stderr.trim() || commitResult.stdout.trim()}`
      );
      return 1;
    }
  }

  const tagResult = await ensureReleaseTag(sourceDir, tag);
  if (!tagResult.ok) {
    console.error(tagResult.reason);
    return 1;
  }
  if (tagResult.moved) {
    say(
      json,
      `Moved the ${tag} tag to this commit; an earlier kitcrate create run left it on an older one.`
    );
  }

  // Step 10. Create the GitHub repository and push.
  const created = await createCollectionRepository({
    sourceDir,
    name,
    owner,
    visibility,
    remote,
    // The repository's About is the collection's description, the way the
    // issue asked for it: the one sentence a reader sees before the README.
    description: manifest.description,
  });
  if (!created.ok) {
    console.error(created.reason);
    return 1;
  }
  if (!created.topic) {
    say(json, `Note: gh did not add the ${COLLECTION_TOPIC} topic to ${created.repository}.`);
  }

  // Step 11. Report the result.
  const result = {
    name,
    version,
    description: manifest.description,
    visibility,
    owner: created.owner,
    organization: owner,
    repository: created.repository,
    topic: created.topic ? COLLECTION_TOPIC : null,
    remote,
    skills: manifest.skills.map((member) => ({ name: member.skill, source: member.source })),
    manifestHash,
    gitignore: gitignoreStatus,
    excluded,
    published: true,
  };
  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }

  console.log(`\nCollection "${name}" published (${tag}).`);
  if (owner !== null) {
    console.log(`  published under the "${owner}" organization.`);
  }
  if (remote !== 'origin') {
    console.log(`  published to the "${remote}" remote, because "origin" was already taken.`);
  }
  for (const member of manifest.skills) {
    console.log(
      `  ${member.skill}: from ${member.source === '.' ? 'this collection' : member.source}`
    );
  }
  console.log(`  manifestHash: ${manifestHash}`);
  console.log(`  .gitignore: ${gitignoreStatus}`);
  if (excluded.length > 0) {
    console.log(`  excluded from publish: ${excluded.join(', ')}`);
  }
  console.log(`\nInstall with:`);
  // The same command the README holds, so a paste from either place installs
  // this release.
  console.log(`  ${collectionInstallCommand(installTarget)}`);

  return 0;
}

/** What the user chose for the collection being created. */
interface CollectionInputs {
  readonly name: string;
  readonly description: string;
  readonly visibility: 'private' | 'public';
  readonly selectedSkills: readonly DiscoveredSkill[];
}

/** A prompt that ended without an answer, and the code to exit with. */
type Cancelled = { readonly ok: false; readonly exitCode: number };

/** Either the collected inputs or an exit code, so a cancel or refusal cannot be mistaken for success. */
type CollectedInputs =
  ({ readonly ok: true } & CollectionInputs) | { readonly ok: false; readonly exitCode: number };

/** Either a visibility or an exit code. */
type VisibilityChoice =
  { readonly ok: true; readonly visibility: 'private' | 'public' } | Cancelled;

/** Either the owner of the new repository or an exit code. */
type OwnerChoice = { readonly ok: true; readonly owner: string | null } | Cancelled;

/** A prompt was cancelled: clack reports it with a distinct symbol rather than by throwing. */
const MODE_EXIT_CANCELLED = 130;

/** Whether a discovered skill sits at the root of the scanned directory. */
function isRootPath(path: string): boolean {
  return path === '' || path === '.' || path === './';
}

/**
 * collection.json as kitcrate writes it: two-space indent, keys in sorted
 * order, one trailing newline. A manifest that was already written comes back
 * the same shape, so rewriting it never shows up as a diff of key order.
 */
function serializeManifest(manifest: CollectionManifest): string {
  const sorted = (_key: string, value: unknown): unknown =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? sortedKeys(value)
      : value;
  return `${JSON.stringify(manifest, sorted, 2)}\n`;
}

/** The same object with its keys in sorted order. */
function sortedKeys(value: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * Best guess at the collection name from the source directory's own name,
 * already in the convention. Falls back to `collection` when the folder name
 * yields nothing usable (`.` or `/`, say, or a path whose last segment an
 * interactive shell cannot see).
 */
function deriveDefaultName(sourceDir: string): string {
  const resolved = resolve(sourceDir);
  const candidate = normalizeCollectionName(basename(resolved));
  return candidate.ok ? candidate.name : 'collection';
}

/**
 * Gather the name, description, visibility, and skill selection.
 * `--yes`, `--json`, and non-TTY runs take the defaults and every skill.
 */
async function collectInputs(context: {
  readonly discovered: readonly DiscoveredSkill[];
  readonly nonInteractive: boolean;
  readonly json: boolean;
  readonly defaultName: string;
  readonly defaultDescription: string;
}): Promise<CollectedInputs> {
  const { discovered, nonInteractive, json, defaultName, defaultDescription } = context;

  if (nonInteractive) {
    say(json, 'Non-interactive: no prompts, every discovered skill was selected.');
    const normalized = normalizeCollectionName(defaultName);
    if (!normalized.ok) {
      console.error(
        `${normalized.reason} Rename the directory or pass an explicit collection name.`
      );
      return { ok: false, exitCode: 1 };
    }
    return {
      ok: true,
      name: normalized.name,
      description: defaultDescription,
      visibility: 'private',
      selectedSkills: discovered,
    };
  }

  const nameAnswer = await text({
    message: 'Collection name',
    placeholder: defaultName,
    validate: (value) => {
      const candidate = value === undefined || value.trim() === '' ? defaultName : value;
      const result = normalizeCollectionName(candidate);
      return result.ok ? undefined : result.reason;
    },
  });
  if (isCancel(nameAnswer)) return cancelled();

  const typedName = nameAnswer.trim() === '' ? defaultName : nameAnswer;
  const normalizedName = normalizeCollectionName(typedName);
  if (!normalizedName.ok) {
    console.error(normalizedName.reason);
    return { ok: false, exitCode: 1 };
  }
  if (normalizedName.changed) {
    log.info(`Collection name normalized to "${normalizedName.name}".`);
  }

  const descriptionAnswer = await text({
    message: 'Description',
    placeholder: defaultDescription,
  });
  if (isCancel(descriptionAnswer)) return cancelled();
  const description = descriptionAnswer.trim() === '' ? defaultDescription : descriptionAnswer;

  const visibilityAnswer = await collectVisibility(normalizedName.name, nonInteractive);
  if (!visibilityAnswer.ok) return { ok: false, exitCode: visibilityAnswer.exitCode };

  const selection = await pickSkills(
    'Select skills to include',
    discovered.map((skill) => ({ value: skill.name, label: skill.name }))
  );
  if (selection === null) return cancelled();

  const chosen = new Set(selection);
  const selectedSkills = discovered.filter((skill) => chosen.has(skill.name));
  if (selectedSkills.length === 0) {
    console.error('At least one skill must be selected: a collection cannot be empty.');
    return { ok: false, exitCode: 1 };
  }

  return {
    ok: true,
    name: normalizedName.name,
    description,
    visibility: visibilityAnswer.visibility,
    selectedSkills,
  };
}

/**
 * The prompt answer that selects the user's own account rather than an
 * organization, and therefore names no owner.
 */
export const OWN_ACCOUNT = '';

/** The choices the publish-under prompt offers: the user's own account, then each organization. */
export function repositoryOwnerOptions(
  logins: readonly string[]
): readonly { readonly value: string; readonly label: string; readonly hint: string }[] {
  return [
    { value: OWN_ACCOUNT, label: 'your own account', hint: 'a repository under your GitHub user' },
    ...logins.map((login) => ({
      value: login,
      label: login,
      hint: 'an organization you belong to',
    })),
  ];
}

/** The owner a prompt answer names, or null for the user's own account. */
export function ownerFromAnswer(answer: string): string | null {
  return answer === OWN_ACCOUNT ? null : answer;
}

/** Ask which GitHub account owns the repository this publish creates. */
async function chooseRepositoryOwner(options: CommandOptions): Promise<OwnerChoice> {
  const { org, yes, json } = options;
  if (org !== undefined) return { ok: true, owner: org };
  if (yes || json || !isInteractive()) return { ok: true, owner: null };

  const organizations = await listUserOrganizations(process.cwd());
  if (!organizations.ok) {
    log.warn(`Could not list your GitHub organizations: ${organizations.reason}`);
  }
  if (!organizations.ok || organizations.logins.length === 0) return { ok: true, owner: null };

  const answer = await select({
    message: 'Publish under',
    // clack's select takes the array as mutable.
    options: [...repositoryOwnerOptions(organizations.logins)],
    initialValue: '',
  });
  if (isCancel(answer)) return cancelled();

  return { ok: true, owner: ownerFromAnswer(answer) };
}

/**
 * Ask whether the collection is published private or public.
 *
 * Private is the default, and public needs a second, explicit confirmation,
 * because it cannot be undone quietly. A non-interactive run is private
 * without asking: both `create` modes share this, so a manifest-driven publish
 * and a discovered one take the same default.
 */
async function collectVisibility(name: string, nonInteractive: boolean): Promise<VisibilityChoice> {
  if (nonInteractive) return { ok: true, visibility: 'private' };

  const visibilityAnswer = await select({
    message: 'Visibility',
    options: [
      { value: 'private', label: 'private', hint: 'only you can see the repo' },
      { value: 'public', label: 'public', hint: 'anyone can install the collection' },
    ],
    initialValue: 'private',
  });
  if (isCancel(visibilityAnswer)) return cancelled();
  const visibility = visibilityAnswer === 'public' ? 'public' : 'private';

  if (visibility === 'public') {
    const confirmed = await confirm({
      message: `Publish "${name}" as a PUBLIC GitHub repository? Anyone will be able to read it.`,
      initialValue: false,
    });
    if (isCancel(confirmed)) return cancelled();
    if (!confirmed) {
      console.error('Publication cancelled: public visibility was not confirmed.');
      return { ok: false, exitCode: 1 };
    }
  }

  return { ok: true, visibility };
}

/** Report a cancelled prompt and signal the caller to exit with the conventional code. */
function cancelled(): Cancelled {
  console.log('Cancelled.');
  return { ok: false, exitCode: MODE_EXIT_CANCELLED };
}
