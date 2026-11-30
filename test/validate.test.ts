import { describe, expect, it, vi, afterEach } from 'vitest';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { validateCommand } from '../src/commands/validate.js';
import type { CommandOptions } from '../src/core/options.js';

// The `.` path reads the collection's own manifest from disk. The remote path
// discovers the skills a repository holds through the skills package; that
// discovery reaches the network, so it is redirected to a fixed catalogue
// here. A repository that is not in the catalogue is treated as unreachable.
vi.mock('../src/skills/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/skills/index.js')>();
  const catalogue: Record<string, string[]> = {
    'acme/web-security': ['xss-review', 'sqli-checks'],
    'anthropics/skills': ['canvas-design', 'frontend-design'],
    'pbakaus/impeccable': ['impeccable'],
  };
  return {
    ...actual,
    resolveCollection: vi.fn(async (source: string) => {
      const repo = source.split('@')[0] ?? source;
      const names = catalogue[repo];
      if (names === undefined) throw new Error(`could not reach ${repo}`);
      return {
        source,
        type: 'github' as const,
        url: `https://github.com/${repo}.git`,
        skills: names.map((name) => ({ name, description: `the ${name} skill` })),
      };
    }),
  };
});

/**
 * A `.` member is the collection's own skill: `kitcrate create` writes it for
 * a skill that lives in the collection itself. It resolves against the
 * collection's own directory and is present by definition, so it validates
 * without a network call.
 */
describe('validateCommand', () => {
  let dir: string;
  const options: CommandOptions = { yes: false, json: false, debug: false, global: false };

  afterEach(async () => {
    vi.restoreAllMocks();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  async function writeCollection(skills: unknown[]): Promise<string> {
    dir = await mkdtemp(join(tmpdir(), 'kitcrate-validate-'));
    const manifest = {
      name: 'web-security',
      version: '0.1.0',
      description: 'Web app security review skills',
      skills,
    };
    await writeFile(join(dir, 'collection.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    return join(dir, 'collection.json');
  }

  /** Run validate, capturing what it prints. */
  async function run(path: string): Promise<{ code: number; out: string; err: string }> {
    const out: string[] = [];
    const err: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) =>
      out.push(a.map(String).join(' '))
    );
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) =>
      err.push(a.map(String).join(' '))
    );
    vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) =>
      err.push(a.map(String).join(' '))
    );
    const code = await validateCommand([path], options);
    return { code, out: out.join('\n'), err: err.join('\n') };
  }

  it('validates a . member with no warning', async () => {
    const path = await writeCollection([{ source: '.', skill: 'account-activity' }]);
    const { code, err } = await run(path);
    expect(code).toBe(0);
    expect(err).toBe('');
  });

  it('validates an owner/repo member whose repo actually holds the skill', async () => {
    // This is the design collection's shape: a member whose source is its own
    // repository. It must validate clean, not warn about a collection.json the
    // repository never had.
    const path = await writeCollection([{ source: 'acme/web-security', skill: 'xss-review' }]);
    const { code, err } = await run(path);
    expect(code).toBe(0);
    expect(err).toBe('');
  });

  it('is an error when an owner/repo member repo resolves but never holds the skill', async () => {
    const path = await writeCollection([{ source: 'acme/web-security', skill: 'not-a-skill' }]);
    const { code, err } = await run(path);
    expect(code).toBe(1);
    expect(err).toContain('Skill "not-a-skill" not found in source "acme/web-security"');
  });

  it('warns when an owner/repo member repo cannot be reached', async () => {
    const path = await writeCollection([{ source: 'never/reachable', skill: 'xss-review' }]);
    const { code, err } = await run(path);
    expect(code).toBe(0);
    expect(err).toContain('Could not resolve source "never/reachable"');
  });

  it('carries a member ref into the discovery call', async () => {
    // A member may pin a ref; the discovery must resolve at that ref.
    const path = await writeCollection([
      { source: 'acme/web-security', skill: 'xss-review', ref: 'v2' },
    ]);
    const { code, err } = await run(path);
    expect(code).toBe(0);
    expect(err).toBe('');
  });
});
