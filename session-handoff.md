# Session Handoff

## Current Objective

- Goal: `kitcrate create` publishes successfully into a repository that already has remotes, and a failed publish can be retried
- Current status: Both implemented and verified. All 17 features complete.
- Branch / commit: main (`99c6cd4` is the tip; the working tree is clean)

## Completed This Session

- [x] Every command answers `--help` and `-h` with its own usage, handled in one place in `src/cli.ts` so no command can treat the flag as an argument
- [x] Recorded feat-018: `kitcrate validate` warns on a collection whose skill source is `.`, which is what `kitcrate create` writes

- [x] Fixed the release-tag guard, which stopped a publish when the collection content changed between runs
- [x] feat-017 Publish under a free remote name: `src/core/remote.ts` holds the policy, `listRemotes` and `resolveTagCommit` sit in `src/git/index.ts`, and `create.ts` passes `--remote` to `gh`
- [x] The commit is skipped when the index already matches HEAD, so a failed publish can be retried
- [x] The `v0.1.0` tag is checked instead of discarded: tolerated at HEAD, moved when it points at an earlier kitcrate commit, refused when kitcrate did not make it
- [x] `git init` is checked instead of assumed
- [x] Step comments in create.ts follow AGENTS.md's 11-step flow
- [x] Committed the failing repro first (`8c52566`), then the fix (`e9d350d`), then the docs (`99c6cd4`)

- [x] Loaded the `poteto-mode` skill and its Feature playbook; wrote the throughput checkpoint in `todo.md`
- [x] Confirmed upstream `skills` already implements both scopes: `scope: 'global'` installs to `$HOME/.agents/skills`, `scope: 'project'` to `<cwd>/.agents/skills`. Verified by running a real global install against a sandboxed `HOME`.
- [x] Delegated the implementation to a subagent with worktree isolation (feature model: sonnet)
- [x] Recovered the delegate's work: it did not commit, so the files were copied back into the main checkout and reviewed there
- [x] feat-016 Install scope: `src/core/scope.ts` owns the `InstallScope` type, the `project` default, and the scope directory
- [x] `CollectionLockEntrySchema.scope` defaults to `project`, so a lockfile written before this change still loads. An older kitcrate reading a newer lockfile drops the unknown key.
- [x] `add` prompts with clack's `select` on a real TTY, takes `global` from `--global`, and takes `project` under `--yes`, `--json`, or no TTY
- [x] `install`, `update`, and `remove` pass `entry.scope` to the `skills` API; `removeCollectionSkills` takes a scope
- [x] `list` reports each collection's scope, as a line and in `--json`
- [x] Fixed the preexisting check: it counted skills from both scopes, so a global add after a project add marked every member preexisting and installed nothing while reporting success
- [x] Fixed `install.ts` for the same reason: a global collection looked already restored when the skill sat in the project scope
- [x] Fixed three local-source bugs in `src/core/resolve.ts` found while testing: a directory source threw EISDIR, `file://` URLs became a GitHub shorthand URL, and a local path pinned an empty commit the schema rejected
- [x] Fixed the installed-skill counts in `add` and `install`, which counted one entry per agent and so read "Installed 77 skill(s)" for a single skill
- [x] Updated AGENTS.md, feature_list.json, progress.md, and this handoff

## Verification Evidence

| Check | Command | Result | Notes |
|---|---|---|---|
| Type check | `pnpm typecheck` | pass | strict, no `any`, both configs |
| Lint | `pnpm lint` | pass | prettier clean |
| Tests | `pnpm test` | pass | 113/113 across 10 files |
| Help | `kitcrate <command> --help` and `-h` for all seven commands | pass | each prints its own usage and exits 0, and the command itself does not run |
| Build | `pnpm build` | pass | |
| Project scope | pty harness in `/tmp/pty_drive.py` | pass | prompt rendered both options; Enter put the skill in `<project>/.agents/skills`, the home directory untouched |
| Global scope | pty harness | pass | Down then Enter put the skill in `$HOME/.agents/skills`, the project directory untouched |
| Scope recorded | lockfile after a global add | pass | `scope: "global"`, and `list` shows it |
| Remove follows the scope | `kitcrate remove --yes` on a global collection | pass | removed from the home, the project left alone |
| Install follows the scope | skill deleted by hand, then `kitcrate install --yes` | pass | restored into the home, the project left alone |
| Counts | `add` output | pass | "Installed 1 skill(s)", not one per agent |
| Remote conflict | real CLI over a repo with an existing `origin` | pass | published to `github`, `origin` left on its original URL, exit 0 |
| Retry | real CLI, first publish fails then succeeds | pass | exit 0, the collection published from the commit the failed run left |
| Retry with untracked files | real CLI, a README present | pass | exit 0; git's other wording for an empty commit no longer matters |
| No free remote | real CLI with `origin` and `github` taken | pass | refused before the commit, the branch had no commits afterwards |
| Stale tag from kitcrate | real CLI, an earlier create run left `v0.1.0` behind, then the collection changed | pass | the tag moved to the new commit and the publish went through |
| Stale tag not kitcrate's | real CLI with `v0.1.0` on the author's own commit | pass | refused before a remote was added, the tag left where it was |

## Files Changed

- `src/core/remote.ts` (new)
- `src/commands/create.ts`
- `src/git/index.ts`
- `test/remote.test.ts` (new)
- `test/create.test.ts`
- `src/core/scope.ts` (new)
- `src/core/lockfile.ts`, `src/core/options.ts`, `src/core/resolve.ts`
- `src/commands/{add,install,update,remove,list}.ts`
- `src/skills/index.ts`
- `src/cli.ts`
- `test/add.test.ts` (new)
- `test/lockfile.test.ts`, `test/create.test.ts`
- `AGENTS.md`, `feature_list.json`, `progress.md`, `session-handoff.md`

## Decisions Made

- The scope is a per-collection field, not a per-lockfile one. `kitcrate-lock.json` stays in the project; a global collection is still recorded in the project that asked for it.
- The prompt is skipped under `--yes`, `--json`, and any non-TTY run, where the scope is `project`. That keeps existing scripts working and matches what `add` did before.
- `--global` lives on the shared `CommandOptions`; only `add` reads it, because the other commands have no scope to choose.
- A skill counts as already present only at the scope the command operates on. The same skill can sit in both scopes at once.
- `file://` is a **git** source, matching upstream: the `skills` package clones those URLs. kitcrate clones them too, because resolving the working tree while installing the clone would compare two different trees.
- The lockfile's `commit` may now be empty, because a local directory that is not a git repository has no commit to pin. `manifestHash` remains the integrity check.
- The scope directory in `src/core/scope.ts` is display-only. The install always goes through the `skills` API, so if upstream moves the path only the hint goes stale.

## Blockers / Risks

- None.
- `kitcrate create` now adds a second remote when `origin` is taken. The existing remote is left untouched, so a later bare `git push` still goes to `origin`, not to the new collection repository.

## Next Session Startup

1. Read `AGENTS.md`.
2. Read `feature_list.json` and `progress.md`.
3. Review this handoff.
4. Run `./init.sh` before editing.

## Recommended Next Step

- feat-018: `kitcrate validate` on a collection kitcrate created warns "Could not resolve source '.'". The resolver does not accept a bare `.` as a local path the way the `skills` package does, and a skill source has to resolve relative to the collection.json's own directory rather than the working directory. The warning does not fail the check, but it is noise on every collection kitcrate creates.

- `update` still has no integration coverage, at either scope. `test/add.test.ts` drives `add`, `install`, and `remove` against a local git repository with a sandboxed `HOME`; `update` is the obvious next gap.
- Consider the "copy skills into the repo" mode for `create`, which AGENTS.md lists in the publish flow but is not built.
- `create` still only reports credential files that were tracked when the run started. A retry finds them already unstaged, so the "excluded from publish" report comes back empty even though the files are still kept out of the commit.

## feat-019 — the `kitcrate list` rework (done)

The listing shows skills, not collections. One entry per (collection, skill) pair:

    account-activity ~/abc/.agents/skills/account-activity

    Agents: Claude Code, Codex, fx, Gemini CLI, GitHub Copilot +2 more

    Collection: matt711/mywebskills

    Source: acme/webtools

- `src/core/listing.ts` holds the shape and the rendering: `buildListedEntries`, `formatAgents`,
  `abbreviateHome`, `formatEntry`, `styleEntry`, `formatList`, `toJsonList`, `sortedCollections`,
  `scopesToRead`. The plain and the coloured rendering go through one renderer, so they cannot
  drift apart.
- `src/commands/list.ts` is dispatch, the spinner guard, and the I/O.
- `src/skills/index.ts` passes the installed `path` through and maps an agent id to its display
  name through `getSupportedAgents()`.
- The collection's `ref`, `commit`, `manifestHash`, and `only` left the human output and stayed
  in the JSON.
- An installed skill is matched by name **and** scope. Before, a global skill sharing a name
  with a project member lent its path and source to the project collection. That was the double
  listing the user reported.
- The listing reads only the scopes its collections use. The global scope holds a copy of every
  skill for every agent on the machine: 7.9 s against 68 ms for the project scope here.
- The human output is coloured with Node's `styleText` (a no-op off a terminal) and a spinner
  appears only when the wait outlasts 300 ms.

Commits: `fc7aadf` the listing itself, `1772fa0` one renderer and a spinner that waits first,
`6eaa469` read only the scopes the collections use.

Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test` (125 passed, 11 files), `pnpm build`.
Checked on the real artifact in a pty: the format, the colours, the spinner, the `~`
abbreviation, the `+N more` truncation, and a project listing next to a global one.

## feat-020 — a member skill keeps its own source (done)

A manifest entry names where its skill comes from, and may pin a ref for it. Nothing honoured
that: `kitcrate create` wrote `source: '.'` for every skill, `add`/`install`/`update` installed
every member from the collection's own repo, and the skills lock file therefore recorded the
collection as the source of every member. So `kitcrate list` showed the collection's repo where
the skill's own repo belonged.

- `src/core/source.ts` turns a source into its GitHub `owner/repo` form (`owner/repo`,
  `github:owner/repo`, an https or ssh GitHub URL, with or without a trailing `@ref`) and returns
  null for a local path or another host, so nothing guesses a repository. `displaySource` leaves
  an unparseable source as it is.
- `src/core/member-sources.ts` reads the lock file through the `skills` API and names the
  repository each selected skill came from. A copy with no source of its own does not hide the
  source another copy names; two copies naming different repositories do.
- `kitcrate create` writes that `owner/repo` into `collection.json`. A skill it cannot attribute
  records `.`, and the command says which ones and why.
- `src/core/members.ts` groups a manifest's members by source and ref; `.` maps to the
  collection's own source and ref. `src/core/install-members.ts` is the one installer that
  `add`, `install`, and `update` call. `installCollectionSkills` takes a `ref` and passes it
  upstream.
- The collection's own source reaches the installer normalized, without the ref the user wrote
  after it: the `skills` package reads a trailing `@name` as a skill filter, so `owner/repo@v1`
  would look for a skill called `v1`.
- `kitcrate list` shows both `Collection:` and `Source:` as `owner/repo`. The JSON keeps the raw
  source, which mirrors the lock file.
- The delayed spinner moved out of `list.ts` into `src/commands/progress.ts`, next to the other
  terminal helper. `create` uses it for the lock file read, which scans every agent's directory
  (about 7 s on this machine).

Commits: `db8dd7b` the source parser, `f61cddf` the installer honouring the manifest, `c8ce2c2`
create recording the source, `eaa08f7` the listing showing it.

Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test` (153 passed, 14 files), `pnpm build`.
Checked on the real artifact: `kitcrate create` wrote `"source": "acme/webtools"` for a skill
whose lock file entry names that repository, and the listing rendered
`Collection: matt711/mywebskills` and `Source: acme/webtools`, with the JSON keeping both raw.

Open, and worth knowing: the project `skills-lock.json` is version 2 and the global
`~/.agents/.skill-lock.json` is version 3. A fixture written at the wrong version is silently
read as empty, so a source looks "not recorded".

## feat-021 — `kitcrate publish`, pushing a change to an existing collection (done)

`kitcrate create` publishes a collection that does not exist yet. There was no way to push a
change to one that already exists, so adding a skill to a collection meant editing its repository
by hand.

- `src/core/publish-targets.ts` gathers the candidates: every collection in the project's
  `kitcrate-lock.json`, each labelled with its scope, plus every repository among the globally
  installed skills. A global collection has no lockfile of its own, because `kitcrate-lock.json`
  always lives in the project that installed it.
- `src/commands/publish.ts` clones the collection's repository into a temporary directory — the
  user's working tree is never written to — reads its manifest from the clone, and puts the clone
  on the branch the lockfile names. A tag is a release rather than a place to commit, so a
  collection pinned to one is built on the default branch instead, and the command says so.
- The local skills come from the collection's own scope. The new ones are offered with the same
  picker `create` uses: names only, an empty box that becomes a green tick, nothing pre-ticked.
- A picked skill is copied into the clone and recorded as a `.` member, so consumers install it
  from the collection's repository. Only a `.` member is updated from the local copy: a member
  served by another repository is installed from there, so a difference in its folder is reported
  rather than copied.
- The version is bumped, the commit is `chore: collection <name> v<version>`, and the release is
  tagged `v<version>`. `src/core/release.ts` now holds that tag rule, shared with `create`, and
  `src/core/secrets.ts` holds the credential exclusion both run before a push.
- `gh api repos/{owner}/{repo} --jq .permissions.push` decides where it goes: with push access
  the collection's own repository is updated and its remote is left alone; without it, a new
  private repository is created under the user's account.
- Nothing to publish is not a release: no version is raised and nothing is pushed.

Commits: `894bd2d` the core helpers, `4a35901` the shared release and credential extraction,
`319966c` the command and its wiring, `104c557` three fixes found in review.

Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test` (202 passed, 18 files), `pnpm build`.
Checked on the real artifact: a local bare repository standing in for GitHub received the new
commit, the new member, the updated member, the bumped manifest and the `v0.1.1` tag; with push
permission refused, a new private repository appeared under the user's account and the original
was untouched; driven through a real terminal, the collection picker offered both collections
with their scope and the skill picker showed an empty box that became a green tick on space.

Open, and worth knowing: the global candidate list costs about 8 seconds, because the `skills`
API scans every agent's directory to read the global lockfile. The command shows the loading
indicator while it waits.

## feat-018 — `validate` understands a `.` member (done)

`kitcrate validate` warned on every collection `kitcrate create` publishes. A member whose source
is `.` is what `create` writes for a skill that lives in the collection itself, but the validator
passed the bare `.` to `resolveCollection`, which rejects it as an invalid collection source. The
warning was false and appeared on every published collection.

The validator in `src/commands/validate.ts` now classifies a member source: a source that is not
a GitHub repository (`githubOwnerRepo` returns null) is local to the collection, so it is
resolved against the directory holding the `collection.json` under validation instead of the
network. A `.` member is in its own collection by definition, so it validates without a warning.
The resolver in `src/core/resolve.ts` is unchanged, because it is shared with `add`, `install`,
and `update`, which never feed it a bare `.` (they resolve the collection first and map `.` to its
source in `src/core/members.ts`).

`test/validate.test.ts` proves a `.` member validates clean and that an unreachable non-local
source still warns. Commit `b300533`.

Verification: `pnpm typecheck`, `pnpm lint`, `pnpm test` (204 passed, 19 files), `pnpm build`.
On the real artifact, the exact repro from the report (a collection whose member has source `.`)
now reports `collection.json is valid` with zero warnings; an unreachable `owner/repo` member
still warns as before.

## Dependency: skills comes from npm now

kitcrate pinned the `skills` package to `file:../skills-cli`, a local checkout under
`/home/matthew/skills-cli`. That tied the build to this machine: a fresh clone anywhere else
could not install, because the path pointed at a directory that does not exist. The skills CLI
ships on npm, so `package.json` now declares `"skills": "^1.9.0"` and pnpm resolves it from the
registry. Commit `76525f8`.

The isolated `src/skills/index.ts` adapter is unchanged: the public API it uses (`resolveSource`,
`installSkills`, `listSkills`, `removeSkills`, and the discovery helpers) is the same in the
registry package. The registry `skills@1.9.0` requires Node `>=22.20.0` (the local checkout said
`>=20`); we run Node 24, so this is fine.

This also removes the worktree symlink dance. When a delegate ran in a worktree, `../skills-cli`
only resolved through a hand-made symlink at `.claude/worktrees/skills-cli`. That is gone now —
every delegate worktree installs `skills` from npm on its own. The leftover symlink files under
`.claude/worktrees/` can be deleted.
## Gramcart-Labs move + validate fix + CI ordering (done)

**Repo moved to https://github.com/Gramcart-Labs/kitcrate.** The new repo was already at the old
HEAD (`9716a74`), so history matched. Repointed `origin`, the `repository`/`bugs`/`homepage` URLs in
`package.json`, and the README license badge. No `matthew-eth724` remains in any tracked file.
`main` is pushed and CI is green there.

**`kitcrate validate` fixed for cross-repo members** (`feat-023`). It used to resolve each member
source as a *collection* (clone → read `collection.json`), so every `owner/repo` member — which is a
skill's own repo, holding `skills/<name>/SKILL.md` and no `collection.json` — warned "Could not
resolve source". `validate` now classifies by `githubOwnerRepo`: local (`.`/beside-path) resolves
against the collection's own dir; `owner/repo` goes through the `skills` adapter's discovery and
checks the skill is among the repo's actual skills. The design manifest (10 `owner/repo` members)
went from 10 warnings to clean, and a typo'd skill name against a real repo is now a real error.

**Red-CI ordering bug fixed.** `ci.yml` and `init.sh` ran the suite *before* the build step, so the
entry-point test (which spawns the built `dist/cli.js` through a symlink) failed on a fresh runner.
It only ever passed locally because a prior build left `dist/` on disk. Both now build first;
`./init.sh` is green from a `dist/`-removed (fresh-clone) state.

Worth knowing going forward:
- **Verify the "build before test" contract** if either workflow is edited again. Any future test
  that spawns `dist/` will need the artifact present first.
- Two external items are **not** synced to Gramcart-Labs and should be updated when convenient: the
  **Notion page** still names `matthew-eth724/kitcrate`, and the **design bundle** at
  `/tmp/design-collection` (`pack.json` ready, `collection.json` valid) is not pushed anywhere.
- No new npm version was cut for the validate fix + repoint; say the word for `0.1.3`.
## feat-024/025/026 — create-from-manifest, picker search, faster reads (all done)

Three features landed on `main` and pushed:

- **feat-024 `create` from a `collection.json`** (`4910829`): `createCommand` auto-detects its input —
  a `*.json` path or a directory holding `collection.json` runs the manifest flow, anything else is
  discovery. Both share one publish tail (`publishCollection`) and one visibility prompt. Manifest
  flow splits members with `githubOwnerRepo`: an `owner/repo` member is a reference (nothing staged),
  a `.`/local member's folder is discovered and staged. Version is the manifest's own. This is what
  lets an owner/repo-only manifest publish with just `collection.json` + `.gitignore`, no local
  copies — the design bundle case.
- **feat-025 picker search** (`f222f01`): typing filters the picker; ticked values are kept separately
  from shown rows, so a selection survives filtering. `filterOptions` is a pure helper; the interactive
  behaviour was verified on a real pty.
- **feat-026 faster reads** (`9766f48`): `add`/`install` read only the scope they operate on. Measured
  ~4.3 s → ~0.8 s; timeouts 4 → 0. `vitest testTimeout` 30 s for real global installs.

Full gate green at each commit; harness 100/100. The two stopped delegate/worker worktrees left behind
(create-from-manifest) should be removed — the deliverable was salvaged from the a48776 delegate's
uncommitted `create.ts` + test, reviewed, verified, and committed.

## Post-0.1.3 work: org publishing, own login, keychain fallback (all merged)

Everything merged since 0.1.3 is on `main` (`b5940ca`) and green (287 tests / 26 files).

- **PR #3 — org publishing + collection topic** (`feat-027`, `feat-028`): `create --org <org-name>` and
  the publish new-repo path create the repository under an organization. `src/core/repositories.ts`
  owns the `gh repo create` call and tags new repositories `kitcrate-collection`; `create` and
  `publish` share it.
- **PR #5 — kitcrate's own GitHub login + a login gate** (`feat-029`): `login`/`logout`/`whoami` on
  GitHub's OAuth device flow (`src/core/github-oauth.ts`, client id overridable with
  `KITCRATE_GITHUB_CLIENT_ID`), token in the OS keychain or `~/.config/kitcrate/credentials.json`
  (`src/core/token-store.ts`). The token reaches `gh` as `GH_TOKEN` and `git` through a credential
  helper that reads it from the environment — never argv. `create`/`publish` gate on it.
- **PR #7 — keychain fallback**: any keychain failure (locked, dismissed unlock prompt, no secret
  service) falls back to the `0600` file instead of aborting the login with a native error.
- Fixes on top: `chooseRemoteName` generates `kitcrate`, `kitcrate-2`, … instead of refusing when
  `origin` and `github` are both taken (`6a7faea`); `whoami --json` carries an `error` when the
  account cannot be read rather than reporting a clean `loggedIn: true` (`9df4a2a`).

Two things worth knowing for the next session:
- The fallback file is `credentials.json` holding `{"token": "..."}` — not a bare string, and not
  named `token`. My own checks failed twice on that.
- The device flow's browser-approval step has never been completed end-to-end by an agent; it needs
  a human. Everything either side of it is tested.

Not released: 0.1.4 would carry all of the above.

## Next session: Mintlify is configured, not yet connected

`docs/` is now a Mintlify site and CI gates it (`feat-035`, commits `8dccb83`, `cb4e4a7`).

What is done, and verified:
- `docs/docs.json` (theme `mint`, four nav groups) lists all nine pages; `docs/index.md` is the
  landing page.
- `mint validate` passes — **validation passed, build passed**. This includes the strict build, so
  the site compiles, not just parses.
- `node scripts/check-doc-links.mjs` → "Checked 9 doc pages: every relative link and anchor
  resolves." Injecting a broken link or an unknown anchor exits 1.
- `.github/workflows/docs.yml` runs both on docs changes.

What is **not** done, because it needs the account holder:
- The site is not deployed. Nothing is connected to a Mintlify project yet. Run `pnpm docs:dev` to
  preview, then `npx mintlify signup` (or `login`) and point the Mintlify dashboard at
  `Gramcart-Labs/kitcrate` with the docs directory set to `docs`. Deploy is then a push to `main`.
- The Mintlify **MCP server returns 401** (OAuth not authorised), same as composio. So the
  deployment settings, the site's link-rot check, and anything dashboard-side could not be read or
  set from here. Re-authorise before relying on those tools.
- Broken *external* links are never caught by the CLI — that is Mintlify's server-side link-rot
  source check, which needs the deployment.

Two facts worth keeping:
- MDX parses like JSX. A bare `<https://...>` autolink and any `<placeholder>` outside backticks
  fail the build. This bit two pages already.
- `mint validate` discovers its config from the **current directory**. Run from the repo root it
  passes vacuously with zero diagnostics, which looks identical to success. Always run it in `docs/`
  (the `docs:validate` script does).

### State of the Mintlify connection (checked, not guessed)

Parked on purpose. The repo-side work is finished; only the account-side steps remain.

- The MCP credential is **dead**: access token expired, and the stored refresh token is refused with
  `HTTP 403` from Mintlify's own token endpoint. Nothing on this machine can renew it. `~/.pi/agent/mcp-auth.json`
  has not been written since the last good refresh, and `secret-tool` holds no entry for it, which is
  what "Failed to read OAuth credentials from the OS secure credential store" actually means.
- It is recovered only by `/mcp login mintlify` (browser approval by the account holder).
- Worth remembering: a single `HTTP 200` from the endpoint proves nothing on its own. One was observed
  four minutes before expiry and read as "fixed". Always check `tokensExpireAt` against now before
  claiming a connection works.
- Consequences while disconnected: the site cannot be created/connected from here, deployment settings
  cannot be read, and Mintlify's server-side link-rot check (the only thing that catches dead
  *external* links) cannot be enabled. Everything else works: `pnpm docs:check`, `pnpm docs:validate`,
  and `.github/workflows/docs.yml`.

### To resume

1. `npx mintlify signup` or `login`, then point the Mintlify project at `Gramcart-Labs/kitcrate` with
   the docs directory set to `docs`. After that, a push to `main` deploys.
2. `/mcp login mintlify` if the dashboard-side tooling is wanted.
