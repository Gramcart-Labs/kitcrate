import { describe, expect, it } from 'vitest';
import { filterOptions } from '../src/commands/pick-skills.js';
import type { PickOption } from '../src/commands/pick-skills.js';

const OPTIONS: readonly PickOption[] = [
  { value: 'a', label: 'alpha' },
  { value: 'b', label: 'beta' },
  { value: 'c', label: 'canvas-design' },
  { value: 'd', label: 'frontend-design' },
  { value: 'e', label: 'design-systems' },
];

describe('filterOptions', () => {
  it('keeps every row when the query is empty', () => {
    expect(filterOptions(OPTIONS, '')).toEqual(OPTIONS);
  });

  it('treats a whitespace-only query as empty', () => {
    expect(filterOptions(OPTIONS, '   ')).toEqual(OPTIONS);
  });

  it('matches case-insensitively wherever the query lands', () => {
    // "des" is in "canvas-design", "frontend-design", and "design-systems".
    expect(filterOptions(OPTIONS, 'DES').map((o) => o.value)).toEqual(['c', 'd', 'e']);
  });

  it('matches a substring in the middle of a name', () => {
    expect(filterOptions(OPTIONS, 'vas').map((o) => o.value)).toEqual(['c']);
  });

  it('returns nothing for a query that matches no name', () => {
    expect(filterOptions(OPTIONS, 'zzz')).toEqual([]);
  });

  it('preserves order of the original options', () => {
    const result = filterOptions(OPTIONS, 'design');
    expect(result.map((o) => o.label)).toEqual([
      'canvas-design',
      'frontend-design',
      'design-systems',
    ]);
  });
});
