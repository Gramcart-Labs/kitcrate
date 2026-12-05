# Session reference map

An index of every past agent session for this project, so context can be pulled
instead of re-derived. Transcripts live outside the repository, in pi's session
directory for `/home/matthew/kitcrate`:

```
~/.pi/agent/sessions/--home-matthew-kitcrate--/
```

Each row below is one `.jsonl` transcript. `S1`…`S6` are the ids this map uses,
in start order — the same ids `scripts/session-context.mjs` prints.

## Pulling context

```bash
node scripts/session-context.mjs list                 # every session, one line each
node scripts/session-context.mjs prompts S1           # the prompts, with timestamps
node scripts/session-context.mjs grep "keychain" S1   # full text, centred on the match
node scripts/session-context.mjs at S1 "2026-11-27 06:08" --minutes 5
node scripts/session-context.mjs tail S1 20           # where it left off
```

A `ref` is `S1`…`Sn`, a session id prefix (`01a215f3`), or any part of the file
name. Omit it to cover every session. `--full` removes truncation, `--max N`
sets it (default 200 characters). To read a transcript as a conversation rather
than grepping it: `pi --export <file>` writes HTML, `pi --session <id>` reopens it.

The two documents that carry state across sessions are `progress.md` (what was
built, with evidence) and `session-handoff.md` (the objective in flight). This
map says _where_ in the transcripts a subject was decided; those say _what_ was
decided.

## Sessions

| id  | transcript          | span                                | prompts | what it was                                                                                                       |
| --- | ------------------- | ----------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| S1  | `01a215f3` · 12 MB  | 2026-11-26 03:43 → 2026-12-05 06:56 | 164     | The build. Bootstrap → 0.1.5 → Mintlify attempt and revert. Resumed across nine days; every version was cut here. |
| S2  | `01a21cba` · 311 KB | 2026-11-27 11:19 → 11:23            | 2       | Read-only audit of the checkout; found `skills` was installed from `file:../skills-cli`.                          |
| S3  | `01a229c3` · 132 KB | 2026-11-30 00:04                    | 1       | Dead session: a "hi" with no reply. Nothing to recover.                                                           |
| S4  | `01a2325b` · 1.2 MB | 2026-12-01 16:06 → 18:14            | 8       | First Mintlify docs site through the MCP; index page; the "starter kit" header bug.                               |
| S5  | `01a23bfc` · 314 KB | 2026-12-03 13:00 → 14:28            | 8       | PR triage: #3 org publishing, #5 login, #7 keychain; merges without pushing; remote-name bug.                     |
| S6  | `01a244fe` · 227 KB | 2026-12-05 06:58 →                  | 3       | This map and its helper, then the live docs site brought in line with 0.1.5/0.1.6.                               |

Everything after 2026-12-03 in S1 is the continuation of the same long session —
so S5's work is also visible inside S1, from the other side.

## S1 — the build session (`01a215f3`)

Jump with `at S1 "<timestamp>"`; the grep term is what to search for.

| from        | subject                                                                                                                                                                                                        | anchors                                                                      |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 11-26 03:43 | Bootstrap: `AGENTS.md`, harness-creator, the Notion note "skills cli - Context and Architecture", first implementation on pnpm                                                                                 | `harness`, `Notion`, `pnpm`                                                  |
| 11-26 22:59 | `create` explained; SKILL.md folders under `.agents/skills`; `.env.example` kept and `.env` excluded; secrets never block a publish; name normalization; empty picker ticks; the `origin` remote bug           | `SKILL.md`, `env.example`, `normalizeCollectionName`, `Unable to add remote` |
| 11-27 06:07 | The stale `v0.1.0` tag refused a retry; `--help` must not be an argument; `list` redesigned (collection → skills → agents), spinner, colour, original source in the manifest                                   | `already exists at`, `spinner`, `Source:`                                    |
| 11-27 10:43 | Command review; how a collection is updated; `publish` designed (feat-021); `skills` sourced from npm instead of `../skills-cli`; repository pushed as `kitcrate`                                              | `feat-021`, `file:../skills-cli`, `gh repo create`                           |
| 11-27 16:25 | README, flipping the repo public, badges, the npm release flow, the `git`/`gh` preflight (feat-022), 0.1.2                                                                                                     | `init.sh`, `npm publish`, `COMMAND_TOOLS`                                    |
| 11-30 00:09 | `docs/` guides; the Notion page; `skills.sh/topic/design` bundled as a collection; what `validate` actually does; repointed to `Gramcart-Labs`                                                                 | `docs/`, `skills.sh`, `validate`                                             |
| 11-30 23:07 | feat-024 create-from-manifest, feat-025 picker search, feat-026 scoped reads; 0.1.3; Notion changelog                                                                                                          | `feat-024`, `filterOptions`, `NPM_TOKEN`                                     |
| 12-03 13:21 | Remote naming fixed (feat-017); PRs validated and merged; the PR #7 "conflict" that was not one; 0.1.4                                                                                                         | `chooseRemoteName`, `MERGEABLE`, `0.1.4`                                     |
| 12-04 16:17 | Issues #10–#13: cache lifetime, publish progress text, feat-033 listing, feat-034 global fallback; the whole-run performance pass; the 150 s global scan traced to `skills`; the shipped Agent Skill; full e2e | `feat-033`, `POSTINSTALL`, `150`, `KITCRATE_NO_SELF_SKILL`                   |
| 12-04 22:35 | Latest issues; changelog rewrite; Mintlify docs-as-code attempted and abandoned as unsustainable                                                                                                               | `Mintlify`, `docs.json`, `not sustainable`                                   |
| 12-05 06:41 | reflect → harness rules for checks that passed while the artifact was wrong; Mintlify tooling reverted; Notion pages updated by calling the MCP endpoint over JSON-RPC                                         | `revert`, `JSON-RPC`, `Notion`                                               |

## S2 — the audit (`01a21cba`)

Full review at 11:19: what kitcrate is, `init.sh` green at 153 tests, clean tree,
and one tracking mismatch in `feature_list.json`. The prompt that followed —
"does it not use the skills cli via npm?" — surfaced `"skills": "file:../skills-cli"`,
which S1 fixed later that day. Read this session for the pre-npm dependency state.

## S4 — the first Mintlify site (`01a2325b`)

Created the docs site through the Mintlify MCP, added content to the index,
and chased the header showing "Mintlify Starter Kit". Superseded: the site
tooling was reverted on 12-05 (`53bd039`), so treat anything here as history,
not instructions. The guides themselves survived in `docs/`.

## S5 — PR triage (`01a23bfc`)

Reviewed the PRs addressing every open issue except #6, explained PR #5, merged
to `main` without pushing, then corrected itself twice: there was no PR conflict
(the branch simply was not in main), and the login _was_ stored but reported as
not logged in. Ends on "explain number 2". Good source for the merge reasoning
behind feat-027…029 and for the login bugs found right after.

## Where each release was cut

| version     | session | date          | carried                                                         |
| ----------- | ------- | ------------- | --------------------------------------------------------------- |
| 0.1.0–0.1.2 | S1      | 11-26 → 11-27 | first publish; `create`, picker, list, scope, preflight         |
| 0.1.3       | S1      | 12-01         | feat-024/025/026                                                |
| 0.1.4       | S1 + S5 | 12-03         | feat-027/028/029/030, generated remote name, keychain fallback  |
| 0.1.5       | S1      | 12-04         | feat-031/032/033/034 and the performance pass                   |
| 0.1.6       | —       | unreleased    | `--version`, the self-installing skill, the docs-tooling revert |

## Facts worth recalling without a search

- The token store file is `credentials.json` holding `{"token": "..."}` — not a
  bare string. Two separate checks failed on that.
- The device flow's browser approval has never been completed by an agent; it
  needs a human. Everything either side of it is tested.
- The 145–170 s global listing is inside the `skills` package (issue #9), not
  kitcrate; `src/core/disk-cache.ts` only decides how often it is paid.
- The Mintlify *tooling* was reverted (feat-035, `abea3df` → `53bd039`), but the
  **deployment is live**: `kitcrate.mintlify.app` builds from `gramcart-labs/kitcrate`
  `main` with `docs/` as its content directory. `docs/docs.json` is that site's
  config, and publishing through the Admin MCP commits to `main` itself. The
  Docs section of `AGENTS.md` carries the read/`forEdit` trap and the gateway
  workaround.
- On this machine pi's MCP gateway cannot connect to the Mintlify server (OAuth
  token read from the OS keychain fails); the refreshed token in
  `~/.pi/agent/mcp-auth.json` works when the endpoint is called directly.
- The shipped Agent Skill and `--version` are on `main` with commits and
  `progress.md` evidence, but no entry in `feature_list.json` — that file stops
  at feat-034.
- Two artifacts were never pushed anywhere: the Notion page's old repo name and
  the design bundle at `/tmp/design-collection`.

## Keeping this map current

At the end of a session, add its row to the table above with the span, the
prompt count and one line on what it did, plus a short section when it has
decisions worth finding. Get the numbers from
`node scripts/session-context.mjs list`.
