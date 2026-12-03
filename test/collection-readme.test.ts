import { describe, it, expect } from 'vitest';
import {
  collectionInstallCommand,
  collectionInstallSource,
  renderCollectionReadme,
  type ReadmeInput,
} from '../src/core/collection-readme.js';

/** A collection with a mix of members: its own skill, and two references. */
function input(overrides: Partial<ReadmeInput> = {}): ReadmeInput {
  return {
    name: 'web-security',
    description: 'Web app security review skills',
    version: '1.2.0',
    owner: 'acme',
    skills: [
      { skill: 'xss-review', source: 'acme/web-security' },
      { skill: 'own-skill', source: '.' },
      { skill: 'burp-notes', source: 'other/shared-skills' },
    ],
    ...overrides,
  };
}

describe('renderCollectionReadme', () => {
  it('puts the install command at the top, in a fenced block', () => {
    const readme = renderCollectionReadme(input());

    // Everything above the member list is the command, so a reader who stops
    // there still has the one thing that installs the collection.
    const top = readme.slice(0, readme.indexOf("## What's in it")).trimEnd();
    expect(top).toBe(
      [
        '# web-security',
        '',
        'Install this collection with one command:',
        '',
        '```sh',
        'npx kitcrate add github:acme/web-security@v1.2.0',
        '```',
      ].join('\n')
    );
  });

  it('installs the release the tag names, not whatever the branch holds', () => {
    const readme = renderCollectionReadme(input({ version: '0.1.0' }));

    expect(readme).toContain('npx kitcrate add github:acme/web-security@v0.1.0');
    expect(readme).toContain('npx kitcrate add github:acme/web-security@v0.1.0 --global');
    expect(readme).toContain('Version 0.1.0, released as the v0.1.0 tag.');
  });

  it('names every skill and where it comes from', () => {
    const readme = renderCollectionReadme(input());

    expect(readme).toContain("## What's in it");
    expect(readme).toContain('- `xss-review` from acme/web-security');
    expect(readme).toContain('- `own-skill` from this collection');
    expect(readme).toContain('- `burp-notes` from other/shared-skills');
    // A member installed from its own repository is not served by this one.
    expect(readme).toContain('A member from another repository is installed from that repository');
  });

  it('says nothing about other repositories when every member is its own', () => {
    const readme = renderCollectionReadme(input({ skills: [{ skill: 'own-skill', source: '.' }] }));

    expect(readme).toContain('- `own-skill` from this collection');
    expect(readme).not.toContain('installed from that repository');
  });

  it('carries the description, in its own section', () => {
    const readme = renderCollectionReadme(
      input({ description: 'Review a web app for the classics' })
    );

    expect(readme).toContain('## About');
    expect(readme).toContain('Review a web app for the classics');
  });

  it('explains the project and global scopes', () => {
    const readme = renderCollectionReadme(input());

    expect(readme).toContain('## Installing');
    expect(readme).toContain('.agents/skills');
    expect(readme).toContain('~/.agents/skills');
    // No placeholder that a reader cannot paste.
    expect(readme).not.toContain('<user>');
  });

  it('falls back to the bare repository name when the owner is unknown', () => {
    // `gh` could not name the account, so there is no owner to install from.
    // The bare name is one `gh` resolves to the authenticated user.
    const readme = renderCollectionReadme(input({ owner: null }));

    expect(readme).toContain('npx kitcrate add github:web-security@v1.2.0');
    expect(readme).not.toContain('<user>');
    expect(readme).not.toContain('github.com/web-security');
  });

  it('ends with a trailing newline', () => {
    const readme = renderCollectionReadme(input());

    expect(readme.endsWith('\n')).toBe(true);
    expect(readme.endsWith('\n\n')).toBe(false);
  });
});

describe('collectionInstallSource', () => {
  it('names the organization that owns the repository', () => {
    expect(collectionInstallSource('acme', 'web-security')).toBe('github:acme/web-security');
  });

  it('names the repository alone when it belongs to the user’s own account and gh cannot say whose', () => {
    expect(collectionInstallSource(null, 'web-security')).toBe('github:web-security');
  });
});

describe('collectionInstallCommand', () => {
  it('is the same command the README prints at the top', () => {
    const target = input();

    expect(collectionInstallCommand(target)).toBe(
      'npx kitcrate add github:acme/web-security@v1.2.0'
    );
    expect(renderCollectionReadme(target).split('\n')).toContain(collectionInstallCommand(target));
  });
});
