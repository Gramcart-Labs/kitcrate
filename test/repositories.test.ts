import { describe, it, expect } from 'vitest';
import {
  COLLECTION_TOPIC,
  parseOrganizationLogins,
  repositorySlug,
} from '../src/core/repositories.js';

describe('parseOrganizationLogins', () => {
  it('reads one login per line, in the order gh printed them', () => {
    expect(parseOrganizationLogins('acme\nother-org\n')).toEqual(['acme', 'other-org']);
  });

  it('reads an answer with no organizations as none', () => {
    // `gh --jq` answers with one login per line and a trailing newline, so an
    // empty answer is an empty line, which split leaves as an empty string.
    expect(parseOrganizationLogins('\n')).toEqual([]);
    expect(parseOrganizationLogins('')).toEqual([]);
  });

  it('trims the whitespace around a login', () => {
    expect(parseOrganizationLogins('  acme  \n')).toEqual(['acme']);
  });
});

describe('repositorySlug', () => {
  it('names the organization when there is one, because gh reads the slash as the owner', () => {
    expect(repositorySlug('acme', 'web-security')).toBe('acme/web-security');
  });

  it('names the repository alone when it belongs to the user’s own account, which gh resolves', () => {
    expect(repositorySlug(null, 'web-security')).toBe('web-security');
  });
});

describe('COLLECTION_TOPIC', () => {
  it('is the topic that marks a repository as a collection', () => {
    expect(COLLECTION_TOPIC).toBe('kitcrate-collection');
  });
});
