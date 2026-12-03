import { describe, it, expect } from 'vitest';
import { chooseRemoteName } from '../src/core/remote.js';

describe('chooseRemoteName', () => {
  it('prefers origin when the repository has no remote', () => {
    expect(chooseRemoteName([])).toBe('origin');
  });

  it('prefers origin when other remotes are taken', () => {
    expect(chooseRemoteName(['upstream'])).toBe('origin');
  });

  it('falls back to github when origin is taken', () => {
    expect(chooseRemoteName(['origin'])).toBe('github');
  });

  it('falls back to github when origin is taken alongside other remotes', () => {
    expect(chooseRemoteName(['origin', 'upstream'])).toBe('github');
  });

  it('generates a free name when both preferences are taken', () => {
    // `gh` accepts any unused name, so a repository that already has `origin`
    // and `github` can still publish; it must not be refused.
    expect(chooseRemoteName(['origin', 'github'])).toBe('kitcrate');
  });

  it('keeps generating a free name when the first generated one is taken too', () => {
    expect(chooseRemoteName(['origin', 'github', 'kitcrate'])).toBe('kitcrate-2');
    expect(chooseRemoteName(['origin', 'github', 'kitcrate', 'kitcrate-2'])).toBe('kitcrate-3');
  });

  it('skips over an author remote that happens to sit in the numbered series', () => {
    expect(chooseRemoteName(['origin', 'github', 'kitcrate-2'])).toBe('kitcrate');
    expect(chooseRemoteName(['origin', 'github', 'kitcrate', 'kitcrate-2', 'kitcrate-3'])).toBe(
      'kitcrate-4'
    );
  });

  it('never returns a name that is already taken', () => {
    const taken = ['origin', 'github', 'kitcrate', 'kitcrate-2', 'kitcrate-3', 'upstream'];
    expect(taken).not.toContain(chooseRemoteName(taken));
  });
});
