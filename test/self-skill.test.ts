import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { matchesSource, selfSkillDisabled, SELF_SKILL_NAME } from '../src/setup/self-skill.js';

describe('matchesSource', () => {
  let root: string;
  let source: string;
  let installed: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'kitcrate-self-skill-'));
    source = join(root, 'source', SELF_SKILL_NAME);
    installed = join(root, 'installed', SELF_SKILL_NAME);
    await mkdir(join(source, 'references'), { recursive: true });
    await mkdir(join(installed, 'references'), { recursive: true });
    await writeFile(join(source, 'SKILL.md'), '---\nname: kitcrate\n---\n', 'utf8');
    await writeFile(join(source, 'references', 'formats.md'), 'the formats\n', 'utf8');
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  /** Copy the shipped files into the installed copy. */
  async function installCopy(): Promise<void> {
    await writeFile(join(installed, 'SKILL.md'), '---\nname: kitcrate\n---\n', 'utf8');
    await writeFile(join(installed, 'references', 'formats.md'), 'the formats\n', 'utf8');
  }

  it('is true when every shipped file is present and identical', async () => {
    await installCopy();
    expect(await matchesSource(source, installed)).toBe(true);
  });

  it('is false when a file differs', async () => {
    await installCopy();
    await writeFile(join(installed, 'SKILL.md'), '---\nname: kitcrate\n---\nchanged\n', 'utf8');
    expect(await matchesSource(source, installed)).toBe(false);
  });

  it('is false when the installed copy is missing a file', async () => {
    await installCopy();
    await rm(join(installed, 'references', 'formats.md'));
    expect(await matchesSource(source, installed)).toBe(false);
  });

  it('is false when the installed copy is not there at all', async () => {
    expect(await matchesSource(source, join(root, 'nowhere'))).toBe(false);
  });

  it('is false when the shipped skill itself cannot be read', async () => {
    // A package missing its own skill must not be reported as up to date.
    expect(await matchesSource(join(root, 'not-there'), installed)).toBe(false);
  });
});

describe('selfSkillDisabled', () => {
  const original = process.env['KITCRATE_NO_SELF_SKILL'];

  afterEach(() => {
    if (original === undefined) delete process.env['KITCRATE_NO_SELF_SKILL'];
    else process.env['KITCRATE_NO_SELF_SKILL'] = original;
  });

  it('is off by default', () => {
    delete process.env['KITCRATE_NO_SELF_SKILL'];
    expect(selfSkillDisabled()).toBe(false);
  });

  it('is on for 1, and off for 0 or an empty value', () => {
    process.env['KITCRATE_NO_SELF_SKILL'] = '1';
    expect(selfSkillDisabled()).toBe(true);
    process.env['KITCRATE_NO_SELF_SKILL'] = '0';
    expect(selfSkillDisabled()).toBe(false);
    process.env['KITCRATE_NO_SELF_SKILL'] = '';
    expect(selfSkillDisabled()).toBe(false);
  });
});
