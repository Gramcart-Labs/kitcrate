import { homedir } from 'os';
import { styleText } from 'util';
import type { CollectionLockEntry, Lockfile } from './lockfile.js';
import { displaySource } from './source.js';
import type { InstallScope } from './scope.js';

/** One row of the listing: a skill, and the collection that brought it. */
export interface ListedEntry {
  readonly skill: string;
  /** Collection name, as recorded in kitcrate-lock.json. */
  readonly collection: string;
  /** Source of the collection that owns the skill. */
  readonly collectionSource: string;
  /** Installed directory. Absent when the skill is not installed. */
  readonly path?: string;
  /** Agent display names, e.g. `Claude Code`. */
  readonly agents: readonly string[];
  /** Agent ids, e.g. `claude-code`, in the same order as `agents`. */
  readonly agentIds: readonly string[];
  /** Source the skill itself came from. Absent when no skills lockfile records one. */
  readonly source?: string;
  /** The skill was already installed before the collection was added. */
  readonly preexisting: boolean;
  /** Scope the collection was installed at. A member is matched only in this scope. */
  readonly scope: InstallScope;
}

/** The installed copy of a skill, as the `skills` adapter reports it. */
export interface InstalledSkill {
  readonly name: string;
  readonly scope: InstallScope;
  readonly path?: string;
  readonly agents: readonly string[];
  readonly agentNames: readonly string[];
  readonly source?: string;
}

/** Agent display names shown before the count rather than listed in full. */
const MAX_AGENTS_SHOWN = 5;

/** Agents line body with at most `MAX_AGENTS_SHOWN` names, then `+N more`. */
export function formatAgents(names: readonly string[]): string {
  const shown = names.slice(0, MAX_AGENTS_SHOWN).join(', ');
  const rest = names.length - MAX_AGENTS_SHOWN;
  return rest > 0 ? `${shown} +${rest} more` : shown;
}

/**
 * Replace a leading home directory with `~`. `home` defaults to `os.homedir()`,
 * which already honours `$HOME`, so the abbreviation follows the running user.
 */
export function abbreviateHome(path: string, home: string = homedir()): string {
  if (path === home) return '~';
  if (home === '') return path;
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/**
 * Pair every collection's member skills with the installed copy of that skill,
 * in collection order then skill order. A locked skill that is not installed
 * still gets a row, so nothing in the lockfile goes missing.
 *
 * The match is by name and scope. The adapter lists both scopes, so a global
 * skill sharing a name with a project member would otherwise lend its path and
 * source to a copy the collection never installed.
 */
export function buildListedEntries(
  collections: readonly (readonly [string, CollectionLockEntry])[],
  installed: readonly InstalledSkill[]
): readonly ListedEntry[] {
  return collections.flatMap(([collection, entry]) =>
    entry.skills.map((skill): ListedEntry => {
      const found = installed.find((s) => s.name === skill && s.scope === entry.scope);
      return {
        skill,
        collection,
        collectionSource: entry.source,
        ...(found?.path !== undefined && { path: found.path }),
        agents: found?.agentNames ?? [],
        agentIds: found?.agents ?? [],
        ...(found?.source !== undefined && { source: found.source }),
        preexisting: entry.preexisting.includes(skill),
        scope: entry.scope,
      };
    })
  );
}

/** The colour formats the listing uses. */
type PaintFormat = 'bold' | 'dim' | 'cyan' | 'green';

/** Paints a fragment of text, or leaves it alone. */
type Painter = (text: string, format: PaintFormat) => string;

/** Leaves every fragment as it is. */
const plain: Painter = (text) => text;

/** Colours a fragment for a terminal. */
const painted: Painter = (text, format) => styleText(format, text);

/** One collection's block in the human output: the collection, then its skills. */
export interface ListedGroup {
  readonly collection: string;
  /** The collection's source, shown as `owner/repo` when it is a GitHub one. */
  readonly source: string;
  readonly skills: readonly ListedEntry[];
}

/**
 * Group the entries by collection, keeping collection order and skill order
 * within it. A collection's skills belong together — that is what the listing is
 * for — so the grouping is done once here and both renderings read the same
 * shape.
 */
export function groupByCollection(entries: readonly ListedEntry[]): readonly ListedGroup[] {
  const groups: ListedGroup[] = [];
  for (const entry of entries) {
    const last = groups[groups.length - 1];
    if (last !== undefined && last.collection === entry.collection) {
      groups[groups.length - 1] = { ...last, skills: [...last.skills, entry] };
      continue;
    }
    groups.push({ collection: entry.collection, source: entry.collectionSource, skills: [entry] });
  }
  return groups;
}

/** Every agent the collection's skills are installed for, in first-seen order. */
function agentsOf(group: ListedGroup): readonly string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const skill of group.skills) {
    for (const name of skill.agents) {
      if (seen.has(name)) continue;
      seen.add(name);
      names.push(name);
    }
  }
  return names;
}

/**
 * One skill line: the name, then what a reader needs to know about it — where it
 * actually comes from when that is not the collection, whether it predates the
 * collection, and whether it is on disk at all.
 */
function renderSkill(entry: ListedEntry, group: ListedGroup, paint: Painter): string {
  const notes: string[] = [];

  // A member served by another repository is installed from there, which is not
  // what the collection line above says, so it is named on the skill.
  if (entry.source !== undefined && displaySource(entry.source) !== displaySource(group.source)) {
    notes.push(`from ${displaySource(entry.source)}`);
  }
  if (entry.preexisting) notes.push('preexisting');
  if (entry.path === undefined) notes.push('not installed');

  const suffix = notes.length === 0 ? '' : ` ${paint(`(${notes.join(', ')})`, 'dim')}`;
  return `- ${entry.skill}${suffix}`;
}

/**
 * Render one collection's block. The layout lives here so the plain and the
 * coloured renderings cannot drift apart.
 *
 * The collection's name leads, its source beside it, then the skills it carries
 * and the agents they reach. A GitHub source is shown as `owner/repo`; a local
 * path or another host's URL is shown as it is.
 */
function renderGroup(group: ListedGroup, paint: Painter): string {
  const agents = agentsOf(group);
  const agentsLine = agents.length > 0 ? formatAgents(agents) : paint('none', 'dim');
  const heading = `${paint(group.collection, 'bold')} ${paint(`(${displaySource(group.source)})`, 'cyan')}`;
  const skills = group.skills.map((skill) => renderSkill(skill, group, paint));

  return [
    heading,
    '',
    paint('Skills:', 'dim'),
    ...skills,
    '',
    `${paint('Agents:', 'dim')} ${agentsLine}`,
  ].join('\n');
}

/** Render one collection's block without colour. */
export function formatGroup(group: ListedGroup): string {
  return renderGroup(group, plain);
}

/**
 * Render one collection's block for a terminal. `styleText` returns its input
 * untouched when stdout is not a TTY, so a piped run stays plain without a
 * second code path.
 */
export function styleGroup(group: ListedGroup): string {
  return renderGroup(group, painted);
}

/** The whole human-readable listing, one block per collection, blank line between. */
export function formatList(entries: readonly ListedEntry[], style: boolean = true): string {
  if (entries.length === 0) return 'No collections installed.';
  const groups = groupByCollection(entries);
  return groups.map(style ? styleGroup : formatGroup).join('\n\n');
}

/** One skill in the machine-readable view. */
export interface ListedEntryJson {
  readonly name: string;
  readonly path: string | null;
  readonly agents: readonly { readonly id: string; readonly name: string }[];
  readonly collection: string;
  readonly source: string | null;
  readonly preexisting: boolean;
  readonly scope: InstallScope;
}

/** One collection's provenance in the machine-readable view. */
export interface ListedCollectionJson {
  readonly name: string;
  readonly source: string;
  readonly scope: InstallScope;
  readonly ref: string;
  readonly commit: string;
  readonly manifestHash: string;
  readonly only?: readonly string[];
}

/**
 * The machine-readable view. Provenance the human output drops (ref, commit,
 * manifest hash, only) stays here, because a script diffing an update needs it.
 * Skills list once, under `skills`, not again per collection.
 */
export function toJsonList(
  collections: readonly (readonly [string, CollectionLockEntry])[],
  entries: readonly ListedEntry[]
): {
  collections: readonly ListedCollectionJson[];
  skills: readonly ListedEntryJson[];
} {
  return {
    collections: collections.map(([name, entry]) => ({
      name,
      source: entry.source,
      scope: entry.scope,
      ref: entry.ref,
      commit: entry.commit,
      manifestHash: entry.manifestHash,
      ...(entry.only && { only: entry.only }),
    })),
    skills: entries.map((entry) => ({
      name: entry.skill,
      path: entry.path ?? null,
      agents: entry.agentIds.map((id, index) => ({ id, name: entry.agents[index] ?? id })),
      collection: entry.collection,
      source: entry.source ?? null,
      preexisting: entry.preexisting,
      scope: entry.scope,
    })),
  };
}

/** Sorted `[name, entry]` pairs, the order both views render in. */
export function sortedCollections(
  lockfile: Lockfile
): readonly (readonly [string, CollectionLockEntry])[] {
  return Object.entries(lockfile.collections).sort(([a], [b]) => a.localeCompare(b));
}

/**
 * The scopes the listing has to read. A collection's members are matched in the
 * scope the collection was installed at, so a scope no collection uses holds
 * nothing this listing can show. Reading the global scope is the expensive
 * half: it holds a copy of every skill for every agent on the machine.
 */
export function scopesToRead(
  collections: readonly (readonly [string, CollectionLockEntry])[]
): 'project' | 'global' | 'all' {
  const scopes = new Set(collections.map(([, entry]) => entry.scope));
  if (scopes.size === 1) return scopes.has('global') ? 'global' : 'project';
  return 'all';
}
