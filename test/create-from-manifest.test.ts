import { mkdtemp, mkdir, writeFile, readFile, rm, chmod } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { createCommand } from '../src/commands/create.js';
import { CollectionManifestSchema } from '../src/core/manifest.js';
import { git } from '../src/git/index.js';
import * as adapter from '../src/skills/index.js';

/** Write a minimal SKILL.md with the given frontmatter into `dir`. */
async function writeSkill(dir: string, name: string, description: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, 'SKILL.md'),
    `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`,
    'utf8'
  );
}

/** Write a collection.json beside the source files and return its path. */
async function writeManifest(dir: string, manifest: unknown): Promise<string> {
  const path = join(dir, 'collection.json');
  await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return path;
}

/**
 * A stand-in for the `gh` calls `create` makes. `repo create` fails the way gh
 * does when the requested remote name is already taken, records the slug, the
 * flags and the description it was asked for, adds the remote as the local bare repository
 * this suite created, and pushes the commit and the tag to it — so the
 * assertions read what the publish delivered rather than what the working tree
 * happens to hold. `repo edit` records the topic it was asked to add, and
 * `api user/orgs` answers with `$GH_STUB_ORGS`.
 */
const GH_STUB = `#!/bin/sh
case "$1" in
  auth) exit 0 ;;
  api)
    case "$2" in
      user)
        # A real gh fails this without a login; the fixture used to answer anyway.
        [ "\${GH_STUB_LOGGED_IN:-1}" = "1" ] || exit 1
        echo "stub-user"; exit 0 ;;
      user/orgs) printf '%s\\n' $GH_STUB_ORGS; exit 0 ;;
    esac
    exit 0 ;;
  repo)
    sub="$2"
    printf 'repo %s' "$sub" >> "$GH_STUB_LOG"
    shift 2
    if [ "$sub" = "create" ]; then
      slug="$1"; shift
      printf ' %s' "$slug" >> "$GH_STUB_LOG"
      source_dir=""
      remote="origin"
      while [ $# -gt 0 ]; do
        case "$1" in
          --source) source_dir="$2"; shift 2 ;;
          --remote|-r) remote="$2"; shift 2 ;;
          -d|--description) printf ' -d %s' "$2" >> "$GH_STUB_LOG"; shift 2 ;;
          --push|--public|--private) printf ' %s' "$1" >> "$GH_STUB_LOG"; shift ;;
          *) shift ;;
        esac
      done
      printf ' remote=%s source=%s\\n' "$remote" "$source_dir" >> "$GH_STUB_LOG"
      printf '%s\\n' "$remote" > "$GH_STUB_REMOTE"
      if git -C "$source_dir" remote get-url "$remote" >/dev/null 2>&1; then
        echo "X Unable to add remote \\"$remote\\"" >&2
        exit 1
      fi
      git -C "$source_dir" remote add "$remote" "$KITCRATE_TEST_REMOTE" 2>/dev/null
      git -C "$source_dir" push --quiet "$remote" HEAD:refs/heads/main --tags >/dev/null 2>&1
      exit 0
    fi
    if [ "$sub" = "edit" ]; then
      slug="$1"; shift
      printf ' %s' "$slug" >> "$GH_STUB_LOG"
      # gh takes [HOST/]OWNER/REPO here and nothing else.
      case "$slug" in
        */*) ;;
        *) echo "X expected the [HOST/]OWNER/REPO format, got \"$slug\"" >&2; exit 1 ;;
      esac
      while [ $# -gt 0 ]; do
        case "$1" in
          --add-topic) printf ' --add-topic %s' "$2" >> "$GH_STUB_LOG"; shift 2 ;;
          *) shift ;;
        esac
      done
      printf '\\n' >> "$GH_STUB_LOG"
      exit 0
    fi
    exit 1 ;;
esac
exit 1
`;

describe('createCommand from a collection.json', () => {
  let root: string;
  let binDir: string;
  let remoteDir: string;
  let originalPath: string | undefined;
  let originalEnv: Record<string, string | undefined> = {};

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'kitcrate-manifest-'));
    binDir = await mkdtemp(join(tmpdir(), 'kitcrate-bin-'));
    // The remote the `gh` stand-in publishes into: a bare repository, the way
    // the rest of the suites fake GitHub without touching it.
    remoteDir = await mkdtemp(join(tmpdir(), 'kitcrate-manifest-remote-'));
    await git(['init', '--bare', '--quiet'], remoteDir);
    await git(['symbolic-ref', 'HEAD', 'refs/heads/main'], remoteDir);

    await writeGhStub(GH_STUB);

    originalPath = process.env['PATH'];
    process.env['PATH'] = `${binDir}:${originalPath ?? ''}`;

    setStubEnv('GH_STUB_LOG', join(root, 'gh.log'));
    setStubEnv('GH_STUB_REMOTE', join(root, 'gh-remote.log'));
    setStubEnv('GH_STUB_ORGS', '');
    setStubEnv('KITCRATE_TEST_REMOTE', remoteDir);
    setStubEnv('GIT_AUTHOR_NAME', 'kitcrate test');
    setStubEnv('GIT_AUTHOR_EMAIL', 'test@kitcrate.local');
    setStubEnv('GIT_COMMITTER_NAME', 'kitcrate test');
    setStubEnv('GIT_COMMITTER_EMAIL', 'test@kitcrate.local');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (originalPath === undefined) delete process.env['PATH'];
    else process.env['PATH'] = originalPath;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
    await rm(binDir, { recursive: true, force: true });
    await rm(remoteDir, { recursive: true, force: true });
  });

  /**
   * Set an environment variable, remembering the value `afterEach` restores.
   * Every set goes through here, so no test can leave one behind.
   */
  function setStubEnv(name: string, value: string): void {
    if (!(name in originalEnv)) originalEnv[name] = process.env[name];
    process.env[name] = value;
  }

  async function writeGhStub(script: string): Promise<void> {
    const ghStub = join(binDir, 'gh');
    await writeFile(ghStub, script, 'utf8');
    await chmod(ghStub, 0o755);
  }

  /** Run create non-interactively and capture what it printed. */
  async function runCreate(
    target: string
  ): Promise<{ code: number; stdout: string; stderr: string }> {
    const lines: string[] = [];
    const errors: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(' '));
    });
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      errors.push(args.map(String).join(' '));
    });
    const code = await createCommand([target], {
      yes: true,
      json: true,
      debug: false,
      global: false,
    });
    return { code, stdout: lines.join('\n'), stderr: errors.join('\n') };
  }

  /** The files the push delivered to the bare repository, sorted. */
  async function publishedFiles(): Promise<string[]> {
    const tree = await git(['ls-tree', '-r', '--name-only', '-z', 'HEAD'], remoteDir);
    expect(tree.code).toBe(0);
    return tree.stdout.split('\0').filter(Boolean).sort();
  }

  /** The tags the push delivered to the bare repository. */
  async function publishedTags(): Promise<string[]> {
    const tags = await git(['tag'], remoteDir);
    return tags.stdout.split('\n').filter(Boolean).sort();
  }

  /** The collection.json the push delivered, as a parsed document. */
  async function publishedManifest(): Promise<Record<string, unknown>> {
    const shown = await git(['show', 'HEAD:collection.json'], remoteDir);
    expect(shown.code).toBe(0);
    return JSON.parse(shown.stdout) as Record<string, unknown>;
  }

  /** The README the push delivered. */
  async function publishedReadme(): Promise<string> {
    const shown = await git(['show', 'HEAD:README.md'], remoteDir);
    expect(shown.code).toBe(0);
    return shown.stdout;
  }

  /** Every `gh` call the stand-in was asked to make, one per line. */
  async function ghInvocations(): Promise<string> {
    try {
      return await readFile(join(root, 'gh.log'), 'utf8');
    } catch {
      return '';
    }
  }

  /** Run create with the human output, so the printed install line can be read. */
  async function runCreateTalking(target: string): Promise<string> {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(' '));
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const code = await createCommand([target], {
      yes: true,
      json: false,
      debug: false,
      global: false,
    });
    expect(code).toBe(0);
    return lines.join('\n');
  }

  it('publishes an owner/repo-only manifest with no local skills at all', async () => {
    const manifest = {
      name: 'web-security',
      version: '1.2.0',
      description: 'Web app security review skills',
      skills: [
        { source: 'acme/web-security', skill: 'xss-review' },
        { source: 'other/shared-skills', skill: 'burp-notes', ref: 'v2' },
      ],
    };
    await writeManifest(root, manifest);

    const { code, stdout } = await runCreate(root);

    expect(code).toBe(0);
    const result = JSON.parse(stdout) as {
      name: string;
      version: string;
      visibility: string;
      published: boolean;
      skills: Array<{ name: string; source: string }>;
    };
    expect(result.name).toBe('web-security');
    // The manifest's own version is the release, not a hardcoded 0.1.0.
    expect(result.version).toBe('1.2.0');
    expect(result.visibility).toBe('private');
    expect(result.published).toBe(true);
    expect(result.skills).toEqual([
      { name: 'xss-review', source: 'acme/web-security' },
      { name: 'burp-notes', source: 'other/shared-skills' },
    ]);

    // gh repo create ran: its remote is what the push went through.
    const remotes = await git(['remote'], root);
    expect(remotes.stdout.split('\n').filter(Boolean)).toEqual(['origin']);
    // The bare repository holds the commit, with nothing but the collection
    // files in it: no skill folder was staged for a reference member.
    expect(await publishedFiles()).toEqual(['.gitignore', 'README.md', 'collection.json']);
    expect(await publishedTags()).toEqual(['v1.2.0']);
    expect(await publishedManifest()).toEqual(manifest);
  });

  it('publishes a "." member from its local folder beside the manifest', async () => {
    await writeSkill(join(root, '.agents', 'skills', 'xss-review'), 'xss-review', 'Review for XSS');
    await writeManifest(root, {
      name: 'web-security',
      version: '0.3.0',
      description: 'Web app security review skills',
      skills: [
        { source: '.', skill: 'xss-review' },
        { source: 'acme/web-security', skill: 'sqli-checks' },
      ],
    });

    const { code, stdout } = await runCreate(root);

    expect(code).toBe(0);
    const result = JSON.parse(stdout) as { skills: Array<{ name: string; source: string }> };
    expect(result.skills).toEqual([
      { name: 'xss-review', source: '.' },
      { name: 'sqli-checks', source: 'acme/web-security' },
    ]);
    // Only the collection's own skill is committed, under the folder it was
    // discovered at. The referenced skill's repository is not copied in.
    expect(await publishedFiles()).toEqual([
      '.agents/skills/xss-review/SKILL.md',
      '.gitignore',
      'README.md',
      'collection.json',
    ]);
    // The manifest came back normalized but otherwise unchanged.
    const published = await publishedManifest();
    expect(published).toEqual({
      name: 'web-security',
      version: '0.3.0',
      description: 'Web app security review skills',
      skills: [
        { source: '.', skill: 'xss-review' },
        { source: 'acme/web-security', skill: 'sqli-checks' },
      ],
    });
    expect(CollectionManifestSchema.safeParse(published).success).toBe(true);
  });

  it('leaves a local skill the manifest does not list out of the publish', async () => {
    await writeSkill(join(root, '.agents', 'skills', 'listed'), 'listed', 'In the manifest');
    await writeSkill(join(root, '.agents', 'skills', 'unlisted'), 'unlisted', 'Not in it');
    await writeManifest(root, {
      name: 'listed-only',
      version: '1.0.0',
      description: 'One skill',
      skills: [{ source: '.', skill: 'listed' }],
    });

    const { code } = await runCreate(root);

    expect(code).toBe(0);
    // The manifest chose the members, so nothing else is swept in.
    expect(await publishedFiles()).toEqual([
      '.agents/skills/listed/SKILL.md',
      '.gitignore',
      'README.md',
      'collection.json',
    ]);
  });

  it('publishes from an explicit path to the collection.json', async () => {
    const manifestPath = await writeManifest(root, {
      name: 'explicit',
      version: '2.0.0',
      description: 'Named by its file',
      skills: [{ source: 'acme/web-security', skill: 'xss-review' }],
    });

    const { code } = await runCreate(manifestPath);

    expect(code).toBe(0);
    expect(await publishedTags()).toEqual(['v2.0.0']);
    expect(await publishedFiles()).toEqual(['.gitignore', 'README.md', 'collection.json']);
  });

  it('publishes a README whose install command is the one it prints', async () => {
    await writeManifest(root, {
      name: 'web-security',
      version: '1.2.0',
      description: 'Web app security review skills',
      skills: [
        { source: 'acme/web-security', skill: 'xss-review' },
        { source: 'other/shared-skills', skill: 'burp-notes', ref: 'v2' },
      ],
    });

    const printed = await runCreateTalking(root);

    // The account gh reports is the one the README installs from.
    const command = 'npx kitcrate add github:stub-user/web-security@v1.2.0';
    expect(printed).toContain(command);

    const readme = await publishedReadme();
    const top = readme.slice(0, readme.indexOf("## What's in it")).trimEnd();
    expect(top).toBe(
      [
        '# web-security',
        '',
        'Install this collection with one command:',
        '',
        '```sh',
        command,
        '```',
      ].join('\n')
    );
    // The manifest's own members, each naming the repository it is installed
    // from, plus the description and the release this README was written for.
    expect(readme).toContain('- `xss-review` from acme/web-security');
    expect(readme).toContain('- `burp-notes` from other/shared-skills');
    expect(readme).toContain('## About');
    expect(readme).toContain('Web app security review skills');
    expect(readme).toContain('Version 1.2.0, released as the v1.2.0 tag.');

    // The description is the repository's About, the issue's last line.
    expect(await ghInvocations()).toContain('-d Web app security review skills');
  });

  it('keeps a README the author already wrote and still publishes it', async () => {
    await writeFile(join(root, 'README.md'), '# my own readme\n', 'utf8');
    await writeManifest(root, {
      name: 'own-readme',
      version: '1.0.0',
      description: 'The author wrote the README',
      skills: [{ source: 'acme/web-security', skill: 'xss-review' }],
    });

    const printed = await runCreateTalking(root);

    expect(printed).toContain('Keeping the README');
    // It is published as it stands, never rewritten by kitcrate.
    expect(await publishedReadme()).toBe('# my own readme\n');
  });

  it('fails, naming the skill, when a "." member has no local folder', async () => {
    await writeManifest(root, {
      name: 'missing-member',
      version: '1.0.0',
      description: 'A member that is not there',
      skills: [
        { source: '.', skill: 'ghost' },
        { source: 'acme/web-security', skill: 'xss-review' },
      ],
    });

    const { code, stderr } = await runCreate(root);

    expect(code).toBe(1);
    expect(stderr).toContain('ghost');
    expect(stderr).toContain('SKILL.md');
    // Nothing was committed and nothing was published.
    const log = await git(['log', '--oneline'], root);
    expect(log.code).not.toBe(0);
    const remotes = await git(['remote'], root);
    expect(remotes.stdout.trim()).toBe('');
  });

  it('fails with the schema message on an invalid manifest', async () => {
    await writeManifest(root, {
      name: 'Not_A_Collection',
      version: '1.0.0',
      description: 'A name the schema refuses',
      skills: [{ source: 'acme/web-security', skill: 'xss-review' }],
    });

    const { code, stderr } = await runCreate(root);

    expect(code).toBe(1);
    expect(stderr).toContain('name must be lowercase, alphanumeric, with hyphens between segments');
  });

  it('fails with the schema message when the manifest lists no skills', async () => {
    await writeManifest(root, {
      name: 'empty-collection',
      version: '1.0.0',
      description: 'Nothing in it',
      skills: [],
    });

    const { code, stderr } = await runCreate(root);

    expect(code).toBe(1);
    expect(stderr).toContain('collection must list at least one skill');
    const remotes = await git(['remote'], root);
    expect(remotes.stdout.trim()).toBe('');
  });

  it('keeps credential files out of a manifest-driven publish', async () => {
    await writeFile(join(root, '.env'), 'TOKEN=secret\n', 'utf8');
    await writeManifest(root, {
      name: 'with-credentials',
      version: '1.0.0',
      description: 'A credential file sits beside the manifest',
      skills: [{ source: 'acme/web-security', skill: 'xss-review' }],
    });

    const { code } = await runCreate(root);

    expect(code).toBe(0);
    expect(await publishedFiles()).toEqual(['.gitignore', 'README.md', 'collection.json']);
  });

  it('still discovers skills when the directory holds no collection.json', async () => {
    await writeSkill(join(root, 'skills', 'alpha'), 'alpha', 'The alpha skill');
    // Reading the real lock file scans every agent's directory on the machine;
    // a skill this suite did not install therefore has no source to record.
    vi.spyOn(adapter, 'listInstalledSkills').mockResolvedValue([]);

    const { code, stdout } = await runCreate(root);

    expect(code).toBe(0);
    const result = JSON.parse(stdout) as {
      name: string;
      version: string;
      skills: Array<{ name: string; source: string }>;
    };
    // The directory name, normalized, is the collection; the version is the
    // one discovery writes.
    expect(result.version).toBe('0.1.0');
    expect(result.skills).toEqual([{ name: 'alpha', source: '.' }]);
    expect(await publishedFiles()).toEqual([
      '.gitignore',
      'README.md',
      'collection.json',
      'skills/alpha/SKILL.md',
    ]);
  });
});
