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
| `KITCRATE_NO_CACHE=1` | Bypass the cache in front of the global skill listing and pay for the scan every time. |
| `KITCRATE_CACHE_TTL_MS` | How long a cached global listing stays usable, in milliseconds. Default `3600000`, one hour. |
| `KITCRATE_NO_SELF_SKILL=1` | Do not install the Agent Skill that ships with kitcrate. |
| `KITCRATE_CONFIG_DIR` | Directory for the stored token and kitcrate's own settings. Setting it also forces the private file instead of the keychain, which is what a headless machine wants. Defaults to `$XDG_CONFIG_HOME/kitcrate`, else `~/.config/kitcrate`. |
| `KITCRATE_GITHUB_CLIENT_ID` | The GitHub App client id the device flow signs in with. Public by design — the flow never sends a client secret — and overridable to run kitcrate against an app of your own. |
| `GH_TOKEN`, `GITHUB_TOKEN` | What `gh` and `git` authenticate with, and what kitcrate reads first. A token here wins over the one `kitcrate login` stored, which is the usual reason a fresh login appears to be ignored. |
| `DISABLE_TELEMETRY=1` | Honoured by the `skills` package. kitcrate sends no telemetry of its own. |
| `DO_NOT_TRACK=1` | Same. |
| `XDG_STATE_HOME` | Where the global `skills` lockfile lives, under `skills/`. |
| `XDG_CACHE_HOME` | Base for kitcrate's cache directory, under `kitcrate/`. Defaults to `~/.cache`. |
| `HOME` | Base for `~/.agents/skills`, the global lockfile, and the default cache and config directories. |

The two cache variables matter because listing the global scope is the slowest thing kitcrate does: the `skills` package measures every skill once for every agent that holds it, which costs seconds on a small machine and minutes on a large one. The cache entry is used only while a fingerprint of the lockfiles and of every agent's skills directory still matches, so adding or removing a skill invalidates it, and the lifetime catches an edit that touches no directory at all.

## On-disk layout

A consuming project:

```text
my-project/
  .agents/
    skills/
      account-activity/
        SKILL.md
  kitcrate-lock.json        <- kitcrate owns this
  skills-lock.json          <- the skills package owns this
```

A collection repository:

```text
my-skills/
  collection.json
  .gitignore                <- written by kitcrate create
  skills/
    web-recon/
      SKILL.md
```

A global install puts the skills under `~/.agents/skills/` instead, and leaves both lockfiles in the
project that asked for them.

kitcrate's own state, outside any project:

```text
~/.config/kitcrate/
  credentials.json         <- only when the machine has no usable keychain; mode 0600

~/.cache/kitcrate/
  <entry>.json             <- the cached global listing, valid while its fingerprint matches
```

Both directories honour `XDG_CONFIG_HOME` and `XDG_CACHE_HOME`, and `KITCRATE_CONFIG_DIR` overrides the first outright.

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

```text
^[a-z0-9]([-a-z0-9]*[a-z0-9])?$
```

Before a name is written, the author's input is **parsed** into it: trimmed, lowercased, whitespace
runs become hyphens, repeated and edge hyphens collapse. Characters outside `[a-z0-9-]` are not guessed
at — they raise the convention error, and the prompt refuses the input. The schema still rejects an
invalid name from anywhere else, so the published contract stays strict.

Under `--yes` and `--json`, the name comes from the folder name, normalized the same way.
