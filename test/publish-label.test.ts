import { describe, expect, it } from 'vitest';
import { findingMessage } from '../src/commands/publish.js';

describe('publish progress label', () => {
  it('names the collection that was asked for', () => {
    expect(findingMessage('design')).toBe('Finding design');
  });

  it('says what it is doing when no collection was named', () => {
    expect(findingMessage(undefined)).toBe('Finding collections to publish');
  });

  it('sets the name apart only when colour is available', () => {
    // styleText is a no-op off a terminal, so piped output stays plain.
    expect(findingMessage('design')).not.toContain('\x1b[');
  });
});
