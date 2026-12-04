import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheDirectory, cachedJson, forgetCache } from '../src/core/disk-cache.js';

describe('cachedJson', () => {
  let cacheHome: string;
  let data: string;
  let originalCacheHome: string | undefined;
  let originalNoCache: string | undefined;
  let originalTtl: string | undefined;

  beforeEach(async () => {
    cacheHome = await mkdtemp(join(tmpdir(), 'kitcrate-cache-'));
    data = join(cacheHome, 'input.txt');
    await writeFile(data, 'one', 'utf8');

    originalCacheHome = process.env['XDG_CACHE_HOME'];
    originalNoCache = process.env['KITCRATE_NO_CACHE'];
    originalTtl = process.env['KITCRATE_CACHE_TTL_MS'];
    process.env['XDG_CACHE_HOME'] = cacheHome;
    delete process.env['KITCRATE_NO_CACHE'];
    delete process.env['KITCRATE_CACHE_TTL_MS'];
  });

  afterEach(async () => {
    restore('XDG_CACHE_HOME', originalCacheHome);
    restore('KITCRATE_NO_CACHE', originalNoCache);
    restore('KITCRATE_CACHE_TTL_MS', originalTtl);
    await rm(cacheHome, { recursive: true, force: true });
  });

  function restore(name: string, value: string | undefined): void {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }

  /** A fingerprint that reports the file's contents, so a change is visible. */
  const fingerprintOf = (path: string) => async (): Promise<string> => {
    const { readFile } = await import('node:fs/promises');
    return readFile(path, 'utf8');
  };

  it('calls load once and answers from the cache the second time', async () => {
    const load = vi.fn(async () => ({ skills: ['alpha'] }));

    const first = await cachedJson({ key: 'k', fingerprint: fingerprintOf(data), load });
    const second = await cachedJson({ key: 'k', fingerprint: fingerprintOf(data), load });

    expect(first).toEqual({ skills: ['alpha'] });
    expect(second).toEqual({ skills: ['alpha'] });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('loads again when the fingerprint changes', async () => {
    const load = vi.fn(async () => ['a']);
    await cachedJson({ key: 'k', fingerprint: fingerprintOf(data), load });

    // The input changed, so the cached answer no longer describes it.
    await writeFile(data, 'two', 'utf8');
    await cachedJson({ key: 'k', fingerprint: fingerprintOf(data), load });

    expect(load).toHaveBeenCalledTimes(2);
  });

  it('loads again once the lifetime has passed, even with the same fingerprint', async () => {
    const load = vi.fn(async () => ['a']);
    const options = { key: 'k', fingerprint: fingerprintOf(data), load, ttlMs: 0 };

    await cachedJson(options);
    await cachedJson(options);

    expect(load).toHaveBeenCalledTimes(2);
  });

  it('treats a corrupt cache file as absent rather than failing', async () => {
    const load = vi.fn(async () => ['recovered']);
    await cachedJson({ key: 'k', fingerprint: fingerprintOf(data), load });

    const file = join(cacheDirectory(), 'k.json');
    await writeFile(file, 'not json at all', 'utf8');

    const answer = await cachedJson({ key: 'k', fingerprint: fingerprintOf(data), load });

    expect(answer).toEqual(['recovered']);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('never runs load twice for a broken fingerprint: it answers fresh instead', async () => {
    const load = vi.fn(async () => ['fresh']);
    const broken = async (): Promise<string> => {
      throw new Error('cannot read the inputs');
    };

    const answer = await cachedJson({ key: 'k', fingerprint: broken, load });

    expect(answer).toEqual(['fresh']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('skips the cache entirely when KITCRATE_NO_CACHE is set', async () => {
    process.env['KITCRATE_NO_CACHE'] = '1';
    const load = vi.fn(async () => ['a']);

    await cachedJson({ key: 'k', fingerprint: fingerprintOf(data), load });
    await cachedJson({ key: 'k', fingerprint: fingerprintOf(data), load });

    expect(load).toHaveBeenCalledTimes(2);
  });

  it('forgets one entry on request', async () => {
    const load = vi.fn(async () => ['a']);
    await cachedJson({ key: 'k', fingerprint: fingerprintOf(data), load });

    await forgetCache('k');
    await cachedJson({ key: 'k', fingerprint: fingerprintOf(data), load });

    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps different keys apart', async () => {
    const loadA = vi.fn(async () => ['a']);
    const loadB = vi.fn(async () => ['b']);

    expect(await cachedJson({ key: 'a', fingerprint: fingerprintOf(data), load: loadA })).toEqual([
      'a',
    ]);
    expect(await cachedJson({ key: 'b', fingerprint: fingerprintOf(data), load: loadB })).toEqual([
      'b',
    ]);
    expect(await cachedJson({ key: 'a', fingerprint: fingerprintOf(data), load: loadA })).toEqual([
      'a',
    ]);
    expect(loadA).toHaveBeenCalledTimes(1);
    expect(loadB).toHaveBeenCalledTimes(1);
  });
});
