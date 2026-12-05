#!/usr/bin/env node
// Pull context out of pi session transcripts for this project.
//
//   node scripts/session-context.mjs list
//   node scripts/session-context.mjs prompts [ref]
//   node scripts/session-context.mjs grep <regex> [ref]
//   node scripts/session-context.mjs at <ref> <timestamp> [--minutes N]
//   node scripts/session-context.mjs tail [ref] [n]
//
// A `ref` is S1..Sn (sessions in start order, as in session-map.md), a pi
// session id prefix, or any substring of the session file name. Omit it to
// cover every session. Flags: --full (no truncation), --max N (chars, 200).

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const SESSION_ROOT = join(homedir(), '.pi', 'agent', 'sessions');
// pi names a session directory after the cwd: /home/me/proj -> --home-me-proj--
const defaultDir = () => {
  const cwd = process.cwd();
  return join(SESSION_ROOT, `-${cwd.split('/').join('-')}--`);
};
const DIR = process.env.KITCRATE_SESSION_DIR ?? defaultDir();

const args = process.argv.slice(2);
const VALUED = new Set(['--max', '--minutes']);
const flags = new Set(args.filter((a) => a.startsWith('--')));
// A flag's value is not a positional argument, even though it is a bare word.
const positional = [];
for (let i = 0; i < args.length; i += 1) {
  if (VALUED.has(args[i])) i += 1;
  else if (!args[i].startsWith('--')) positional.push(args[i]);
}
const flagValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : fallback;
};
const MAX = flagValue('--max', 200);
const full = flags.has('--full');

const flat = (text) => text.replace(/\s+/g, ' ').trim();
const cut = (text) => (full || text.length <= MAX ? text : `${text.slice(0, MAX)}…`);
const stamp = (iso) => (iso ?? '').replace('T', ' ').slice(0, 19);

function readSession(file) {
  const messages = [];
  for (const line of readFileSync(join(DIR, file), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry.type !== 'message') continue;
    const { role, content } = entry.message ?? {};
    if (role !== 'user' && role !== 'assistant') continue;
    const parts = Array.isArray(content) ? content : [];
    const text = flat(
      parts
        .filter((p) => p?.type === 'text')
        .map((p) => p.text ?? '')
        .join('\n')
    );
    if (!text) continue;
    messages.push({ ts: entry.timestamp, role, text });
  }
  const id = file.match(/_([0-9a-f-]{36})\.jsonl$/)?.[1] ?? file;
  return {
    file,
    id,
    start: messages[0]?.ts ?? '',
    end: messages.at(-1)?.ts ?? '',
    messages,
  };
}

const sessions = readdirSync(DIR)
  .filter((f) => f.endsWith('.jsonl'))
  .map(readSession)
  .sort((a, b) => a.start.localeCompare(b.start));

sessions.forEach((s, i) => {
  s.label = `S${i + 1}`;
});

function pick(ref) {
  if (!ref) return sessions;
  const byLabel = sessions.find((s) => s.label === ref.toUpperCase());
  if (byLabel) return [byLabel];
  const hits = sessions.filter((s) => s.id.startsWith(ref) || s.file.includes(ref));
  if (hits.length === 0) {
    console.error(`No session matches "${ref}". Known: ${sessions.map((s) => s.label).join(', ')}`);
    process.exit(1);
  }
  return hits;
}

// A grep hit is worth reading around the match, not from the start of a 4 KB message.
function snippet(text, re) {
  if (full || text.length <= MAX) return text;
  const hit = text.search(re);
  if (hit < -1) return cut(text);
  const start = Math.max(0, hit - Math.floor(MAX / 3));
  return `${start ? '…' : ''}${text.slice(start, start + MAX)}…`;
}

function print(session, msg, re) {
  const body = re ? snippet(msg.text, re) : cut(msg.text);
  console.log(`${session.label} [${stamp(msg.ts)}] ${msg.role === 'user' ? '>' : ' '} ${body}`);
}

const [command, first, ...rest] = positional;

switch (command) {
  case 'list':
    for (const s of sessions) {
      const prompts = s.messages.filter((m) => m.role === 'user').length;
      console.log(
        `${s.label}  ${s.id.slice(0, 8)}  ${stamp(s.start)} → ${stamp(s.end)}  ` +
          `${prompts} prompt(s), ${s.messages.length} msgs  ${s.file}`
      );
    }
    break;

  case 'prompts':
    for (const s of pick(first)) {
      console.log(`--- ${s.label} ${s.id.slice(0, 8)} ${stamp(s.start)} → ${stamp(s.end)}`);
      for (const m of s.messages) if (m.role === 'user') print(s, m);
    }
    break;

  case 'grep': {
    if (!first) {
      console.error('Usage: session-context.mjs grep <regex> [ref]');
      process.exit(1);
    }
    const re = new RegExp(first, 'i');
    let hits = 0;
    for (const s of pick(rest[0])) {
      for (const m of s.messages) {
        if (!re.test(m.text)) continue;
        hits += 1;
        print(s, m, re);
      }
    }
    console.error(`\n${hits} match(es) for /${first}/i`);
    break;
  }

  case 'at': {
    const session = pick(first).at(-1);
    // "13:21" means that time on the session's first day; a full stamp needs no help.
    const clockOnly = /^\d{1,2}:\d{2}$/.test(rest[0] ?? '');
    const when = clockOnly ? `${session.start.slice(0, 10)} ${rest[0]}` : (rest[0] ?? '');
    const target = Date.parse(when.replace(' ', 'T'));
    if (!first || Number.isNaN(target)) {
      console.error(
        'Usage: session-context.mjs at <ref> "<YYYY-MM-DD HH:MM | HH:MM>" [--minutes N]'
      );
      process.exit(1);
    }
    const span = flagValue('--minutes', 10) * 60_000;
    for (const m of session.messages) {
      const ts = Date.parse(m.ts);
      if (ts >= target - span && ts <= target + span) print(session, m);
    }
    break;
  }

  case 'tail': {
    const session = pick(first).at(-1);
    const n = Number(rest[0]) || 12;
    for (const m of session.messages.slice(-n)) print(session, m);
    break;
  }

  default:
    console.log(
      readFileSync(new URL(import.meta.url), 'utf8')
        .split('\n')
        .slice(1, 12)
        .join('\n')
        .replace(/\/\/ ?/g, '')
    );
    console.log(`\nTranscripts: ${DIR}`);
    console.log(sessions.map((s) => `${s.label}=${s.id.slice(0, 8)}`).join('  '));
}
