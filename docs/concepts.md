---
title: "Concepts"
description: "Skill, collection, manifest, lockfile, install scope, and the ownership rules that decide what gets deleted."
---
Five words carry the whole design. Get these and everything else follows.

## Skill

A folder containing a `SKILL.md` with frontmatter:

```markdown
---

name: account-activity
description: An account's history on a lending protocol
---

Instructions for the agent go here.
```

The skill's directory name does not have to match `name`, but conventionally it does. The `skills`
CLI installs skills for 75+ agents, each into its own directory — Claude Code, Codex, Gemini CLI, and
so on.

kitcrate never parses `SKILL.md` itself. Discovery, frontmatter parsing, agent detection, and
installing all belong to the `skills` package, and every kitcrate path that touches them goes through
the adapter in `src/skills/` rather than reimplementing them. If a `skills` release changes how a
skill is read, kitcrate picks that up by updating one dependency.

## Collection

A git repository (or a subfolder of one) with a **`collection.json`** at its root. One collection is
one repository, by default.

A collection is a *list of skill references*, not a copy of the skills. It can gather members from
`itself and from other repositories, which is what lets a topic collection — "web security", say —
be assembled from skills that live wherever their authors keep them.

A collection does not track its own membership over time. It says what it offers; what a particular
project installed is recorded in that project's lockfile.

## Manifest

**`collection.json`** — the file that defines a collection registration. It lives at the collection's
repository root and is written by the collection's author.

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

Each member is three things:

| Key | Meaning |
|---|---|
| `source` | Where the skill lives. `.` means **this collection's own repository**. `owner/repo` means that repository. |
| `skill` | The skill's name — the `name` in its `SKILL.md`. |
| `ref` | Optional. A branch, tag, or commit in that source. Absent means the collection's ref, or the source's default branch. |

Rules the schema enforces:

- `name` is lowercase alphanumeric with hyphens between segments: `^[a-z0-9]([-a-z0-9]*[a-z0-9])?$`.
  It is normalized from what the author types before it is written; anything with unsupported
  characters is refused when authoring, not silently guessed at.
- `version` is semver, e.g. `1.2.0`.
- `description` is non-empty.
- `skills` holds at least one entry.
- A `source` may not contain `://`, `..`, or start with `/` or `\`. **That is why a GitHub source is
  written `owner/repo` and never as a URL** — it is what makes a manifest safe to fetch and hand to an
  installer.

The entry shape (`source`, `skill`, optional `ref`) matches skills.sh packs, so the formats stay
compatible.

## Lockfile

**`kitcrate-lock.json`** — written by kitcrate in the *consumer's* project, committed, and never
hand-edited.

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
      "skills": ["web-recon", "xss-review"],
      "preexisting": ["xss-review"],
      "scope": "project"
    }
  }
}
```

It answers a different question from the manifest: not "what does this collection offer?", but
**"which collections are installed here, at what version, and which skills belong to each?"**

It records your intent (`source`, `ref`, `only`) as well as the resolved state (`commit`,
`manifestHash`, `skills`). There is no separate project manifest — this file is both.

- **Only the consuming commands write it**: `add`, `install`, `update`, `remove`. The publishing
  commands never do so. A publisher creates a `collection.json`; a consumer gets a
  `kitcrate-lock.json`.
- **`commit` and `manifestHash` pin the exact `collection.json` that was resolved.** They are what
  let `update` diff old against new, and what `install` verifies.
- **`manifestHash` is `sha256-` followed by the SHA-256 hex digest of the raw bytes of the
  `collection.json` file**, so it catches any byte-level change, formatting included.
- **`skills` lists member names only.** Each skill's own source, commit, and file hash live in
  `skills-lock.json`, which the `skills` package owns. One source of truth; both files go in the
  commit.
- **`preexisting`** records member skills that were already installed when the collection was added,
  so `remove` knows never to delete them.
- **`scope`** is where the collection's skills went: `project` or `global`. It defaults to `project`.

Kitcrate writes this file with sorted keys, 2-space indent, and a trailing newline, so diffs stay
readable. An unknown `version` fails with a message naming it — kitcrate never silently wipes or
rewrites a lockfile it does not understand.

## Scope

A collection is installed either **into the project** or **globally**, and the choice is remembered
per collection:

| Scope | Directory | Shared |
|---|---|---|
| `project` (default) | `<project>/.agents/skills` | with that project only |
| `global` | `~/.agents/skills` | with every project on the machine |

`kitcrate add` asks once and records the answer in the lockfile. Every later command —
`install`, `update`, `remove` — follows it, so you never have to say "global" twice.

`kitcrate-lock.json always lives in the project, even for a global collection. A global collection
has no lockfile of its own; the project that asked for it keeps the record.

## Ownership

Because two collections can claim the same skill, and because a skill can be installed without
kitcrate at all, "which skills may `remove` delete?" needs an explicit answer.

kitcrate deletes a skill only when **all** of these hold:

1. It is in the collection's `skills` list.
2. It is **not** in the collection's `preexisting` list — it wasn't already installed when you added
   the collection.
3. No other installed collection claims it.
4. Its `skills-lock.json` entry still matches what kitcrate installed.

If (4) fails — because you later ran `skills add` on it, or edited it in a way that changed its
recorded hash — the skill is left in place and reported. A skill in `skills-lock.json` that no
collection lists is a direct install, and kitcrate never touches it.

A skill counts as already present only at the *same scope*. The same skill can exist both in a
project and globally, so a check that ignored scope would make a global `add` silently install
nothing.

## The two lockfiles

| File | Written by | Holds |
|---|---|---|
| `skills-lock.json` | the `skills` package | which skills are installed, from which repository, at which commit, and their file hashes |
| `kitcrate-lock.json` | kitcrate | which collections are installed, at which version, and which skills belong to each |

kitcrate never writes `skills-lock.json` directly. It goes through the `skills` API, so `skills` stays
the owner of its own format.
