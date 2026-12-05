---
title: "Commands"
description: "Every command, its arguments, its options, and what it changes."
---

```sh
kitcrate <command> [args]
```

Every command answers `--help` (or `-h`) with its usage, and works on a piped, non-interactive run. Run `kitcrate <command> --help` for the same text from the CLI. `kitcrate --version` (or `-v`) prints the version and exits.

## Global options

| Flag | Effect |
|---|---|
| `--yes` | Non-interactive. `add` installs into this project; `update`, `remove`, and `publish` proceed without asking. |
| `--json` | Machine-readable output. Suppresses the spinner and all colour, and implies `--yes` for any prompt. |
| `--global` | **`add` only.** Install into `~/.agents/skills` instead of the project. Other commands read the scope from the lockfile. |
| `--org <org-name>` | **`create` only.** Publish the new repository under this GitHub organization instead of your own account. Refused on any other command, which publishes no new repository. |
| `--debug` | Print a stack trace on error instead of a one-line message. |
| `--allow-secrets` | Accepted and ignored. Secret findings never block a publish; the flag remains so older scripts keep working. |
| `--help`, `-h` | Command-specific usage. Answered by the dispatcher, so it never reaches a command as an argument. |
| `--version`, `-v` | Print the version and exit. Answered by the dispatcher too, so nothing loads to answer it. |

`--org` takes the organization's login either as its own argument (`--org acme`) or after an equals
sign (`--org=acme`). Any other command refuses it: only `create` publishes a new repository, so a
silently ignored flag would publish to the wrong account.

## What each command needs

kitcrate shells out to `git`, and to `gh` for GitHub. It checks for the tools it needs **before it
does any work**, and stops with a message naming the missing tool, what it needs it for, and where to
get it.

| Command | Needs |
|---|---|
| `add`, `install`, `update`, `remove` | `git` |
| `create`, `publish` | `git` and `gh` |
| `login`, `logout`, `whoami` | `gh` |
| `list`, `validate` | neither |

`--help` and `--version` work without either tool.

## Signing in to GitHub

`create` and `publish` talk to GitHub through `gh`, so they need an authenticated `gh`
(or `GH_TOKEN`). When there is none they offer the login, and a run that cannot ask
(`--yes`, `--json`, no terminal) stops with a message telling you to run `kitcrate login`.

```sh
npx kitcrate login      # device flow; already signed in is a no-op naming the account
npx kitcrate whoami     # the account gh acts as, exits 1 when there is none
npx kitcrate logout     # removes kitcrate's stored token, asks first (--yes skips)
```

The login uses GitHub's OAuth device flow with kitcrate's GitHub App client id (public; override it
with `KITCRATE_GITHUB_CLIENT_ID`). It prints a one-time code, opens
[github.com/login/device](https://github.com/login/device) when it can, waits for you to approve
there, and stores the token in your system keychain via `@napi-rs/keyring`, or in a `0600` file under
`~/.config/kitcrate` when the machine has no keychain. `gh` receives the token as `GH_TOKEN`, and git
through a credential helper that reads it from the environment, so it never appears on a command
line. `logout` removes kitcrate's token only, not a login `gh` keeps for itself; revoke the token at
[github.com/settings/applications](https://github.com/settings/applications).
Each command supports `--json`, which only changes the output. Because `--json` implies `--yes`,
it cannot run the interactive login (`kitcrate login --json` reports that no login exists and exits
1), and it does not skip `logout`'s question: a run with no terminal and no `--yes` removes nothing.

## `kitcrate add <source>`

Fetch `collection.json`, install its member skills, and record the collection in `kitcrate-lock.json`.

```sh
npx kitcrate add acme/web-security
npx kitcrate add github:acme/web-security@v1.2.0
npx kitcrate add acme/web-security --global
```

| Argument | Meaning |
|---|---|
| `<source>` | `owner/repo[@ref]`, `github:owner/repo[@ref]`, a git URL, or a local path. |

- Asks where to install: **this project** or **globally**. `--yes`, `--json`, `--global`, or a non-TTY
  run skips the question and takes the project scope.
- Installs each member from the source its own manifest entry names, at that entry's ref. Members
  sharing a source and a ref go out in one `skills` call.
- Records every member skill that was already installed in `preexisting`, so `remove` will not touch
  it later. If a preexisting skill differs in source or commit from what the collection wants,
  kitcrate warns and asks — or fails under `--yes`.
- Refuses when a collection of the same name is already in the lockfile. Use `update` for that.

## `kitcrate install`

Restore every collection in `kitcrate-lock.json` into the scope it was installed at, verifying each
`manifestHash`.

```sh
npx kitcrate install
```

- The command for a fresh clone, or a second machine: commit the lockfile, not the skills.
- A collection whose `manifestHash` no longer matches fails loudly. It does not install something
  else quietly.
- Installs only members that are not already present *in that scope*.
- No confirmation prompt. `--yes` is accepted and does nothing.

## `kitcrate update [name]`

Re-resolve a collection's ref, diff its new manifest against the locked one, and rewrite the lock.

```sh
npx kitcrate update              # every collection
npx kitcrate update web-security # just one
```

| Argument | Meaning |
|---|---|
| `[name]` | The collection to update. Omitted means all of them. |

- Members the manifest has gained are installed, each from **their own** source.
- Members it has dropped are removed — unless `preexisting` or another installed collection claims
  them, in which case they stay and the command says so.
- Without `--yes`, a destructive change (any member removed, or the manifest hash changed) stops the
  run and prints what it *would* do. `update` never prompts for a yes/no; it reports and exits 1.
- Pinned on purpose? A collection added as `@v1.2.0` re-resolves to `v1.2.0`, so `update` changes
  nothing. kitcrate has no `--ref` flag; to move to a new tag, `remove` then `add` (or edit
  `kitcrate-lock.json`, bearing in mind the `commit` and `manifestHash` you leave behind will be
  checked).

## `kitcrate remove <name>`

Remove a collection from `kitcrate-lock.json` and delete only the skills kitcrate installed itself.

```sh
npx kitcrate remove web-security
npx kitcrate remove web-security --yes
```

A skill is deleted only when it is in the collection's `skills`, is **not** in its `preexisting`, is
not claimed by another installed collection, and its `skills-lock.json` entry still matches what
kitcrate installed. Otherwise it is left in place and reported. Without `--yes`, the command prints
what it would delete and exits 1. See [Ownership](concepts.md#ownership).

## `kitcrate list`

One block per installed collection, with the skills it brought beneath it and the agents they reach.

```sh
npx kitcrate list
npx kitcrate list --json
```

```text
design-stack (acme/design-stack)

Skills:
- mobile-design
- ui-pro-max
- frontend-magic (from acme/frontend)

Agents: Claude Code, Codex, fx, Gemini CLI, GitHub Copilot +2 more
```

- The collection's name leads, and its source sits beside it in a different colour. A GitHub source
  is shown as `owner/repo`; a local path or another host's URL is shown as it is rather than guessed
  at. The JSON keeps the raw source.
- A skill's own repository appears in parentheses only when it differs from the collection's, which is
  the case the heading cannot tell you. `(preexisting)` marks a skill that was already installed when
  the collection was added, and `(not installed)` one the lockfile records but disk does not have.
- The agents line shows five display names, then `+N more`, and is per collection rather than per
  skill.
- Coloured on a terminal, plain when piped. A loading spinner appears only if the wait outlasts
  300 ms, and never under `--json` or off a terminal.
- Reads only the scopes your collections use: the global scope is the expensive half, and a
  project-only project should not pay for it.
- A skill is matched by name **and** scope, so a global skill sharing a name with a project member
  never lends its path or source to the project's entry.

`--json` shape: a top-level object with `collections` (the provenance of each: `name`, `source`,
`scope`, `ref`, `commit`, `manifestHash`, `only`) and `skills` (one row per skill: `name`, `path`,
`agents` as `{id, name}`, `collection`, `source`, `preexisting`, `scope`).

## `kitcrate validate [path]`

Check a `collection.json` and the skills it references, reporting every problem found.

```sh
npx kitcrate validate
npx kitcrate validate path/to/collection.json
npx kitcrate validate --json
```

| Argument | Meaning |
|---|---|
| `[path]` | The manifest to check. Defaults to `./collection.json`. |

- A schema error is an **error** (exit 1).
- Each member is checked against **its own source**:
  - An `owner/repo` source is the skill's own repository. kitcrate discovers the skills that
    repository holds and checks the member is among them. Present is clean; a repository that
    resolves but never holds the skill is an **error** (exit 1); a repository that cannot be reached
    at all is a **warning** (exit 0, but reported).
  - A member whose `source` is `.` (or a path beside the manifest) is the collection's own skill:
    resolved beside the manifest under validation, never over the network, and present by
    definition, so a collection kitcrate created does not warn about itself.
- `--json` reports `{path, valid, manifest, skills, errors, warnings}` and returns `valid` /
  exit 0-or-1 like the human run.

## `kitcrate create [path]`

Publish a **new** collection, one of two ways — it picks which from the argument:

```sh
npx kitcrate create                              # discover skills in the current directory
npx kitcrate create path/to/skills               # discover skills there
npx kitcrate create path/to/collection.json      # publish straight from an existing manifest
npx kitcrate create --org acme                   # publish under the acme organization
```

| Argument | Meaning |
|---|---|
| `[path]` | A directory to discover skills in, **or** a `collection.json` to publish from. A directory holding a `collection.json` is treated as a manifest. Defaults to the current directory. |
| `--org <org-name>` | The organization that owns the new repository. `--org=acme` is the same flag. |

- **The first question, in both modes, is which account owns the repository.** `gh api user/orgs`
  lists the organizations you belong to and the prompt offers them, with your own account as the
  first choice. `--org acme` answers it without asking, and it wins over `--yes` and `--json`; *the
  question* is what those skip, along with a non-TTY run, where the repository goes under your own
  account. A failed listing is a warning, not a stop.

### Discover mode

- Discovers skills with the `skills` CLI's own discovery, so nested `.agents/skills/<name>/SKILL.md`
  folders are found.
- Prompts for name (normalized to the convention), description, and visibility — private by default,
  public needs a second explicit confirmation.
- Then a skill picker: **space toggles, enter finalises, nothing pre-ticked, and typing filters the
  list** to the skills whose name contains the query (a ticked skill stays ticked even when the filter
  hides it; `a`/`i` type into the filter rather than select-all/invert). `--yes` or `--json`
  takes every discovered skill.
- Each member's own `owner/repo` is recorded in the manifest, read from the lockfile the `skills` CLI
  wrote when you installed it. A skill kitcrate cannot attribute records `.`, and the command says
  which ones and why.
- Tags `v0.1.0`.

### Manifest mode (point it at a `collection.json`)

- Reads and schema-validates the manifest; an invalid one is a hard stop, never silently reinterpreted
  as discovery.
- Each member is a **reference** or a **local copy**:
  - `source: "owner/repo"` — a reference: consumers install it from that repository. **Nothing is staged
    for it**, and no local folder is needed, so an `owner/repo`-only manifest publishes with just
    `collection.json` + `.gitignore`.
  - `source: "."` (or a local path) — the skill lives here. Discovery locates its folder beside the
    manifest and it is staged; a member whose folder is missing is a named error.
- No picker — the manifest already chose. Visibility is still asked (private under `--yes`/`--json`).
- Tags `v<manifest.version>`.
- Writes a `.gitignore` that ignores `.env` and `.env.*` but keeps `!.env.example`.
- Writes a `README.md` the repository opens on: the install command at the top
  (`npx kitcrate add github:<owner>/<name>@<tag>`, so it installs that release), the skills with the
  repository each
  comes from, the collection's description, and the project and global scopes. A `README.md` you
  already wrote is kept as it stands, is still staged, and kitcrate says so. The description is also
  the new repository's About.
- Stages only `collection.json`, `.gitignore`, `README.md`, and the selected skill folders — never
  `git add .`.
  Refuses outright if the repository already had staged changes, since the commit takes the whole
  index.
- Credential files are unstaged, so they stay on disk and never reach the remote. Secret findings are
  reported and do not block the publish.
- Picks a free remote name: `origin` if it is free, else `github`, else a generated `kitcrate`, `kitcrate-2`, … — the first one not in use. Your remotes are never renamed or removed, and a generated name is reported in the output, so a new repository that is not on `origin` is never a surprise.
- Tags the new repository with the `kitcrate-collection` topic, so a repository that holds a
  `collection.json` can be told apart from an ordinary skill repository. `gh` refusing the topic is
  reported and does not fail the publish. See [Publishing changes](publishing-changes.md).
- Retryable: an index already matching `HEAD` skips the commit, and a `v0.1.0` tag kitcrate itself
  made moves to the new commit. A tag kitcrate did not make is left alone and the publish stops.

## `kitcrate publish [name]`

Publish a **change to a collection that already exists**: add new skills to it, and push local edits
to the members it already carries.

```sh
npx kitcrate publish
npx kitcrate publish web-security --yes
```

| Argument | Meaning |
|---|---|
| `[name]` | The collection to publish. Omitted means ask. An exact name wins outright, a source or `owner/repo` match is used only when it is the single one, and a name that matches nothing prints the close ones ("Did you mean") instead of the whole list. |

- Candidates are every collection in `kitcrate-lock.json` (labelled with its scope) plus every
  repository among the globally installed skills.
- Clones the collection's repository into a temporary directory. **Your working tree is never
  written to.**
- Offers the installed skills it does not already list, with the same picker `create` uses, and
  copies the chosen ones in as `.` members.
- When the collection's own scope has nothing new to offer, the picker falls back to the **globally** installed skills. Only when a person can choose: under `--yes` or `--json` every offered candidate is taken, so the whole global scope is never swept in. A skill the collection already carries is never offered, wherever it was found.
- Copies local changes to members whose source is `.`; for a member served by another repository it
  reports the difference instead, along with where to commit it. See
  [Publishing changes](publishing-changes.md).
- Bumps the patch version, commits as `chore: collection <name> v<version>`, tags `v<version>`, pushes.
- `gh api repos/{owner}/{repo} --jq .permissions.push` decides the destination: with push access, the
  collection's own repository; without it, a new private repository under your account — which also
  gets the `kitcrate-collection` topic.
- Nothing to publish is not a release: if no skill was added and no member changed, no version is
  raised and nothing is pushed.
- Not signed in to GitHub? It offers the login first, and says how to sign in when it cannot ask.
  See [Signing in to GitHub](#signing-in-to-github).
