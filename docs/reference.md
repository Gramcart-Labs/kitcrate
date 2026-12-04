---
title: "Reference"
description: "File formats, exit codes, environment variables, and the layout kitcrate writes to disk."
---

## File formats

### `collection.json` — the manifest

At a collection repository's root. Written by the author, read by every installer.

```json
{
  "name": "web-security",
  "version": "0.1.0",
  "description": "Web app security review skills",
  "skills": [
    { "source": ".",                 "skill": "web-recon"  },
    { "source": "acme/web-security", "skill": "xss-review" },
    {
      "source": "other/shared-skills",
      "skill": "burp-notes",
      "ref": "v2"
    }
  ]
}
```

| Field | Type | Required | Rule |
|---|---|---|---|
| `name` | string | ✓ | `^[a-z0-9]([-a-z0-9]*[a-z0-9])?$` |
| `version` | string | ✓ | semver, e.g. `1.2.0` |
| `description` | string | ✓ | non-empty |
| `skills` | array | ✓ | at least one entry |
| `skills[].source` | string | ✓ | no `://`, no `..`, not absolute, not starting `\` |
| `skills[].skill` | string | ✓ | simple name: no `/`, no `..` |
| `skills[].ref` | string | — | non-empty if present |

Kitcrate writes 2-space indent, sorted keys, and a trailing newline.

### `kitcrate-lock.json` — the lockfile

At a consuming project's root. Written by `add`, `install`, `update`, and `remove` only. Commit it.

```json
{
  "version": 1,
  "collections": {
    "web-security": {
      "source": "github:acme/web-security",
      "ref": "v1",
      "commit": "9f3a1c2b7d4e8f0a1c2b3d4e5f",
      "manifestHash": "sha256-ab12cd34",
      "only": ["web-recon", "xss-review"],
      "skills": ["web-recon", "xss-review"],
      "preexisting": ["xss-review"],
      "scope": "project"
    }
  }
}
```

| Field | Type | Meaning |
|---|---|---|
| `version` | `1` | The format. An unknown version fails with a message, and is never silently rewritten. |
| `collections` | object | Keyed by collection name. |
| `collections[].source` | string | The source as recorded — e.g. `github:acme/web-security`, a git URL, or a local path. |
| `collections[].ref` | string | The ref it was resolved at. `HEAD` when none was given. |
| `collections[].commit` | string | The pinned commit. Empty for a local source that is not a git repository, since there is no commit to pin. |
| `collections[].manifestHash` | string | `sha256-` and the digest of the exact `collection.json` resolved. |
| `collections[].only` | string[] | Optional filter: the only members that were installed. |
| `collections[].skills` | string[] | Member skills by **name only**. |
| `collections[].preexisting` | string[] | Members that were installed before the collection was added, and that `remove` must never delete. |
| `collections[].scope` | `"project"` \| `"global"` | Where the collection's skills went. Defaults to `"project"`. |

`skills-lock.json` sits beside it, owned by the `skills` package — it is the per-skill record
(source, commit, file hash) that `kitcrate-lock.json` deliberately does not duplicate. Both are
committed.

Kitcrate writes the lockfile atomically (a temporary file plus a rename), so an interrupted write
leaves the previous one intact rather than half of the new one.

### Where the `skills` lockfiles live

| Scope | File |
|---|---|
| project | `<project>/skills-lock.json` |
| global | `$XDG_STATE_HOME/skills/.skill-lock.json`, else `~/.agents/.skill-lock.json` |

The global one is where `kitcrate list` learns a global skill's original repository, and where
`kitcrate publish` finds globally installed skills to offer.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Success. Also a `validate` run whose only findings are warnings, `list` on an empty project, `publish` with nothing to publish, and `--help`. |
| `1` | A reported failure — bad arguments, unresolvable source, a missing required tool, a refusal, a non-matching `manifestHash`. Also a bare `kitcrate` with no arguments, which prints usage. |
| `130` | A prompt was cancelled (Ctrl-C, or Escape where the prompt offers it — clack's cancel symbol). |

No stack trace is printed for `1` unless `--debug` is given.

## Environment

| Variable | Effect |
|---|---|
| `DISABLE_TELEMETRY=1` | Honoured by the `skills` package. kitcrate sends no telemetry of its own. |
| `DO_NOT_TRACK=1` | Same. |
| `XDG_STATE_HOME` | Where the global `skills` lockfile lives, under `skills/`. |
| `HOME` | Base for `~/.agents/skills` and the global lockfile. |

No kitcrate-specific environment variable exists. There is no token variable: GitHub access is `gh`'s,
read from `gh`'s own credential store.

## On-disk layout

A consuming project:

```
my-project/
  .agents/
    skills/
      account-activity/
        SKILL.md
  kitcrate-lock.json        <- kitcrate owns this
  skills-lock.json          <- the skills package owns this
```

A collection repository:

```
my-skills/
  collection.json
  .gitignore                <- written by kitcrate create
  skills/
    web-recon/
      SKILL.md
```

A global install puts the skills under `~/.agents/skills/` instead, and leaves both lockfiles in the
project that asked for them.

## Temporary directories

`create` writes **in place**, into the directory it is given. That directory is assumed to be where
your skills already live: it runs `git init`, adds `.gitignore`, and commits there. It uses no
temporary directory, and copies nothing.

Everything that clones someone else's repository does so in a temporary directory and removes it when
the run ends:

| Command | Directory |
|---|---|
| `publish` | `$TMPDIR/kitcrate-publish-*` — the collection's clone |
| `resolveCollection` (used by `add`, `install`, `update`, `validate`) | `$TMPDIR/kitcrate-resolve-*` — a manifest fetch |

Those are created with the platform's `mkdtemp`, so they are private to the user and unique.

## Settings kitcrate writes

| File | When | Content |
|---|---|---|
| `.gitignore` | `create` (via `ensureEnvIgnoreRules`) | A block after the marker `# kitcrate: environment files may contain secrets` ignoring `.env` and `.env.*`, keeping `!.env.example`. Appended last, so it wins over an earlier `.env.*` rule. If the block already exists unchanged, the file is not touched. |
| git tag | `create` | `v0.1.0`. |
| git tag | `publish` | `v<version>` at the bumped patch. |
| git commit | `create` | `chore: initial collection <name> v0.1.0`. |
| git commit | `publish` | `chore: collection <name> v<version>`. |

The two commit subjects are how kitcrate recognises its own commits, and therefore tags it may move
on a later run. A tag on any other commit is left alone.

## The name convention

Names are lowercase, alphanumeric, with hyphens between segments:

```
^[a-z0-9]([-a-z0-9]*[a-z0-9])?$
```

Before a name is written, the author's input is **parsed** into it: trimmed, lowercased, whitespace
runs become hyphens, repeated and edge hyphens collapse. Characters outside `[a-z0-9-]` are not guessed
at — they raise the convention error, and the prompt refuses the input. The schema still rejects an
invalid name from anywhere else, so the published contract stays strict.

Under `--yes` and `--json`, the name comes from the folder name, normalized the same way.
