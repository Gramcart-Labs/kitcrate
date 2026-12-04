/**
 * Check the relative links and anchors in the docs.
 *
 * Mintlify validates the site - parse errors, docs.json, the strict build - but
 * it does not check a relative markdown link from one page to another, and a
 * broken one only shows up when a reader clicks it. This is the missing half, so
 * a pull request that moves or renames a page fails here instead of shipping a
 * dead link.
 *
 * Usage: node scripts/check-doc-links.mjs [docs directory]
 * Exits 1 when a link or anchor does not resolve.
 */
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

const docsRoot = resolve(process.argv[2] ?? 'docs');

/** Every markdown file under a directory, recursively. */
async function markdownFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const found = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...(await markdownFiles(path)));
      continue;
    }
    if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) found.push(path);
  }
  return found.sort();
}

/** The heading anchors a page offers, in the slug form both renderers use. */
function anchorsOf(text) {
  const anchors = new Set();
  for (const line of text.split('\n')) {
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading?.[1] === undefined) continue;
    const slug = heading[1]
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .replace(/\s+/g, '-');
    anchors.add(slug);
  }
  return anchors;
}

/**
 * The inline links in a page: [text](target), images excluded.
 *
 * Code is dropped first. A documented regex such as
 * `^[a-z0-9]([-a-z0-9]*[a-z0-9])?$` reads as a link otherwise, and a fenced
 * block full of shell has the same shape.
 */
function linksOf(text) {
  const prose = text
    .replace(/^```[\s\S]*?^```$/gm, '')
    .replace(/`[^`\n]*`/g, '');

  const links = [];
  const pattern = /(?<!!)\[[^\]]*\]\(([^)\s]+)\)/g;
  let match;
  while ((match = pattern.exec(prose)) !== null) {
    if (match[1] !== undefined) links.push(match[1]);
  }
  return links;
}

const files = await markdownFiles(docsRoot);
const contents = new Map();
for (const file of files) contents.set(file, await readFile(file, 'utf8'));

const problems = [];
for (const [file, text] of contents) {
  for (const link of linksOf(text)) {
    // Only a relative link into the docs is ours to check. An absolute URL, a
    // mailto, or a root-absolute site path is someone else's to answer for.
    if (/^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith('#') || link.startsWith('/')) {
      continue;
    }

    const [target, fragment] = link.split('#');
    const path = resolve(dirname(file), target ?? '');

    if (!contents.has(path)) {
      problems.push(`${relative(process.cwd(), file)}: ${link} does not resolve`);
      continue;
    }

    if (fragment !== undefined && fragment !== '') {
      const anchors = anchorsOf(contents.get(path) ?? '');
      if (!anchors.has(fragment)) {
        problems.push(`${relative(process.cwd(), file)}: ${link} has no such heading`);
      }
    }
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`  x ${problem}`);
  console.error(`\n${problems.length} broken doc link(s).`);
  process.exit(1);
}

console.log(`Checked ${files.length} doc pages: every relative link and anchor resolves.`);
