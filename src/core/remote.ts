/**
 * The names kitcrate prefers for a new repository's remote, in order. `origin`
 * is what `gh repo create` would pick on its own, but `gh` refuses to add it
 * when the repository already has one, so the next free preference is used.
 *
 * These are only the *preferred* names: when all of them are taken the chooser
 * keeps going with a numbered series, because `gh` accepts any unused name and
 * a repository that already has `origin` and `github` still needs somewhere to
 * publish.
 */
export const REMOTE_NAME_PREFERENCES = ['origin', 'github'] as const;

/** The stem for a generated remote name once the preferences are taken. */
const FALLBACK_STEM = 'kitcrate';

/**
 * Pick the name for the new repository's remote from the names already taken.
 * A free preference wins; otherwise the first free `kitcrate`, `kitcrate-2`,
 * `kitcrate-3`, … is used. The author's own remotes are never renamed or
 * removed, so the only requirement is that the chosen name is not in use.
 *
 * Total: there is always a next number, so this never refuses.
 */
export function chooseRemoteName(taken: readonly string[]): string {
  const takenNames = new Set(taken);

  const preferred = REMOTE_NAME_PREFERENCES.find((name) => !takenNames.has(name));
  if (preferred !== undefined) return preferred;

  // `kitcrate`, then `kitcrate-2` upwards, skipping any the author already has.
  let candidate = FALLBACK_STEM;
  for (let number = 2; takenNames.has(candidate); number += 1) {
    candidate = `${FALLBACK_STEM}-${number}`;
  }
  return candidate;
}
