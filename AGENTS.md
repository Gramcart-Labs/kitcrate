# AGENTS.md

Guidance for AI coding agents working on **kitcrate**, a CLI for publishing and installing collections of agent skills.

## What this project is

kitcrate is a thin collections layer on top of Vercel Labs' [`skills`](https://github.com/vercel-labs/skills) CLI. `skills` installs individual skills but has no collection format. kitcrate adds one: author a collection, publish it to GitHub, install the whole set into a project, and keep it updated.

Git is the backend: no server, no registry in v1. GitHub access goes through the `gh` CLI, never custom OAuth.

## Do not rebuild what `skills` already does

kitcrate depends on the `skills` package and uses its public API (`resolveSource`, `installSkills`, `listSkills`, `removeSkills`). Never reimplement:

- Source parsing (`owner/repo[@skill]`, git URLs, local paths)
- Skill discovery and `SKILL.md` frontmatter parsing
- Installing, symlink/copy modes, or agent detection (75+ agents)
- `skills-lock.json` (project lock). `skills` owns it; kitcrate never writes it directly, only through the API.

`skills` API calls never prompt, print, or exit. Progress comes through `onProgress`, warnings through `onWarning`, errors as `SKILLS_*` diagnostics. Surface these in kitcrate's own UI.

## Core concepts

- **Skill**: a folder with `SKILL.md` (frontmatter: `name`, `description`).
- **Collection**: a git repo (or repo subfolder) with `collection.json` at its root. One collection = one repo by default.
- **Collection manifest** (`collection.json`): written by the author. Lists skill *references*, which may span multiple repos. Answers "what does this collection offer?"
- **Collection lockfile** (`kitcrate-lock.json`): written by kitcrate in the consumer's project, committed, never hand-edited. Answers "which collections are installed, at what version, and which skills belong to each?"

There is no project manifest. The lockfile records the user's intent (source, ref, `only` filter) as well as resolved state.

**Hard rule:** the publisher never creates a lockfile. Only `add`, `install`, `update`, and `remove` write it.

### Collection manifest

```json
{
  "name": "web-security",
  "version": "1.2.0",
  "description": "Web app security review skills",
  "skills": [
    { "source": "acme/web-security", "skill": "xss-review" },
    { "source": "acme/web-security", "skill": "sqli-checks" },
    { "source": "other/shared-skills", "skill": "burp-notes", "ref": "v2" }
  ]
}
```

Keep the entry shape (`source`, `skill`, optional `ref`) aligned with skills.sh packs so the formats stay compatible.

### Collection lockfile

```json
{
  "version": 1,
  "collections": {
    "web-security": {
      "source": "github:acme/web-security",
      "ref": "v1",
      "commit": "9f3a1c2...",
      "manifestHash": "sha256-ab12...",
      "only": ["xss-review"],
      "skills": ["xss-review", "sqli-checks"],
      "preexisting": ["xss-review"]
    }
  }
}
```

- `commit` and `manifestHash` pin the exact `collection.json` that was resolved, so `update` can diff old against new.
- `skills` lists member skills by **name only**. Per-skill source, commit, and file hash live in `skills-lock.json`. One source of truth; both files must be committed.
- `preexisting` lists member skills that were already installed (for example via `skills add`) when the collection was added. kitcrate never deletes these on `remove`.
- Same conventions as `skills-lock.json`: sorted keys, atomic writes, versioned format. An unknown version fails with a clear message. Never silently wipe or rewrite it.

## Commands

| Command | Behavior |
|---|---|
| `kitcrate add <source>` | Fetch `collection.json`, install member skills via `skills`, write `kitcrate-lock.json`. Asks whether to install into the project or globally |
| `kitcrate install` | Restore all collections from both lockfiles; verify `manifestHash` |
| `kitcrate update [name]` | Re-resolve ref, diff manifests, add/remove/bump skills, rewrite lock |
| `kitcrate remove <name>` | Remove a collection; delete only skills kitcrate installed itself (see ownership rules) |
| `kitcrate list` | Show every installed skill with its path, its agents, its collection, and its own source |
| `kitcrate create` | Publish flow (below). `--org <org-name>` puts the new repository under that organization |
| `kitcrate publish [name]` | Publish a change to a collection that already exists (below) |
| `kitcrate validate [path]` | Check `collection.json` and referenced skills |
| `kitcrate login` | Sign in through gh's browser flow, then `gh auth setup-git` |
| `kitcrate logout` | Remove the stored GitHub login (asks first; `--yes` skips) |
| `kitcrate whoami` | Print the GitHub account gh acts as; exits 1 when not logged in |

### Required tools

kitcrate shells out to `git`, and to `gh` for the GitHub operations. It reimplements neither, so a
command that needs one cannot run without it. Every command checks for the tools it needs **before
it does any work** — before the clone, the commit, the tag, or the remote — and stops with a message
naming the tool, why the command needs it, and where to get it. `--help` works without either, and
an unknown command is reported by the dispatcher rather than as a missing tool.

| Command | Needs |
|---|---|
| `add`, `install`, `update`, `remove` | `git` |
| `create`, `publish` | `git` and `gh` |
| `login`, `logout`, `whoami` | `gh` |
| `list`, `validate` | neither |

The table lives in `src/core/tools.ts` (`COMMAND_TOOLS`), and `main` in `src/cli.ts` runs the check
between the `--help` handling and the command handler. A command added there is checked; one omitted
needs nothing. This replaced a failure that was blank: a missing `gh` surfaced as
`Failed to create GitHub repo: ` — exit 1, no detail — because a program that was never started writes
no stderr, and that was reported *after* the commit.

### Where a member skill comes from

A manifest entry names where its skill comes from, and may pin a ref for it:

```json
{ "source": "acme/web-security", "skill": "xss-review", "ref": "v2" }
```

That source is the skill's **own** repository, not the collection's. The flow that keeps it honest:

1. **`kitcrate create`** reads the lock file the `skills` CLI wrote when the author installed the
   skill, and records that skill's own `owner/repo` in the manifest. The manifest schema refuses a
   URL, so the source is parsed into `owner/repo` first. A skill kitcrate cannot attribute
   records `.`, which installs it from the collection itself.
2. **`kitcrate add`**, **`kitcrate install`**, and **`kitcrate update`** install each member from
   the source its manifest entry names, at the ref that entry names. Members sharing a source and
   a ref go out in one call. `src/core/members.ts` groups them and `src/core/install-members.ts`
   is the one installer, so the three commands cannot disagree.
3. **`kitcrate list`** shows that source. The `skills` lock file records it, so the listing's
   `Source:` line is the skill's original repository.

A member named `.` (or any relative path) comes from the collection itself, at the collection's
ref. The collection's own source is passed to the installer in its normalized form, without the
ref the user wrote after it, because the `skills` package reads a trailing `@name` as a skill
filter: `owner/repo@v1` would look for a skill called `v1`.

### The skill that ships with kitcrate

The package carries an Agent Skill, `skills/kitcrate/`, that teaches an agent how to use the CLI. A
`postinstall` installs it, so a fresh `npm install -g kitcrate` leaves the machine with the skill in
place.

- `scripts/postinstall.mjs` runs `dist/setup/postinstall.js`. It **exits 0 when the build is
  missing**, because the same hook runs when a contributor installs dependencies in this repository,
  before `dist/` exists, and a postinstall that throws fails the whole `npm install`. The skill is a
  convenience; installing the tool comes first.
- `src/setup/self-skill.ts` does the work: it compares every shipped file with the installed copy,
  installs when nothing is there, and re-installs when the content differs. `installSkills` replaces
  what it finds, so an upgrade updates in place rather than stacking a second copy.
- **Only a global install installs the skill** (`npm_config_global === 'true'`). Adding kitcrate to a
  project's dependencies says nothing about wanting a skill dropped into that project.
- The comparison reads through the adapter, never the `skills` package directly. Detection looks at
  the global listing and, failing that, the conventional `~/.agents/skills/kitcrate`, so a copy whose
  lock entry is missing is still recognised rather than installed over.
- `KITCRATE_NO_SELF_SKILL=1` turns it off. Any failure is one line on stderr and never nonzero.

### Caching the global listing

Listing the **global** scope is the slowest thing kitcrate does: the `skills` package hashes every
skill once for every agent that holds it, which is minutes on a machine with a few hundred skills
(measured: ~150 s for 265 skills across 79 agents). Nothing in kitcrate can make that scan cheap —
reimplementing it is out of bounds — so the answer is cached, in `src/core/disk-cache.ts`.

- The cache lives under `$XDG_CACHE_HOME/kitcrate`, else `~/.cache/kitcrate`.
- An entry is used only while its **fingerprint** matches: the `skills` lock files and the
  modification time and size of every agent's skills directory. Moving a skill in or out of any of
  them changes the fingerprint, so the cache cannot answer for a scope that has changed.
- An entry also expires after a lifetime (1 hour) even when nothing appears to have changed, which
  is what catches an edit that does not touch a directory — a rewritten `SKILL.md`, say. A short
  lifetime made the slow path return every few minutes, which reads as random lag.
- `KITCRATE_NO_CACHE=1` bypasses it; `KITCRATE_CACHE_TTL_MS` sets the lifetime.
- A **project-only** listing is never cached: it is already fast, and the fast path should not carry
  staleness. `test/setup.ts` points every suite at a scratch cache directory, so no test reads or
  writes the real one.

### The listing

`kitcrate list` is a listing of **collections**, each with the skills it brought and the agents they
reach:

```
design-stack (acme/design-stack)

Skills:
- mobile-design
- ui-pro-max
- frontend-magic (from acme/frontend)

Agents: Claude Code, Codex, fx, Gemini CLI, GitHub Copilot +2 more
```

- The collection's name leads and its source sits beside it, set apart in colour, shown as
  `owner/repo` for a GitHub source. A local path or another host's URL is shown as it is, rather than
  guessed at.
- A skill is named under `Skills:`. Its own repository is named in parentheses only when it differs
  from the collection's — that is the case a reader cannot infer from the heading — and a skill that
  predates the collection or is missing from disk says so there too.
- Agents are listed once per collection, in first-seen order, five names then `+N more`.
- The collection's `ref`, `commit`, `manifestHash`, and `only` stay out of the human output. They stay
  in the JSON, which is the machine-readable view and still lists one row per skill, under the
  collection that brought it.
- An installed skill is matched by name **and** scope. The adapter lists both scopes, so a
  global skill that shares a name with a project member would otherwise lend its path and
  source to a copy the collection never installed.
- The path is abbreviated with `~` for the home directory. The agents line shows five display
  names, then `+N more`.
- The listing reads only the scopes its collections use. Reading the global scope is the
  expensive half: it holds a copy of every skill for every agent on the machine.
- The human output is coloured with Node's `styleText`, which is a no-op off a terminal, so a
  piped run stays plain. A loading spinner appears only when the wait is long enough to be
  worth drawing, and never in `--json` mode or off a terminal.

### Install scope

`kitcrate add` asks where the collection's skills go. The choice is recorded per collection in `kitcrate-lock.json` and every later command follows it.

- **project**: skills land in `<project>/.agents/skills`. The default, and what `add` did before the scope existed.
- **global**: skills land in `~/.agents/skills`, shared across every project on the machine.
- The prompt is skipped under `--yes`, `--json`, and any non-TTY run, where the scope is `project`. `--global` selects the global scope without prompting.
- The scope is a per-collection field, not a per-lockfile one. `kitcrate-lock.json` stays in the project; a global collection is still recorded in the project that asked for it.
- A skill counts as already installed only at the **same** scope. The same skill can sit in both scopes at once, so an unscoped check would make a global `add` silently install nothing.
- `src/core/scope.ts` owns the scope type and the directory shown in the prompt. The install itself always goes through the `skills` API.

### Ownership rules

kitcrate only removes skills it installed itself.

- On `add`, record every member skill that already exists in `skills-lock.json` in `preexisting`. Do not overwrite them silently: if a preexisting skill differs in source or commit from what the collection wants, warn and ask (or fail under `--yes`).
- On `remove`, delete a skill only if it is in the collection's `skills`, is **not** in its `preexisting`, and is not claimed by any other collection.
- Before deleting, compare the skill's `skills-lock.json` entry with what kitcrate installed. If it no longer matches (for example the user later ran `skills add` on it), leave the skill in place and report it.
- Skills in `skills-lock.json` that no collection lists are direct installs and are never touched.

### `kitcrate create` flow

`create` has two inputs and one publish tail. It **auto-detects** the input: a `*.json` path, or a
directory holding a `collection.json`, is the manifest-driven flow; anything else is discovery.

**Discovery flow.**

1. Discover skills with the `skills` CLI's own discovery (`resolveSource` on the local directory). Never hand-roll a scan or parse `SKILL.md` frontmatter.
2. Validate each; show errors.
3. Prompt for name, description, visibility (default **private**; confirm explicitly if public).
4. Multi-select skills to include: space toggles, Enter finalizes. **Typing filters the list** to the skills whose name contains the query, so a large set can be narrowed while ticking; a ticked skill stays ticked even when the filter hides it. Nothing is pre-ticked; the author chooses what goes in.
5. Write `collection.json` (version `0.1.0`) and a `.gitignore` that ignores `.env` and `.env.*` but keeps `!.env.example`.

**Manifest flow** — publish from a `collection.json` the author already wrote:

1. Read and validate it with the schema (a manifest kitcrate cannot use is a hard stop, never reinterpreted as discovery).
2. Split members by `githubOwnerRepo`: an `owner/repo` member is a **reference** (consumers install it from its own repository), so nothing is staged for it and no local folder is required; a `.` (or local) member must have its folder beside the manifest — discovery locates it and it is staged. This is what lets an `owner/repo`-only manifest publish with just `collection.json` and `.gitignore`, no local copies.
3. Ask visibility only — the manifest named everything else. The version is the manifest's own (`v<version>`), not `0.1.0`.

**Shared publish tail** (`publishCollection`), identical for both:
7. `git init`, then stage only `collection.json`, `.gitignore`, and the member folders to stage. Never `git add .`.
8. Publish gate: unstage credential files (`.env`, `.env.*`, `.netrc`, `.npmrc`, …) so they stay on disk but are never pushed; scan the contents of every tracked file; warn when the repository's existing history already contains a credential file; refuse when the repository already has staged changes, because the commit takes the whole index.
9. Commit, tag `v<version>` (`v0.1.0` for discovery, the manifest's version for a manifest-driven publish).
10. `gh repo create <owner>/<name> --<visibility> --source . --push --remote <name>` through `createCollectionRepository` in `src/core/repositories.ts`, then `gh repo edit <owner>/<name> --add-topic kitcrate-collection`. The owner is an organization when `--org` or the prompt named one, and the authenticated user otherwise (`<name>` bare).
11. Print the install command: `kitcrate add github:<owner>/<name>`.

**Step 0, both modes:** which GitHub account owns the repository. `listUserOrganizations` asks `gh api user/orgs`; the prompt offers your own account first and each organization after it. `--org <org-name>` answers it, `--yes`, `--json`, and a non-TTY run publish under your own account, and the question is skipped when you belong to no organization. Only `create` reads `--org`: it is the only command that creates a repository, and the dispatcher refuses the flag on any other command rather than publishing somewhere the author did not name.

New repository, wherever it is created: `src/core/repositories.ts` owns the `gh repo create` call and the `kitcrate-collection` topic, so `create` and `publish` cannot disagree. A topic `gh` refuses is reported and never fails the publish, because the repository exists by then.

### `kitcrate publish` flow

`kitcrate create` publishes a collection that does not exist yet. `kitcrate publish` publishes a
change to one that does.

1. It asks which collection to publish. The candidates are every collection in the project's
   `kitcrate-lock.json`, each labelled with its scope, plus every repository among the globally
   installed skills — a global collection has no lockfile of its own, because `kitcrate-lock.json`
   always lives in the project that installed it. A collection named as the argument is used
   without asking: an **exact name** wins outright, a source or `owner/repo` match is used only when
   it is the single one, and an unmatched name prints the close ones ("Did you mean") rather than
   the whole list. The matching and the suggestion ranking are pure helpers in
   `src/core/publish-targets.ts`.
2. It clones the collection's repository into a temporary directory. **The user's working tree is
   never written to.** The local skills come from the collection's own scope: a project
   collection's skills are in the project's `.agents/skills`, a global one's in
   `~/.agents/skills`.
3. It lists the installed skills the collection does not have yet, and the user picks which to
   add. The picker is the same one `create` uses: names only, an empty box that becomes a green
   tick, nothing pre-ticked.
4. It copies the picked skills into the clone, and copies over any local change to a member the
   collection already carries. A copied skill becomes a `.` member, meaning "this collection",
   so consumers install it from the collection's repository.
5. It rewrites `collection.json` with the new members, bumps the patch version, commits as
   `chore: collection <name> v<version>`, tags `v<version>`, and pushes.

**Only a `.` member is updated from the local copy.** A member whose source is another repository
is installed by consumers *from that repository*, so changing its folder inside the collection
repository would change nothing for them. Those differences are reported instead, so the author
knows the change belongs in the repository that serves the skill.

**Where it goes.** `gh api repos/{owner}/{repo} --jq .permissions.push` decides. When the user
may push, the collection's own repository is updated and its remote is left alone. When they may
not, the collection is published to a new repository under their own account, named after the
collection, private unless they explicitly ask for public. A new repository is tagged with the
`kitcrate-collection` topic, because it holds a `collection.json`.

**A release is built on a branch.** A lockfile entry may name a tag, which is a release rather
than a place to commit. The release is then built on the default branch, and the command says so.

**Nothing to publish is not a release.** When no skill is added and no member changed, no version
is raised and nothing is pushed.

### Publishing into a repository that already has remotes

`gh repo create` defaults the new repository's remote name to `origin` and refuses when that name is taken. kitcrate chooses a free name itself, in `src/core/remote.ts`: `origin` when it is free, otherwise `github`, and when both are taken a generated `kitcrate`, `kitcrate-2`, `kitcrate-3`, … — the first one not in use. `gh` accepts any unused name, so a repository whose author already has `origin` and `github` still publishes; the chooser is total and never refuses. The author's own remotes are never renamed or removed — only a new name is added beside them, and a generated one skips over any the author already has (`kitcrate-2` taken → `kitcrate-3`).

The remote name is reported in the JSON output and, when it is not `origin`, in the human output too, so the author knows the new repository is not on `origin`.

### Retrying a publish

`kitcrate create` converges on the published state whether or not a previous run got that far.

- The commit is skipped when the index already matches `HEAD`, which is the case after a failed publish left the collection committed. kitcrate compares the index against `HEAD` rather than reading git's refusal, because that message is translated and comes in more than one wording.
- A `v0.1.0` tag that already exists is tolerated when it points at `HEAD`. When it points at an earlier commit that kitcrate itself made, the tag moves to the commit this run made, because that commit holds the collection being published. A tag kitcrate did not make is left alone and the publish stops: the tag would resolve to an older manifest, so `kitcrate add <source>@v0.1.0` would install the wrong release.
- `git init` is checked rather than assumed, so a repository that could not be initialized stops the run instead of carrying on against whatever state is there.

### Collection name convention

- Names are lowercase, alphanumeric, with hyphens between segments: `^[a-z0-9]([-a-z0-9]*[a-z0-9])?$`.
- Author input is **parsed** into that convention by `normalizeCollectionName` in `src/core/name.ts`: trimmed, lowercased, whitespace runs become hyphens, repeated and edge hyphens collapse.
- Characters outside `[a-z0-9-]` are **not** guessed at. They raise the convention error and the prompt refuses the input.
- The `collection.json` schema still rejects invalid names. Normalization happens only at the author prompt, so the published contract stays strict.
- Under `--yes` and `--json`, the name comes from the source directory's folder name, normalized the same way.

## Security rules (non-negotiable)

- Never log a token, and never put one on a command line. kitcrate's own GitHub login comes from GitHub's OAuth device flow (`src/core/github-oauth.ts`, the GitHub App client id in `DEFAULT_GITHUB_CLIENT_ID`, overridable with `KITCRATE_GITHUB_CLIENT_ID`; a client id is public and there is no client secret). `kitcrate login` stores the token in the OS keychain through `@napi-rs/keyring`, or in a `0600` file under `~/.config/kitcrate` when the machine has no keychain (`src/core/token-store.ts`), and `kitcrate logout` removes it. The token reaches `gh` as `GH_TOKEN` and `git` through a credential helper that reads it from the environment, never from argv. When kitcrate holds no token, `gh`'s own login is used (check `gh auth status`), and plain `git` keeps its existing credentials. `create` and `publish` offer the login when neither exists, and under `--yes`/`--json`/no TTY they name `kitcrate login` and stop.
- The client id in issue #4 (`6c30c21b...`) answers `Not Found` from GitHub's device-code endpoint; the App's real id is `Iv23liJCGsM2RjqQtoNq`. Do not resurrect the dead one.
- Never execute scripts from a skill during install. Show a trust prompt listing any scripts a collection's skills contain.
- Credential files (`.env`, `.env.*`, `.netrc`, `.npmrc`, …) are excluded from the commit, never published. `.env.example` is publishable.
- Secret findings never block a publish. The scan reports private keys and common API key patterns in the files that would be pushed, and the publish goes ahead. Only credential files are kept out of the commit, because exclusion prevents them from being published rather than stopping the publish.
- Treat fetched manifests as untrusted. Validate with zod; reject path traversal and entries that escape the repo.
- Verify `manifestHash` on install and fail loudly on mismatch.
- Never publish publicly without explicit confirmation.
- Respect `DISABLE_TELEMETRY=1` and `DO_NOT_TRACK=1` (also honored by `skills`). kitcrate adds no telemetry of its own.

## Tech stack and layout

TypeScript, strict mode, Node 20+, pnpm. Distributed on npm as `kitcrate` (binary: `kitcrate`). Shell out to `git` and `gh`; do not reimplement them.

```
src/
  cli.ts          # entry and command dispatch (each command loads on demand)
                  # built with esbuild --splitting: one chunk per command, so a
                  # command only parses what it runs. `pnpm build` typechecks first.
  commands/       # add, install, update, remove, list, create, validate
  core/
    manifest.ts   # collection.json schema (zod)
    lockfile.ts   # kitcrate-lock.json read/write/verify
    resolve.ts    # fetch collection.json at ref -> commit SHA
    hash.ts       # manifestHash
    name.ts       # collection name normalization
    scope.ts      # install scope (project | global) and its directory
    secrets.ts    # pre-publish scanner
    remote.ts     # which remote name the new repository is published under
  skills/         # the only module that imports from `skills`
  git/            # thin wrappers around git and gh
test/
```

Isolate the `skills` dependency in `src/skills/`. If its API changes, only that folder should break.

## Docs

The guides in `docs/` are markdown files, linked from the README, and they are also a **live Mintlify
site**: [kitcrate.mintlify.app](https://kitcrate.mintlify.app). The deployment builds from
`gramcart-labs/kitcrate` on `main` with `docs/` as its content directory, so `docs/docs.json` is the
site config, not an inert file — its `navigation.groups` is the sidebar, so a new page is invisible
until it is listed there.

Two ways to change a page, and they are not interchangeable:

- **Edit `docs/` in the repo** and push. Mintlify rebuilds from the commit.
- **Edit through the Mintlify Admin MCP server**, then `publish`. Publishing commits the change to
  `main` itself, which is why a publish shows up as a commit this repository did not make. Its
  `read` without `forEdit` returns the page reflowed; `edit_page` matches the `forEdit` text, so
  read with `forEdit: true` before editing or every `oldString` misses.

On this machine pi's MCP gateway cannot connect to Mintlify — it fails reading the OAuth token from
the OS keychain. The tokens in `~/.pi/agent/mcp-auth.json` still work: refresh them against
`https://mcp.mintlify.com/oauth/token` and call the same endpoint over JSON-RPC directly (a
`curl/8.5.0` User-Agent is required; Cloudflare error 1010 rejects the Python default). The tool
names there are unprefixed (`read`, `edit_page`, `publish`), and every call needs `subdomain`.

Two facts about these pages cost real time to learn, and both bite on GitHub's renderer too:

- **A page starts with frontmatter, not an `# H1`.** `title` and `description` are the heading and
  the summary.
- **MDX parses like JSX.** A bare autolink such as `<https://example.com>` or a `<placeholder>`
  outside backticks is read as a tag. Write `[example.com](https://example.com)` and keep
  placeholders inside a single pair of backticks.
- **A link between pages is a site path, not a file.** Write `[Commands](/commands)`, never
  `commands.md`: the served page hands the href through untouched, so `commands.md` from
  `/getting-started` resolves to `/commands.md`, which is the raw Markdown endpoint rather than the
  page. Nineteen links were written the file way and every one of them was broken. The cost is that
  these links point at `github.com/<page>` when the file is read in the repository, so the entry
  point for a GitHub reader is the README's table, not a page's "Next" section.

## Conventions

- Strict TypeScript, no `any`. Validate every file read from disk or network with zod.
- Commands are thin; logic lives in `core/` so it is testable without a TTY.
- Every command supports `--yes` for non-interactive use and `--json` for machine-readable output.
- `kitcrate create` accepts `--allow-secrets` for compatibility with older scripts, but it does nothing: secret findings never block a publish.
- Errors: actionable message, nonzero exit code, no stack traces unless `--debug`.
- JSON files: 2-space indent, sorted keys, trailing newline, so diffs stay clean.
- Prettier for formatting, matching `skills`.

## Testing

- Unit tests for manifest validation, hashing, lockfile read/write, and secret scanning.
- Integration tests use local bare git repos as fake remotes; never hit GitHub in tests.
- Mock `gh` via a stub on `PATH`.
- Before finishing any task: run lint, typecheck, and tests.

## Non-goals (v1)

No hosted registry, search, or accounts. No forking of `skills`. No second skill installer. No inter-collection dependencies. Don't build these unprompted.

## Roadmap

1. Core: manifest schema, lockfile, resolver, `src/skills/` adapter.
2. Consume: `add`, `install`, `list`, `update`, `remove`.
3. Author: `validate`, `create`.
4. Later: static registry index, collection dependencies, upstream proposal to `skills` for native collection support.

## Agent startup & done

### Startup Workflow

**Before writing code:** read `AGENTS.md`, then `feature_list.json` and `progress.md`, then `session-handoff.md` if present. Run `./init.sh` (or `pnpm install && pnpm typecheck && pnpm lint && pnpm test`) before editing.

**To recover past context:** `session-map.md` indexes every past session by subject and timestamp, and `scripts/session-context.mjs` pulls the matching turns out of the transcripts (`list`, `prompts`, `grep`, `at`, `tail`). Search it before re-deriving a decision; add a row for the session you finish.

- Work on **one feature at a time**, in `feature_list.json` dependency order. Mark status `in-progress` only when actively implementing.

### Definition of Done

A feature is done **only when**: implementation is complete, verification passes (`./init.sh` green), evidence is recorded in `feature_list.json` (evidence field) and `progress.md`, and status is set to `done`.

Evidence has to be from the artifact the user will actually meet, not from a proxy:

- **Committed is not published.** When a service reads the repository rather than the working tree —
  Mintlify, npm, a CI run — `git status -sb` showing `ahead N` means it is not there yet, and the
  evidence is the remote (`gh api repos/<owner>/<repo>/contents/<path>`), not the local commit.
- **A credential that answered once is not verified.** Compare its expiry against now before saying
  a connection works; a token four minutes from expiry answers perfectly and proves nothing.  
  (An access token that still lists tools from cache is also not a connection.)
- **A gate that passed is not a gate that would fail.** When adding a check, break the thing it
  checks on purpose and watch it exit 1, or you have learned nothing about the check.

### Verification Commands

`./init.sh` runs `pnpm typecheck`, `pnpm lint`, and `pnpm test`. All must pass before claiming a feature done.

### End of Session

**Before ending a session:** update `progress.md` and `session-handoff.md` with files changed, decisions, blockers, and the recommended next step.

## Working agreements for agents

- Ask before changing `collection.json` or `kitcrate-lock.json` formats; they are public contracts.
- Keep changes small and scoped to one concern per commit.
- Update this file when a decision here changes.
