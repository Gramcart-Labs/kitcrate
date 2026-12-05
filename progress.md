# Session Progress Log

## Current State

**Last Updated:** 2025-11-26
**Session ID:** implementation-session-5
**Active Feature:** [none - all features complete]

## Status

### What's Done

- [x] Harness setup (feature_list.json, progress.md, init.sh, session-handoff.md)
- [x] AGENTS.md startup & done section added
- [x] feat-001 Project bootstrap: package.json, tsconfig.json, pnpm-workspace.yaml, .prettierrc; pnpm install; skills package resolves
- [x] feat-002 Core modules: manifest.ts, lockfile.ts, resolve.ts, hash.ts, secrets.ts
- [x] feat-003 skills adapter: src/skills/index.ts wrapping resolveSource/installSkills/listSkills/removeSkills
- [x] feat-004 git wrappers: src/git/index.ts (git, resolveRef, showFileAtCommit, cloneRepo)
- [x] feat-005 cli.ts entry: command dispatch with --yes/--json/--debug
- [x] feat-006 add command: resolve collection, detect preexisting, install via skills, write kitcrate-lock.json
- [x] feat-007 list command: reads lockfile, shows collections and skills
- [x] feat-008 install, update, remove commands: restore + manifestHash verify, ref diff, ownership rules
- [x] feat-009 validate, create commands: validate collection.json + skill refs; publish flow with secret scan; skill discovery through the `skills` adapter
- [x] feat-010 Tests and verification: 67 unit and integration tests pass, typecheck clean, lint clean, build clean
- [x] feat-011 Collection name normalization: `src/core/name.ts`, author input parsed into the lowercase-hyphen convention, unsupported characters raise the convention error
- [x] feat-012 Interactive skill picker: `@clack/prompts` multiselect in `create`, space toggles and Enter finalizes, non-interactive runs select every skill
- [x] feat-013 skills CLI discovery reuse: hand-rolled scan and frontmatter parser replaced by `discoverSkillsInDirectory`; broken `isSkillsDiagnostic` guard fixed
- [x] feat-014 Picker presentation: skill list shows names only, every box starts empty, and ticking one turns it into a green tick; the header shows the running count
- [x] feat-015 Secrets never block a publish: findings are reported, credential files stay excluded, the history check warns instead of blocking, and `--allow-secrets` became a no-op

### What's In Progress

- none

### What's Next

- All 13 features complete. Next steps would be integration tests with local bare git repos as fake remotes (the create command now has one; the consumer commands still do not).

## Blockers / Risks

- None currently

## Decisions Made

- The `skills` package is a registry dependency (`^1.9.0`) resolved by pnpm, isolated behind `src/skills/index.ts`. There is no local checkout to build or symlink.
- Node16 module resolution with `.js` extensions in import paths
- All core modules typecheck clean with strict TypeScript
- Name normalization lives in `src/core/name.ts` as a pure function returning a discriminated union, so an invalid name is unrepresentable in the success branch. The `collection.json` schema still rejects invalid names.
- Skill discovery is delegated to the `skills` CLI through `discoverSkillsInDirectory` in `src/skills/index.ts`. kitcrate's hand-rolled scan and frontmatter parser were deleted, as AGENTS.md requires.
- All prompts in `create` moved from `readline` to `@clack/prompts` so one library owns stdin and raw-mode handling; mixing the two breaks the multiselect.
- The `create` commit takes the whole git index, so the command now refuses to publish when the repository already has staged changes rather than silently publishing the author's files.
- `gh` now goes through a `gh()` wrapper in `src/git/index.ts`, matching AGENTS.md's "thin wrappers around git and gh".
- The picker draws itself. clack hardcodes its checkbox symbols, so `src/commands/pick-skills.ts` builds on `@clack/core`'s `MultiSelectPrompt` for the keyboard handling and renders the list with an empty box and a green tick.
- Secret findings never stop a publish. The scan reports what it finds and the publish goes ahead. Only credential files are kept out of the commit, because exclusion prevents them from being published rather than stopping the publish. `--allow-secrets` is still accepted so older scripts keep working, but it does nothing.
- The early whole-tree secret scan was dropped from the publish flow. The tracked-file scan covers exactly the files that would be pushed, so the tree scan only produced duplicate warnings. `scanForSecrets` stays in `core/secrets.ts` as a tested utility.
- `pnpm typecheck` now covers the test files too, via `tsconfig.test.json`. The main `tsconfig.json` excludes `test/` so the build output stays under `dist/`.
- No skill starts ticked. The author picks what goes into the collection; the non-interactive `--yes` and `--json` paths still take every skill, since "no questions asked" means no filtering.

## Files Modified This Session

- `src/core/name.ts` (new)
- `src/commands/create.ts` (clack prompts, picker, adapter discovery, scoped staging, JSON output, dirty-index guard)
- `src/skills/index.ts` (`discoverSkillsInDirectory`, fixed `isSkillsDiagnostic`)
- `src/git/index.ts` (`gh()` wrapper, `listStagedChanges()`)
- `src/cli.ts` (`--allow-secrets` in the usage text)
- `src/commands/pick-skills.ts` (new, custom checkbox rendering)
- `package.json`, `pnpm-lock.yaml` (`@clack/core` dependency)
- `test/name.test.ts` (new, 14 cases)
- `test/create.test.ts` (8 cases: discovery plus the publish flow with a `gh` stub on PATH)
- `package.json`, `pnpm-lock.yaml` (`@clack/prompts` dependency)

## Evidence of Completion

- [x] Tests pass: 67/67 vitest tests pass
- [x] Type check clean: `pnpm typecheck` passes
- [x] Lint clean: `pnpm lint` passes
- [x] Build clean: `pnpm build` passes
- [x] Harness validation: 100/100

## Notes for Next Session

All roadmap step 1-3 features are implemented. Remaining work per AGENTS.md:
- Integration tests with local bare git repos as fake remotes for the consumer commands (`add`, `install`, `update`, `remove`). The `create` command now has integration coverage with a `gh` stub on PATH.
- `create` still only supports references mode (`source: "."`); the "copy skills into the repo" option is not built.
- `create` writes `collection.json` and `.gitignore` before `git init`, so a failed run leaves them on disk with no repository.

## Recent Changes

- Install scope: `kitcrate add` now asks where the collection's skills go, and the answer
  is recorded in `kitcrate-lock.json` as `scope`.
  - New `src/core/scope.ts` owns the `InstallScope` type, the `project` default, and the one
    place that knows the scope directory (`<project>/.agents/skills` or `~/.agents/skills`,
    display only; the install still goes through `skills`).
  - `CollectionLockEntrySchema.scope` is `z.enum(['project', 'global']).default('project')`,
    so a lockfile written before this change still loads and means project scope. Old
    kitcrate reading a new lockfile just strips the key (zod drops unknown keys).
  - Preexisting detection only counts skills installed at the scope being installed into.
    `listSkills({ scope: 'all' })` returns both scopes, so without the filter a global add
    after a project add marked every member preexisting, installed nothing, and reported
    success while `~/.agents/skills` stayed empty.
  - `add` takes `--global` with no prompt, prompts with clack's `select` on a real TTY
    (cancel prints `Cancelled.` and exits 130), and takes `project` silently under
    `--yes`, `--json`, or no TTY.
  - `install`, `update`, and `remove` all pass `entry.scope` to the skills API.
    `removeCollectionSkills` now takes a scope like `installCollectionSkills` does.
  - The "already installed" check counts a skill only at the scope a command operates on.
    `install.ts` filters by `entry.scope` before deciding what to restore; without that,
    a collection locked global looked already restored when the skill sat in the project
    scope, so `kitcrate install` restored nothing. `update.ts` has no presence check to
    filter, because it diffs the manifest and removes through the adapter's ownership path.
  - `list` reports each collection's scope, as a `scope:` line and as `scope` in `--json`.
  - `--global` lives on the shared `CommandOptions`; only `add` reads it, because the other
    commands have no scope to choose.
- Local sources (`src/core/resolve.ts`), three fixes found while testing the scope feature:
  - A directory source read `collection.json` off the directory and threw EISDIR. It now
    resolves the directory first.
  - `file://` URLs fell through to the GitHub shorthand and became
    `https://github.com/file:///…`. They are now treated as **git** sources, matching
    upstream: the `skills` package clones a `file://` URL, so kitcrate clones it too.
    Reading the working tree while installing the clone would compare two different trees.
    A `file://` URL must therefore name a git repository, exactly as upstream requires.
  - A local path pinned `commit: ''`, which the lockfile schema then rejected on read even
    though `add` had just written it. The resolver now pins `git rev-parse HEAD` for a local
    git repo, and the schema tolerates an empty commit for a directory that is not one.
  - The installed-skill counts in `add` and `install` counted one entry per agent, so one
    skill read as "Installed 77 skill(s)". They now count distinct skill names.

- secrets.ts: `.env.example` files are now allowed (skipped during scan); `.env` and `.env.<variant>` (e.g. `.env.production`) remain blocked
- create.ts: publish flow rewritten to exclude credentials instead of blocking the whole publish.
  Writes a managed `.gitignore` (`.env`, `.env.*`, `!.env.example`), stages only
  `collection.json` + `.gitignore` + selected skill folders (never `git add .`), un stages
  credential files that are still tracked, scans the contents of every tracked file, and
  refuses to publish when existing git history already contains a credential file.
- New `--allow-secrets` flag: publish despite secret-pattern findings inside skill content
  (AGENTS.md requires an explicit override flag for the secret scan).
- New modules: `src/core/gitignore.ts` (managed ignore rules), `src/core/options.ts`
  (shared `CommandOptions`).
- Verified end-to-end with a mocked `gh`: `.env` excluded from the commit but kept on disk,
  `.env.example` published, secret inside a skill file blocked, credential-bearing history blocked.

- feat-017 Publish into a repository that already has remotes, and make the publish retryable:
  - Root cause: `gh repo create --source <dir> --push` defaults the new repository's remote
    name to `origin` and refuses when that name is taken. kitcrate never looked at the
    repository's remotes, so it handed `gh` a name that could not be added. The `gh` binary
    holds the literal `Unable to add remote %q`, while a missing repository and a taken name
    have different messages, which ruled those out.
  - `src/core/remote.ts` holds the policy as a pure function: `origin` when free, `github`
    when `origin` is taken, and a refusal naming both when neither is free. The refusal
    happens before the commit, so nothing is left behind. The author's remotes are never
    renamed or removed.
  - The remote name goes to `gh` as `--remote <name>` and into the JSON output. The human
    output says so when the name is not `origin`.
  - A failed publish left a commit behind, so the retry died on `git commit` with an empty
    tree. Git prints "nothing to commit" on stdout, which is why the message read
    `Failed to commit: ` with nothing after it. The commit is now skipped when the index
    already matches HEAD. That comparison replaced a check on git's wording, which is
    translated and differs when the repository holds untracked files.
  - The `git tag v0.1.0` result was discarded, so an existing tag silently pointed at the
    previous run's commit and `kitcrate add <source>@v0.1.0` would have installed the old
    manifest. It is now tolerated only when it points at HEAD, and otherwise stops the
    publish with a message naming both commits.
  - `git init` is checked instead of assumed.
  - The step comments in create.ts now follow AGENTS.md's 11-step flow instead of skipping
    numbers.
  - A release tag left by an earlier `kitcrate create` run moves to the commit this run made.
    kitcrate recognises its own collection commits by their subject, so the tag is kitcrate's to
    move. A tag kitcrate did not make is left alone, and the publish stops with a message that
    says so.

- Help handling: every command answers `--help` and `-h` with its own usage. The check lives in
  one place in `src/cli.ts`, so no command can treat the flag as an argument to act on. Each
  command module exports its usage text. `kitcrate validate --help` no longer looks for a file
  named `--help`, and `kitcrate create --help` no longer tries to clone a repo named `--help`.
- feat-018 (not started): `kitcrate validate` warns on a collection whose skill source is `.`,
  which is what `kitcrate create` writes. The resolver does not accept a bare `.` as a local
  path the way the `skills` package does, and a skill source has to resolve relative to the
  collection.json's own directory rather than the working directory.

- feat-019 (done): `kitcrate list` is a listing of skills, not of collections. One entry per
  (collection, skill) pair, each naming the skill and where it is installed, the agents it is
  installed for, the collection that brought it, and the source the skill itself came from.
  - The collection's `ref`, `commit`, `manifestHash`, and `only` left the human output. They
    stay in the JSON, which is the machine-readable view.
  - The double listing was two bugs. The output printed the collection's skill list and then
    the installed list. It also matched an installed skill by name alone, so a global skill
    that shared a name with a project member lent its path, its source, and its agent list to
    the project collection. The match is by name and scope now.
  - The path is abbreviated with `~` for the home directory, the agents line shows five
    display names and then `+N more`, and the JSON carries the agent ids next to the names.
  - The human output is coloured with Node's `styleText`, which is a no-op off a terminal, so
    a piped run stays plain without a second code path. The loading spinner appears only when
    the wait outlasts 300 ms, and it is erased when the work lands. It never runs in `--json`
    mode or off a terminal.
  - The listing reads only the scopes its collections use. Reading the global scope is the
    expensive half: it holds a copy of every skill for every agent on the machine. On this
    machine that is 7.9 s against 68 ms for the project scope, and the listing waited for all
    of it. A project-only listing is now about a second, most of it the CLI's own start-up.

- feat-020 (done): each member skill is installed from the source its manifest entry names.
  - `src/core/source.ts` turns a source into its GitHub `owner/repo` form (`owner/repo`,
    `github:owner/repo`, `https://github.com/...`, `git@github.com:...`, with or without a
    trailing `@ref`) and returns null for a local path or another host, so nothing guesses a
    repository. `displaySource` leaves an unparseable source as it is.
  - `kitcrate create` writes that form into `collection.json` for each selected skill, read
    through `listInstalledSkills` (the `skills` lock file). A skill with no recorded GitHub
    source records `.` and the command says which ones fell back and why.
  - `src/core/members.ts` groups a manifest's members by source and ref; `.` maps to the
    collection's own source and ref. `src/core/install-members.ts` is the one installer that
    `add`, `install`, and `update` call, so they cannot drift. `installCollectionSkills` now
    takes a `ref` and passes it upstream.
  - `kitcrate list` shows both `Collection:` and `Source:` as `owner/repo`. The JSON keeps the
    raw source, which mirrors the lock file.
  - The `withProgress` spinner moved out of `list.ts` into `src/commands/progress.ts`, next to
    the other terminal helper; `create` uses it for the lock file read, which scans every agent
    directory (about 7 s here).
  - The source lookup prefers an attributed copy over one that records no source, so a skill
    that sits in both scopes still names the repository it came from.
  - The collection's own source is handed to the installer in its normalized form, without
    the ref the user wrote after it: the `skills` package reads a trailing `@name` as a skill
    filter, so `owner/repo@v1` would look for a skill called `v1`.
  - `test/add.test.ts` replaces `installSkills` through `vi.mock` when a test sets
    `recordInstalls`, so the member-source test records what was asked for instead of fetching
    a remote repository. The create suite stubs the installed-skill lookup for the same reason
    and because the real machine's lock files would otherwise decide the result.

- feat-021 (done): `kitcrate publish` pushes a change to a collection that already exists.
  - `src/core/publish-targets.ts` gathers the candidates: every collection in the project's
    `kitcrate-lock.json` with its scope, plus every repository among the globally installed
    skills, since a global collection has no lockfile of its own. One repository recorded in two
    forms is listed once.
  - `src/core/publish-plan.ts` holds the pure logic: the folder diff, the member folder lookup
    by the name in `SKILL.md`, the parent directory a new member goes in, the patch bump, and
    the manifest rewrite.
  - `src/commands/publish.ts` clones the collection into a temporary directory — never the
    user's working tree — asks which collection to publish, offers the installed skills it does
    not have yet with the same picker `create` uses, copies the chosen ones in, copies over any
    local change to a member it already carries, rewrites `collection.json`, bumps the version,
    commits as `chore: collection <name> v<version>`, tags `v<version>`, and pushes.
  - A copied skill is a `.` member, so consumers install it from the collection's repository.
    Only a `.` member is updated from the local copy: a member served by another repository is
    installed from there, so a difference in its folder is reported rather than copied.
  - `gh api repos/{owner}/{repo} --jq .permissions.push` decides where it goes. With push access
    the collection's own repository is updated; without it, a new private repository is created
    under the user's account and the original is left alone.
  - `src/core/release.ts` now holds the release tag rule that `create` and `publish` share, and
    `src/core/secrets.ts` holds the credential exclusion both run before a push.
  - Review found three defects, all fixed: a collection pinned to a tag left the clone detached,
    so the push had no branch to send; a non-interactive run with several collections installed
    published the first one without saying so; and an installed skill with no folder was
    reported as changed but never copied.

- feat-018 (done): `kitcrate validate` understands a `.` member.
  - `kitcrate validate` warned on every collection `kitcrate create` publishes. A member whose
    source is `.` is what `create` writes for a skill that lives in the collection itself, but
    the validator passed the bare `.` to `resolveCollection`, which rejects it as an invalid
    collection source. The warning was false and appeared on every published collection.
  - The validator in `src/commands/validate.ts` now classifies a member source. A source that is
    not a GitHub repository (`githubOwnerRepo` returns null) is local to the collection, so it is
    resolved against the directory holding the `collection.json` under validation instead of the
    network. A `.` member, being in its own collection by definition, validates without a warning.
  - The resolver in `src/core/resolve.ts` is unchanged: it is shared with `add`, `install`, and
    `update`, which never feed it a bare `.` as a source (they resolve the collection first and
    map `.` to its source in `src/core/members.ts`). Widening `parseSource` would have risked
    those callers.
  - `test/validate.test.ts` proves a `.` member validates clean and that a non-local source that
    cannot be reached still warns, so the remote path is untouched.

- Released on npm (0.1.1): kitcrate is published. `npm install -g kitcrate` gives the
  `kitcrate` binary, and a plain `npm install kitcrate` in a project does too.
  - `package.json` now declares what the registry and a consumer need: `files: ["dist/"]` so
    only the built CLI ships and the source, tests, and agent docs stay in the repository;
    `main`, `types`, the `repository`, `bugs`, and `homepage` URLs, keywords, and `license: MIT`.
    `prepublishOnly` runs typecheck, lint, test, and build, so a broken tree cannot be published.
  - **0.1.0 shipped broken: the installed package did nothing.** The entry-point guard in
    `src/cli.ts` compared `import.meta.url`'s pathname with `process.argv[1]` literally. npm links
    a bin into `node_modules/.bin`, so the installed CLI starts through a symlink: `argv[1]` names
    the symlink, while `import.meta.url` names the file behind it. The two never matched, `main()`
    never ran, and `kitcrate --help` exited 0 printing nothing. Running from a checkout hid it,
    because there `argv[1]` is the real file.
  - Fixed in 0.1.1: both sides are resolved through `realpathSync` before comparing, which also
    fixes a percent-encoded pathname for a directory with a space in its name. `test/cli.test.ts`
    runs the built bundle through a symlink in a subprocess, so the case an install creates is the
    case the suite checks.

- feat-022 (done): a command whose tools are missing refuses to run, and says so.
  - `kitcrate create` with no `gh` installed printed `Failed to create GitHub repo: ` — exit 1, no
    detail — after it had already committed and tagged. A program that never started writes no
    stderr, so the error detail was empty and the colon ended the message. `add` showed the same
    shape for a missing `git`: a blank failure, after the clone attempt.
  - `src/core/tools.ts` declares which tools each command runs (`COMMAND_TOOLS`) and checks for
    them by running `<tool> --version`, which touches neither the network nor a repository.
    The reason a command wants a tool is per command, so `remove` says "to delete the skills it
    installed" rather than borrowing `add`'s "to clone the collection".
  - `src/cli.ts` runs the check between the `--help` handling and the command handler: help still
    works without either tool, an unknown command is still reported by the dispatcher, and no
    command does work before its tools are known to be present.
  - `test/tools.test.ts` covers the per-command requirements, the both-missing case, and the
    message content. Verified on the built CLI with a PATH holding node and nothing else.

- feat-023 (done): `kitcrate validate` checks each member against its own repository.
  - `validate` used core `resolveCollection` for every member, which clones the source and reads a
    `collection.json` at its root. An `owner/repo` member source is the skill's own repository
    (`skills/<name>/SKILL.md`, no `collection.json`), so `validate` warned "Could not resolve
    source" on every cross-repo member and never actually verified the skill existed. That warning
    is what made a correct cross-repo manifest (the design collection) look uninstallable, when
    `add` and `install` install it fine.
  - Fixed in `src/commands/validate.ts`: classify each member with `githubOwnerRepo`. A local
    source (`.` or a path beside the manifest) still resolves against the collection's own
    directory, present by definition. An `owner/repo` source now goes through the `skills`
    adapter's `resolveCollection`, which discovers the skills the repository actually holds, and
    the member is checked among them — present is clean, a repo that resolves but never holds the
    skill is an error (exit 1), an unreachable repo warns (exit 0).
  - `test/validate.test.ts` (5 tests) covers all of it. On the real design manifest, `validate`
    goes from 10 warnings to clean, and a typo'd skill name against a real repository is now a
    caught error.
  - The repo moved to github.com/Gramcart-Labs/kitcrate: remote, package.json URLs, and the
    README license badge repointed. No `matthew-eth724` remains in any tracked file.
  - Red-CI bug fixed: `ci.yml` and `init.sh` ran the test suite before the build step, so the
    built CLI was not on disk when they ran, and the entry-point test failed. It only ever passed
    locally because a previous build left `dist/` in place. Both build before the suite now, and
    CI is green on the new repo.
- feat-024 (done): `kitcrate create` publishes straight from a `collection.json`.
  - `createCommand` auto-detects its input: a `*.json` path or a directory holding `collection.json`
    is the manifest flow; anything else is discovery. Both share one publish tail (`publishCollection`)
    and one visibility prompt (`collectVisibility`).
  - Manifest flow: schema-validates the manifest (a hard stop, never reinterpreted as discovery);
    splits members with `githubOwnerRepo` — an `owner/repo` member is a reference (nothing staged, no
    local folder needed, so an owner/repo-only manifest ships with just `collection.json` +
    `.gitignore`); a `.`/local member's folder is located by discovery and staged, or a named error.
    Version is the manifest's own (`v<version>`), visibility still asked (private non-interactively).
  - Discovery flow is unchanged (still `v0.1.0`, name/description prompts, the searchable picker).
  - `test/create-from-manifest.test.ts` (9 tests) + the unchanged `create.test.ts` (18).
  - Verified on the built CLI against a local bare repo + `gh` stub: owner/repo-only commits
    `[.gitignore, collection.json]` at `v0.1.0`; a `.` member commits the folder at `v0.2.0` with the
    `owner/repo` member absent.

- feat-025 (done): the create/publish skill picker is searchable — typing filters the shown rows to
  the skills whose name contains the query, `MultiSelectPrompt` keeps ticked values separate from the
  shown rows so a selection survives filtering, and the submit line names ticked skills from the full
  set. `a`/`i` type into the filter rather than select-all/invert. `filterOptions` is a pure,
  unit-tested helper; the interactive behaviour is verified on a real pty.

- feat-026 (done): `add` and `install` read only the scope they operate on instead of both scopes
  (`listInstalledSkills` defaults to all, and its global half is the expensive one). Measured: the add
  read path dropped ~4.3 s → ~0.8 s; the whole-file 5 s-timeout count 4 → 0. `vitest testTimeout`
  raised to 30 s because the suites install real skills into the global scope (seconds of genuine
  work on the write side).

- Repo cleanup: a stray `kitcrate add` run in the repository root had created a consumer project
  inside the source tree (`.agents/`, `skills-lock.json`, `kitcrate-lock.json`). Removed and
  gitignored. `feature_list.json` had feat-024/025/026 duplicated (29 entries, 26 unique); deduped
  to an ordered `feat-001…feat-026`.
- Released on npm (0.1.3): the 0.1.2 → 0.1.3 release ships the three features above — create
  straight from a collection.json, a searchable create/publish skill picker, and scoped
  add/install reads. `package.json` declares `"skills": "^1.9.0"` (registry), so the tarball
  carries only `dist/` + `LICENSE` + `README.md` + `package.json`. Verified live: `npm install
  kitcrate@0.1.3` in a clean directory installs 0.1.3, and the shipped `create --help` documents
  publishing from an existing `collection.json`. The `.npmrc` holding the token is gitignored and
  removed after the publish; the token was never stored or committed.

- feat-027 (done): `kitcrate create --org` publishes a collection as an organization repository.
  `src/core/repositories.ts` owns the GitHub side of a publish — `repositorySlug` (`owner/name`, bare
  `name` for the user's own account, because that is what `gh repo create` reads), `parseOrganizationLogins`
  (one login per line, blanks dropped), `repositoryOwnerOptions` (own account first, then each
  organization), `listUserOrganizations` (`gh api user/orgs --paginate`), and
  `createCollectionRepository` (one `gh repo create` + the topic). `src/git/index.ts` gained
  `currentGitHubLogin`, which `publish` now also uses. `src/cli.ts` parses `--org` with its value and
  refuses it on any command other than `create`, because `create` is the only command that creates a
  repository and a silently-ignored flag would publish to the wrong account. Step 0 of both create
  modes asks which account owns the repository; `--yes`, `--json`, and a non-TTY run take the user's
  own account, and the question is skipped entirely when the user belongs to no organization.
  Verified on the built CLI over a pty against a local bare repository with a `gh` stub: the prompt
  listed the user's own account plus the two stub organizations, two arrow-downs chose `beta-orgs`,
  and the run printed `published under the "beta-orgs" organization` and
  `kitcrate add github:beta-orgs/interactive-project`, with gh asked for
  `repo create beta-orgs/interactive-project --private --push`. `--org acme --yes --json` reported
  `owner: acme`, `repository: acme/org-project`, and pushed `collection.json` plus the skill folders
  at `v0.1.0`. With the stub listing no organizations the prompt was skipped and the publish went
  under the user's own account.

- feat-028 (done): every new collection repository is tagged with the `kitcrate-collection` topic.
  `create` and `publish` both go through `createCollectionRepository` now, so a `publish` that lands
  in a new repository is tagged as well. A topic `gh` refuses is reported and does not fail the
  publish, because the repository exists by then. The topic appears in `create --help`, the
  `docs/publishing-changes.md` "Every new repository is tagged as a collection" section, and
  `AGENTS.md`'s publish tail.

- `test/repositories.test.ts` (new, 10 tests) unit-tests the pure choices: login parsing, the option
  list, the owner an answer names, and the slug. `test/create.test.ts` covers `--org`, the
  organization in the install line, the topic being added, and a refused topic;
  `test/publish.test.ts` asserts the new-repository path asks for the topic; `test/cli.test.ts`
  covers both `--org` refusals. The three `gh` stubs in the suite now answer `repo edit` and
  `gh api user/orgs`, so the topic and the organization listing are proven by the log rather than
  mocked away. Full gate green: 247 tests, 23 files.

- Two defects an independent review caught in the first cut, both fixed here:
  - `gh repo create` reads a bare repository name as the authenticated user's own account, but
    `gh repo edit` takes `[HOST/]OWNER/REPO` and nothing else. The first cut passed the same slug to
    both, so the topic never landed on a repository under the user's own account — which is every
    default-path `create` and the whole new-repository path of `publish`. `createCollectionRepository`
    now resolves the account (the named organization, or `gh api user`) and hands the topic call the
    full `owner/name`. The three `gh` stubs refuse a slug without a slash, the way the real CLI does,
    and reverting the fix fails three create tests, so the guard holds.
  - `originalEnv` in `test/create.test.ts` was keyed by labels (`stubOrgs`, `stubTopicFails`) while
    `afterEach` restores under the key it reads, so nothing was restored and
    `GH_STUB_TOPIC_FAILS=1` leaked into every later test. The pass only survived because the happy
    path ran first. Keyed by the real variable names now; `--sequence.shuffle` is green.

- The topic is a second thing the publish tail gained, and `create`'s JSON now reports `owner`,
  `organization` (the chosen one, or null), `repository` (always `owner/name`) and `topic`, so the
  install command is machine-readable instead of a `<user>` placeholder.

- Docs updated for both: the `--org` row in `docs/commands.md` says the flag wins over `--yes` and
  `--json` and that only the *question* is skipped (the first wording claimed the flag was skipped,
  which is how a CI run would publish to the wrong account), a new "Every new repository is tagged as
  a collection" section in `docs/publishing-changes.md`, and the `create`/`publish` rows in
  `AGENTS.md`.

- feat-029 (done): GitHub sign-in as `kitcrate login`, `logout`, and `whoami`, and a login gate in
  `create` and `publish`. Issue #4 asked for kitcrate's own OAuth device flow, with a `client_id` and
  a keychain. Two facts changed the design. `POST https://github.com/login/device/code` with that
  `client_id` answers `{"error":"Not Found"}`, checked live, so the flow cannot be built or verified
  against GitHub as written. And AGENTS.md's non-negotiable rule is "Never store or log tokens.
  Delegate auth to gh." gh already runs the same device flow (`gh auth login --web`) and already
  keeps the token in the system credential store, so kitcrate drives gh's login and never sees the
  token. `src/git/index.ts` gained `runInteractive` (inherited stdio) for the browser flow, and
  `src/core/github-auth.ts` owns every auth decision: `isGitHubAuthenticated` (from `gh auth
  token`'s exit code, asked locally; `gh auth status` was the first cut and is wrong for this,
  because it validates the token over the network, so an unreachable GitHub reads as "not
  logged in" and the login offered for it cannot work offline either),
  `authenticatedLogin`, `loginWithGh` (login, then `gh auth setup-git` so an https push works),
  and `logoutFromGh`. `src/commands/login.ts`'s `ensureGitHubLogin` is called first by `create`
  and `publish`: interactive runs confirm and log in, `--yes`/`--json`/no-TTY runs name
  `kitcrate login` and stop. Verified on the built CLI: `whoami` printed `matthew-eth724` against
  the real gh and `login` reported already signed in; in a pty against a gh stub with no login,
  the create prompt ran the flow (device URL and one-time code shown), reported `Logged in to
  GitHub as stub-user`, and the create carried on to publish. `test/github-auth.test.ts` (18
  tests) covers whoami's three states (signed in, signed out, signed in but the account
  unreadable), login's no-op, no-terminal, and unreadable-account paths, logout's removal,
  no-op, declined-confirmation, and no-`--yes` refusals, and the gate's declined question;
  create and publish each gained a test that a signed-out `--yes` run creates no repository.

- An independent review of feat-029 found five defects, all fixed before the PR:
  - `logout --json` skipped the confirmation and removed the login. `--json` now only changes
    the output: without `--yes` a run with no terminal removes nothing and says so, and a
    declined confirmation cancels.
  - `login --json` could never log in (the guard returned before the flow) while a success
    branch for the JSON output sat unreachable. `--json` implies `--yes` in this CLI, so the
    refusal is kept and worded accurately, and the dead branch is gone.
  - `login` claimed success when a token was configured but could not name its account (an
    expired token, or no network). It now says so and exits 1, matching `whoami`.
  - `login` was listed as requiring `git`, though `gh auth setup-git` is best effort. It needs
    only `gh` now, and AGENTS.md's required-tools table lists the three new commands.
  - The no-terminal login test passed `--yes`/`--json`, so the terminal guard was never
    exercised. It is driven by the terminal alone now, and the consent paths are tested through
    an injected confirmation instead of a real prompt.

- feat-029, the login flow rebuilt as issue #4 asked. The first cut delegated to gh's login, because
  the issue's client id (`6c30c21b...`) answers `Not Found` from GitHub's device-code endpoint. The
  owner then supplied the App's real id, `Iv23liJCGsM2RjqQtoNq`, which works: the endpoint returns a
  device code, a user code, and a 5-minute interval. So kitcrate now runs GitHub's device flow
  itself (`src/core/github-oauth.ts`, zod-validated, with the pending/slow_down/expired/denied
  handling the issue describes), stores the token in the OS keychain through `@napi-rs/keyring`
  with a 0600 file fallback (`src/core/token-store.ts`), and hands it to gh as `GH_TOKEN` and to
  git through a credential helper that reads it from the environment rather than argv. gh's own
  login is still what answers when kitcrate holds no token. The AGENTS.md rule changed with it:
  never log a token or put one on a command line, rather than never store one. Verified on the
  built CLI in a pty: with an empty `GH_CONFIG_DIR` and no stored token, `kitcrate login` requested
  a real device code and printed `Open https://github.com/login/device and enter the code:
  28FD-EA4A`, then waited for the browser (Ctrl-C ended it; approving it needs a human).

- The login prompt now follows gh's own flow: it prints the URL, then the code
  on its own line, copies the code to the clipboard (wl-copy, xclip, xsel, or
  pbcopy/clip by platform, with an honest message when none exists), and waits
  for Enter before opening the page. The "(token in the system keychain)" suffix
  is gone from the success line, and the token store no longer reports where it
  is. Verified in a pty with stub `xclip` and `xdg-open` on PATH: the code
  landed in the clipboard, Enter opened https://github.com/login/device, and a
  run without any clipboard program printed the fallback message.

- fix: a login ended with `Failed to create collection: Couldn't access platform
  storage: Secret Service: unlock prompt was dismissed` when the keychain was
  locked and its unlock prompt dismissed (or the session had no usable Secret
  Service). The device flow had already succeeded, but the thrown native error
  from `setPassword` aborted the whole command and the token was never stored, so
  `whoami` then said not logged in. `resilientTokenStore` in
  `src/core/token-store.ts` now treats any keychain failure as "use the private
  file": reads fall back, a refused write goes to the 0600 file (and the login
  says so), and removal tries both. If even the file refuses, the login reports
  the reason instead of throwing. The tests had been reading this machine's real
  keychain, where a login is stored, so `test/setup.ts` now points every suite at
  a scratch config directory: no test touches the real login.


- Released on npm (0.1.4): the batch that 0.1.3 sat on. It carries create --org and the publish new-repo path publishing under an organization, repositories tagged kitcrate-collection, kitcrate login/logout/whoami on the GitHub device flow with a login gate, the keychain falling back to the private file when it refuses, a README for every published collection, a generated remote name instead of the no-name-left refusal, and whoami --json carrying an error when the account cannot be read. Verified live: npm install kitcrate@0.1.4 installs 0.1.4, login --help and create --org are present, and a real create --yes published README.md and collection.json with the install command at the top of the README. The .npmrc holding the token is gitignored and removed after the publish.

- Released on npm (0.1.5). It carries the publish-by-name work and the performance pass. publish takes a collection name and suggests near ones when nothing matches; the whole run got faster: commands load on demand instead of all eleven at startup, whoami and the login gate answer with one gh call instead of two, the tool preflight resolves binaries on PATH instead of spawning them, the build bundles with esbuild code splitting (--help 270ms to ~65ms, list 300ms to ~160ms), and publish answers from the lockfile rather than scanning every globally installed skill, which took 196s on this machine and now takes 255ms for a named collection. Verified on the packed and installed artifact: all eleven --help paths, list, the publish fast path, and the bin-symlink entry guard. The .npmrc holding the token is gitignored and removed after the publish.

- harness: three checks that passed while the artifact was wrong. All three happened in one session,
  which is what made the pattern worth encoding rather than remembering.
  1. A config file lost its first key to shell interpolation and every validator passed it, so the
     corruption shipped. Write a generated file and read it back before trusting it.
  2. "Committed" was reported as done while three commits sat unpushed, so the file was missing from
     the repository the service reads. Definition of Done now says remote-read artifacts need the
     remote as evidence, not `git log`.
  3. One `HTTP 200` was read as "the connection works" four minutes before the token expired.
     Definition of Done now requires comparing a credential's expiry to now.
  `init.sh` green at 340 tests.

- Docs site brought in line with the CLI and published
  (`https://kitcrate.mintlify.app`, commit `06c6767` on `main`). The deployment
  builds from `gramcart-labs/kitcrate` `main` with `docs/` as its content
  directory, so the pages that were served were the repo's, and the repo's had
  drifted. Seventeen edits across seven pages: `--version` and its dispatcher
  row, the generated remote name (`kitcrate`, `kitcrate-2`, …) instead of "stops
  when origin and github are taken", `publish` matching by exact name with
  near-miss suggestions and the global-scope fallback, `--version` noted in
  "what each command needs", the shipped Agent Skill on a global install, the
  seven real environment variables replacing "no kitcrate-specific environment
  variable exists", the config and cache directories in the on-disk layout, the
  token story replacing "kitcrate never stores a token" in security and
  troubleshooting, and the cache in the slow-listing entry.

  Verified against the remote, not the tool: `deployment_status` returned
  `live: true` for `06c6767`, every marker was fetched back from
  `https://kitcrate.mintlify.app/<page>.md` with `Cache-Control: no-cache`
  (a plain fetch served a stale CDN copy of `reference.md`, which is how one
  wrong conclusion was nearly recorded), and `gh api` on
  `repos/Gramcart-Labs/kitcrate/contents/docs/reference.md` carries the new
  table. `AGENTS.md` no longer claims the guides are unpublished and records the
  read/`forEdit` trap and the MCP gateway workaround.

- Docs theme: white page background with a single `#1F38C4` accent, and black in
  dark mode with the same accent (`docs/docs.json`, commit `78ba92e`). `colors`
  was three different hues — `#58a6ff` primary, `#3fb950` light, `#a371f7` dark —
  so emphasis changed colour with the theme; all three now carry the accent, and
  `background.color` is `#FFFFFF` light and `#000000` dark. Verified on the
  served page rather than in the dashboard: a cache-busted fetch of
  `https://kitcrate.mintlify.app/` carries `--primary: 31 56 196` (all three
  primary variables), `--background-light: 255 255 255` and
  `--background-dark: 0 0 0`, and the embedded config shows the new `colors` and
  `background`. The first fetch after the deploy still returned the old
  `#58a6ff`, which is the same stale-edge trap the docs update hit.

- Changelog page on the docs site: `changelog.mdx`, in a new `Releases` nav group,
  published as `11abd41`. One `<Update>` entry per npm version from 0.1.6
  (unreleased, on `main`) back to 0.1.0, each dated from the registry rather than
  from memory, and honest about the two releases that shipped broken: 0.1.0's
  installed binary did nothing, and 0.1.1's entry-point fix is described as the
  fix. Verified on the remote: a cache-busted `/changelog.md` carries all eight
  version markers and the bullets, the served homepage links `href="/changelog"`,
  and `llms.txt` lists the page. GitHub renders the page as it renders the other
  guides — the `<Update>` tags are stripped and the content stays — checked with
  `gh api /markdown` rather than assumed.

- Docs cross-links fixed: every internal link pointed at a `.md` file
  (`[Commands](commands.md)`), and the served href was passed through
  untouched, so from `/getting-started` it resolved to `/commands.md` — the raw
  Markdown endpoint, not the page. Nineteen links across five pages are now
  site paths (`[Commands](/commands)`, `#anchor` kept). Verified cache-busted:
  `getting-started`'s Next section serves `/writing-a-collection`,
  `/publishing-changes`, and `/commands`, no page but getting-started has a
  page-to-page `.md` href left, and the `#kitcrate-create-path` anchor that
  `writing-a-collection` targets exists on `/commands` (`id="kitcrate-create-path"`).
  The first fetch after the deploy still served the old hrefs, because the edge
  cache is the one thing here that is not a rebuild.

- Changelog: the unreleased 0.1.6 section is gone (`3766d36`), and the two
  sentences that introduced an unreleased section went with it, since every
  version listed is now one the registry serves. Served page checked
  cache-busted: `0.1.6` appears nowhere, `0.1.0`–`0.1.5` remain.
