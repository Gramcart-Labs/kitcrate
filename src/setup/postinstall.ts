#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { installSelfSkill, selfSkillDisabled, type SelfSkillOutcome } from './self-skill.js';

/**
 * Install the skill that teaches an agent to use kitcrate, as part of installing
 * kitcrate itself.
 *
 * A `postinstall` that throws fails the whole `npm install`, so this never
 * exits nonzero: any problem is reported in one line and the install carries on
 * without the skill. The skill is a convenience, not a dependency.
 */
async function main(): Promise<void> {
  if (selfSkillDisabled()) return;

  // This file is `dist/setup/postinstall.js`; the skill ships as `<package>/skills`.
  const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

  const result = await installSelfSkill({
    sourceRoot: join(packageRoot, 'skills'),
    isGlobalInstall: process.env['npm_config_global'] === 'true',
  });

  const line = describe(result.outcome, result.path);
  if (line !== null) console.log(`kitcrate: ${line}`);
}

/** The one line worth printing, or null when there is nothing to say. */
function describe(outcome: SelfSkillOutcome, path: string | undefined): string | null {
  switch (outcome) {
    case 'installed':
      return `installed the kitcrate skill, so your agent knows how to use it (${describeWhere()}).`;
    case 'updated':
      return 'updated the kitcrate skill to match this version.';
    case 'current':
      return 'the kitcrate skill is already up to date.';
    case 'skipped':
      return null;
    default:
      return path === undefined ? null : `kitcrate skill at ${path}.`;
  }
}

/** Where a fresh install went, in the words the user will recognise. */
function describeWhere(): string {
  return '~/.agents/skills/kitcrate';
}

main().catch((error: unknown) => {
  const detail = error instanceof Error ? error.message : String(error);
  // One line, and never a failure: installing the tool comes first.
  console.error(`kitcrate: could not install its own skill (${detail}). It is not required.`);
});
