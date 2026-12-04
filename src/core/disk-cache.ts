import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** The cache format. A payload written by another version is ignored, not read. */
const CACHE_VERSION = 1;

/**
 * How long a cached answer is trusted even when nothing appears to have changed.
 *
 * The fingerprint, not this, is the guard that matters: adding or removing a
 * skill changes it and invalidates immediately. The lifetime only bounds how
 * long an edit that touches no directory (a rewritten `SKILL.md`) can go
 * unnoticed, and while it is short the slow path returns every few minutes —
 * which reads as the command being randomly slow. An hour keeps that rare while
 * still refreshing on its own.
 */
export const DEFAULT_TTL_MS = 60 * 60 * 1000;

/** What a cached payload looks like on disk. */
interface CacheEnvelope {
  readonly version: number;
  /** A cheap description of the inputs; a different value means the payload is stale. */
  readonly fingerprint: string;
  readonly createdAt: number;
  readonly data: unknown;
}

/** Where kitcrate keeps cached answers: XDG cache, else `~/.cache`. */
export function cacheDirectory(): string {
  const base = process.env['XDG_CACHE_HOME'] ?? join(homedir(), '.cache');
  return join(base, 'kitcrate');
}

/** The file one key caches to. Anything but a safe file-name character becomes a dash. */
function cacheFile(key: string): string {
  return join(cacheDirectory(), `${key.replace(/[^a-z0-9._-]/gi, '-')}.json`);
}

/** True when caching is switched off, or turned off for this run. */
function cacheDisabled(): boolean {
  const flag = process.env['KITCRATE_NO_CACHE'];
  return flag !== undefined && flag !== '' && flag !== '0';
}

/** The lifetime of a cached answer, from `KITCRATE_CACHE_TTL_MS` when set. */
export function cacheTtlMs(): number {
  const raw = process.env['KITCRATE_CACHE_TTL_MS'];
  if (raw === undefined) return DEFAULT_TTL_MS;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_TTL_MS;
}

/** What a cached call needs. */
export interface CachedJsonOptions<T> {
  /** Names the cache file. Two different keys never share an entry. */
  readonly key: string;
  /**
   * A cheap description of everything the payload depends on — usually file and
   * directory modification times. A different value discards the payload, so the
   * cache can never answer for inputs that have changed.
   */
  readonly fingerprint: () => Promise<string>;
  /** The expensive work, run only when there is no usable cached answer. */
  readonly load: () => Promise<T>;
  /** How long an answer is trusted regardless. Defaults to {@link cacheTtlMs}. */
  readonly ttlMs?: number;
}

/**
 * Run `load`, or answer from the cache when the same inputs were seen recently.
 *
 * Caching here is worth it because one call dominates everything: listing the
 * global skill scope takes minutes on a machine with a few hundred skills,
 * because the `skills` package hashes every skill once per agent that holds it.
 *
 * Two things bound the risk of a stale answer: the fingerprint, which changes
 * whenever anything the answer depends on changes, and a lifetime, which
 * refreshes even when no change was detected. A cache that cannot be read, does
 * not parse, or was written by another version is treated as absent — the cache
 * is never a reason for a command to fail.
 */
export async function cachedJson<T>(options: CachedJsonOptions<T>): Promise<T> {
  if (cacheDisabled()) return options.load();

  const ttl = options.ttlMs ?? cacheTtlMs();

  let fingerprint: string;
  try {
    fingerprint = await options.fingerprint();
  } catch {
    // A fingerprint that cannot be computed means the inputs cannot be trusted
    // to be unchanged, so answer fresh.
    return options.load();
  }

  const cached = await readCache<T>(options.key, fingerprint, ttl);
  if (cached !== null) return cached;

  const data = await options.load();
  await writeCache(options.key, fingerprint, data);
  return data;
}

/** The cached payload, or null when it is absent, stale, or unusable. */
async function readCache<T>(key: string, fingerprint: string, ttlMs: number): Promise<T | null> {
  let raw: string;
  try {
    raw = await readFile(cacheFile(key), 'utf8');
  } catch {
    return null;
  }

  let envelope: CacheEnvelope;
  try {
    envelope = JSON.parse(raw) as CacheEnvelope;
  } catch {
    return null;
  }

  if (envelope.version !== CACHE_VERSION) return null;
  if (envelope.fingerprint !== fingerprint) return null;
  if (!Number.isFinite(envelope.createdAt)) return null;
  if (Date.now() - envelope.createdAt > ttlMs) return null;

  return envelope.data as T;
}

/** Store the payload, best effort: a cache that cannot be written is not an error. */
async function writeCache(key: string, fingerprint: string, data: unknown): Promise<void> {
  const path = cacheFile(key);
  const envelope: CacheEnvelope = {
    version: CACHE_VERSION,
    fingerprint,
    createdAt: Date.now(),
    data,
  };

  const temporary = `${path}.${process.pid}.tmp`;
  try {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(temporary, `${JSON.stringify(envelope)}\n`, 'utf8');
    await rename(temporary, path);
  } catch {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}

/** Remove one cached answer. Used by tests and by anything that must force a fresh read. */
export async function forgetCache(key: string): Promise<void> {
  await rm(cacheFile(key), { force: true }).catch(() => undefined);
}
