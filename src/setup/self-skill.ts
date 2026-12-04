import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { installCollectionSkills, listInstalledSkills } from '../skills/index.js';
import { scopeDirectory } from '../core/scope.js';

/** The skill this package ships: the folder name, which is also its `name`. */
export const SELF_SKILL_NAME = 'kitcrate';

/** What the postinstall did, so a test can assert it rather than read output. */
export type SelfSkillOutcome =
  /** Installed for the first time. */
  | 'installed'
  /** An older copy was there and was brought up to date. */
  | 'updated'
  /** The copy on disk already matched this package. */
  | 'current'
  /** Deliberately did nothing; `reason` says why. */
  | 'skipped';

/** Why the postinstall stood down. */
export type SelfSkillSkipReason =
  /** Only a global install means "on this machine"; a project dependency does not. */
  | 'not-a-global-install'
  /** Turned off by the environment. */
  | 'disabled';

/** The result, with the reason when it skipped. */
export interface SelfSkillResult {
  readonly outcome: SelfSkillOutcome;
  readonly reason?: SelfSkillSkipReason;
  /** Where the skill lives, when it is installed. */
  readonly path?: string;
}

/** What the postinstall needs to know, so a test can supply it. */
export interface SelfSkillOptions {
  /** The folder holding the skill folders: `<package>/skills`. */
  readonly sourceRoot: string;
  /** `npm_config_global === 'true'` during a global install. */
  readonly isGlobalInstall: boolean;
  /** Says whether the run was switched off. Defaults to reading the environment. */
  readonly disabled?: boolean;
}

/** True when the environment asks kitcrate not to install its own skill. */
export function selfSkillDisabled(): boolean {
  const flag = process.env['KITCRATE_NO_SELF_SKILL'];
  return flag !== undefined && flag !== '' && flag !== '0';
}

/**
 * Install, update, or leave alone the skill that teaches an agent to use
 * kitcrate, as part of installing the package itself.
 *
 * Only a **global** install does this: `npm install -g kitcrate` means "put
 * kitcrate on this machine", while adding kitcrate to a project's dependencies
 * says nothing about wanting a skill dropped into that project.
 *
 * The comparison is the content, not a version or a timestamp: a copy that
 * already matches this package is left untouched, and anything else is
 * re-installed. `installSkills` replaces what is there, so an upgrade updates
 * the skill in place rather than stacking a second copy beside it.
 */
export async function installSelfSkill(options: SelfSkillOptions): Promise<SelfSkillResult> {
  const disabled = options.disabled ?? selfSkillDisabled();
  if (disabled) return { outcome: 'skipped', reason: 'disabled' };
  if (!options.isGlobalInstall) {
    return { outcome: 'skipped', reason: 'not-a-global-install' };
  }

  const source = join(options.sourceRoot, SELF_SKILL_NAME);
  const installed = await installedSelfSkill();

  if (installed !== null && (await matchesSource(source, installed))) {
    return { outcome: 'current', path: installed };
  }

  await installCollectionSkills(options.sourceRoot, {
    scope: 'global',
    skills: [SELF_SKILL_NAME],
    mode: 'auto',
  });

  return { outcome: installed === null ? 'installed' : 'updated' };
}

/** The path of the globally installed copy, or null when it is not installed. */
async function installedSelfSkill(): Promise<string | null> {
  // Through the adapter, never the package directly: `src/skills/` is the only
  // place allowed to import from `skills`.
  const listed = await listInstalledSkills({ scope: 'global' });
  const found = listed.find((skill) => skill.name === SELF_SKILL_NAME);
  if (found?.path !== undefined) return found.path;

  // The directory can be there without the skills lock naming it — an install
  // interrupted between writing the files and the lock, or a lock cleared by
  // hand. Falling back to the conventional location means that copy is compared
  // and reported as up to date instead of being installed over again.
  const conventional = join(scopeDirectory('global', process.cwd()), SELF_SKILL_NAME);
  try {
    if ((await stat(conventional)).isDirectory()) return conventional;
  } catch {
    // Not there either: a genuine first install.
  }
  return null;
}

/**
 * True when every file of the shipped skill is present in the installed copy,
 * byte for byte. A copy whose files differ needs updating; one that is missing a
 * file does too.
 */
export async function matchesSource(sourceDir: string, installedDir: string): Promise<boolean> {
  let relativePaths: readonly string[];
  try {
    relativePaths = await listFiles(sourceDir);
  } catch {
    return false;
  }

  for (const relative of relativePaths) {
    let shipped: Buffer;
    let present: Buffer;
    try {
      shipped = await readFile(join(sourceDir, relative));
      present = await readFile(join(installedDir, relative));
    } catch {
      // A file the package has and the installed copy does not: it is out of date.
      return false;
    }
    if (!shipped.equals(present)) return false;
  }

  return relativePaths.length > 0;
}

/** Every file under a directory, as `/`-separated paths relative to it, sorted. */
async function listFiles(root: string, prefix = ''): Promise<readonly string[]> {
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  const found: string[] = [];
  for (const entry of entries) {
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      found.push(...(await listFiles(root, relative)));
      continue;
    }
    if (entry.isFile()) found.push(relative);
  }
  return found.sort();
}
