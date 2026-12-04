# The files kitcrate reads and writes

Two files matter. One says what a collection *offers*; the other says what a project *installed*.

## `collection.json` — the manifest

At the root of a collection's repository. Written by the author, never by a consumer.

```json
{
  "name": "web-security",
  "version": "1.2.0",
  "description": "Web app security review skills",
  "skills": [
    { "source": ".",                   "skill": "web-recon"   },
    { "source": "acme/web-security",   "skill": "xss-review"  },
    { "source": "other/shared-skills", "skill": "burp-notes", "ref": "v2" }
  ]
}
```

| Field | Rule |
|---|---|
| `name` | lowercase, alphanumeric, hyphens between segments: `^[a-z0-9]([-a-z0-9]*[a-z0-9])?$` |
| `version` | semver, e.g. `1.2.0` |
| `description` | non-empty; it also becomes the GitHub repository's About text |
| `skills` | at least one entry |
| `skills[].source` | `.` for this collection, or `owner/repo` for another repository. **No `://`, no `..`, no absolute path** — a GitHub source is written `owner/repo`, never as a URL |
| `skills[].skill` | a simple name: no `/`, no `..` |
| `skills[].ref` | optional; branch, tag, or commit in that source |

A member's `source` is the **skill's own** repository. That is what lets one collection gather skills
from many repositories, and what makes each skill install from wherever it is actually maintained.

## `kitcrate-lock.json` — what this project installed

At the root of the consuming project. Committed. Written only by `add`, `install`, `update`, and
`remove`.

```json
{
  "version": 1,
  "collections": {
    "web-security": {
      "source": "github:acme/web-security",
      "ref": "v1",
      "commit": "9f3a1c2...",
      "manifestHash": "sha256-ab12...",
      "skills": ["web-recon", "xss-review"],
      "preexisting": [],
      "scope": "project"
    }
  }
}
```

| Field | Meaning |
|---|---|
| `source` | The source as recorded: `github:owner/repo`, a git URL, or a local path |
| `ref` | The ref it was resolved at; `HEAD` when none was given |
| `commit` | The pinned commit. Pins the exact `collection.json` that was resolved |
| `manifestHash` | `sha256-` and the digest of that `collection.json`'s bytes. `install` verifies it |
| `skills` | Member skills, **by name only**. Each skill's own source and hash live in `skills-lock.json` |
| `preexisting` | Members that were already installed when the collection was added. `remove` never deletes these |
| `scope` | `project` or `global` — where this collection's skills went |

`skills-lock.json` sits beside it and belongs to the `skills` package. **Do not write it.** Read skill
provenance through the `skills` API.

## Install scopes

| Scope | Directory | Shared with |
|---|---|---|
| `project` (default) | `<project>/.agents/skills` | that project only |
| `global` | `~/.agents/skills` | every project on the machine |

`kitcrate-lock.json` always lives in the project, even for a global collection. A skill counts as
already installed only **at the same scope**.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Success. Also: a valid manifest whose only findings are warnings, a `list` with nothing installed, a `publish` with nothing to publish, and `--help` |
| `1` | A reported failure: bad arguments, an unreachable source, a missing tool, a refusal, a hash mismatch. Also a bare `kitcrate` with no arguments |
| `130` | A prompt was cancelled |

No stack trace is printed for `1` unless `--debug`.

## Environment

| Variable | Effect |
|---|---|
| `DISABLE_TELEMETRY=1`, `DO_NOT_TRACK=1` | Honoured by the `skills` package. kitcrate sends none of its own |
| `XDG_CACHE_HOME` | Where the cached global skill listing lives, under `kitcrate/` |
| `XDG_STATE_HOME` | Where the global `skills` lock file lives, under `skills/` |
| `KITCRATE_NO_CACHE=1` | Skip the listing cache entirely |
| `KITCRATE_CACHE_TTL_MS` | How long a cached listing is trusted (default 3600000) |
| `KITCRATE_GITHUB_CLIENT_ID` | Override the GitHub OAuth app id used by `login` |

There is no token environment variable kitcrate looks for beyond `GH_TOKEN` / `GITHUB_TOKEN`, which
`gh` itself prefers. kitcrate stores its own login in the OS keychain, or in a `0600` file under
`~/.config/kitcrate` when no keychain answers.
