import { readLockfile } from './lockfile.js';
import { githubOwnerRepo } from './source.js';
import { listInstalledSkills } from '../skills/index.js';

/** Where a collection's skills are installed. */
export type PublishScope = 'project' | 'global';

/** A collection that could be published, and where it was found. */
export interface PublishTarget {
  /** The collection's name when it is known; otherwise its repository. */
  readonly name: string;
  /** The collection's source, as recorded ('github:owner/repo', '/local/path', ...). */
  readonly source: string;
  readonly scope: PublishScope;
  /** Where the candidate came from. */
  readonly origin: 'lockfile' | 'global-skills';
  /**
   * The ref the collection is installed at, when the lockfile records one. A
   * collection found through the global skills has none.
   */
  readonly ref?: string;
}

/**
 * The collections that could be published from this project and this machine.
 *
 * Two places record one. `kitcrate-lock.json` names every collection the
 * project installed, and says which scope each one's skills landed in. The
 * global skills lockfile names the repository each globally installed skill
 * came from, and each distinct repository among them is a collection that was
 * installed globally: a global collection has no lockfile of its own, because
 * `kitcrate-lock.json` always lives in the project that asked for it.
 *
 * A collection found both ways is listed once, under its lockfile entry, which
 * carries the name. Reading the global scope is the expensive half, so it is
 * read only when a candidate could come from there or the caller needs the
 * sources anyway; here it is always read, which the command shows a spinner
 * for.
 */
export async function collectPublishTargets(cwd: string): Promise<PublishTarget[]> {
  const targets = await lockfileTargets(cwd);
  return [...targets, ...(await globalTargets(cwd, targets))];
}

/**
 * The collections the project's own lockfile records. Cheap: one small file.
 *
 * This is split out from the global scan because the global listing walks every
 * agent's directory for every installed skill — minutes on a machine with a few
 * hundred global skills — and the common publish answers from the lockfile
 * alone.
 */
export async function lockfileTargets(cwd: string): Promise<PublishTarget[]> {
  const lockfile = await readLockfile(cwd);
  return Object.entries(lockfile.collections).map(([name, entry]) => ({
    name,
    source: entry.source,
    scope: entry.scope,
    origin: 'lockfile',
    ...(entry.ref !== '' && { ref: entry.ref }),
  }));
}

/**
 * The collections among the globally installed skills, minus those `already`
 * names. Expensive: reads the whole global scope.
 */
export async function globalTargets(
  cwd: string,
  already: readonly PublishTarget[]
): Promise<PublishTarget[]> {
  const targets: PublishTarget[] = [];

  const installed = await listInstalledSkills({ cwd, scope: 'global' });

  // A global skill's source is the repository it was installed from, in
  // whichever form the `skills` lock file recorded it.
  const seen = new Set(already.flatMap((target) => sourceKeys(target.source)));
  for (const skill of installed) {
    if (skill.source === undefined) continue;
    const keys = sourceKeys(skill.source);
    if (keys.some((key) => seen.has(key))) continue;
    for (const key of keys) seen.add(key);
    targets.push({
      name: githubOwnerRepo(skill.source) ?? skill.source,
      source: skill.source,
      scope: 'global',
      origin: 'global-skills',
    });
  }

  return targets;
}

/**
 * The forms two sources share when they name the same repository, so a
 * collection already found through the lockfile is not listed again because
 * the global skills happened to record it as a clone URL.
 */
function sourceKeys(source: string): string[] {
  const repo = githubOwnerRepo(source);
  return repo === null ? [source] : [source, repo, `github:${repo}`];
}

/** How a query lines up with the collections that could be published. */
export interface TargetMatches {
  /**
   * Collections whose name is the query, ignoring case. An exact name is what
   * the author typed a collection's name to mean, so it wins outright.
   */
  readonly exact: readonly PublishTarget[];
  /**
   * Collections a looser field matches: the full source string, or the
   * `owner/repo` its source names. Used only when there is no exact match and
   * exactly one of these.
   */
  readonly loose: readonly PublishTarget[];
}

/** A collection whose name is close to what the author typed, and how close. */
export interface TargetSuggestion {
  readonly target: PublishTarget;
  /** Edit distance between the query and the name, case-insensitive. */
  readonly distance: number;
}

/**
 * Score how a query matches the candidates. A name match is `exact`; a source or
 * `owner/repo` match is `loose`. They are kept apart so an exact name is never
 * lost to another candidate's source string.
 */
export function matchTargets(targets: readonly PublishTarget[], query: string): TargetMatches {
  const wanted = query.trim().toLowerCase();
  const exact: PublishTarget[] = [];
  const loose: PublishTarget[] = [];
  for (const target of targets) {
    if (target.name.toLowerCase() === wanted) {
      exact.push(target);
      continue;
    }
    const repo = githubOwnerRepo(target.source);
    if (target.source === query || target.source.toLowerCase() === wanted || repo === query) {
      loose.push(target);
    }
  }
  return { exact, loose };
}

/**
 * The collections whose name is close to the query, nearest first, so an
 * unmatched name can offer "did you mean" instead of a flat list of everything.
 *
 * A name is close when it is within two edits of the query, or when one starts
 * with the other — `demoo` finds `demo`, and `web` finds `web-security`. Pure:
 * it reads nothing, so a test states the rule without a repository.
 */
export function suggestTargets(
  targets: readonly PublishTarget[],
  query: string
): readonly TargetSuggestion[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === '') return [];

  return targets
    .map((target) => ({
      target,
      distance: editDistance(wanted, target.name.toLowerCase()),
    }))
    .filter(({ target, distance }) => {
      const name = target.name.toLowerCase();
      return distance <= 2 || name.startsWith(wanted) || wanted.startsWith(name);
    })
    .sort((a, b) => a.distance - b.distance || a.target.name.localeCompare(b.target.name));
}

/** The Levenshtein distance between two strings, one character at a time. */
function editDistance(a: string, b: string): number {
  // One row of the matrix, rolled: `previous[j]` is the cost to turn the first
  // `i - 1` characters of `a` into the first `j` of `b`.
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        (current[j - 1] ?? 0) + 1,
        (previous[j] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost
      );
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}
