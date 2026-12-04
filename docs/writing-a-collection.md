---
title: "Writing a collection"
description: "What goes in collection.json, when a member is a copy and when it is a reference, and how to publish it."
---

A collection is a git repository with a `collection.json` at its root. This guide starts from a
folder of skills and ends with something other people can `kitcrate add`.

## Two ways to publish

- **Discover and pick** — `npx kitcrate create path/to/skills` scans a directory, prompts, and writes
  `collection.json` for you. Best when you start from a folder of skills.
- **Publish from a manifest you already wrote** — point create at the file: `npx kitcrate create
  path/to/collection.json`. It validates the manifest and publishes it as written; the manifest
  already chose the members, so there is no discovery and no picker. Best when you composed
  `collection.json` by hand (or assembled it across several repositories).

Both run the same publish gate; see [Commands](commands.md#kitcrate-create-path) for the detail.

## The two ways a member gets its skills

Every entry in `skills` names **where that skill comes from**, and this is the decision that shapes the
rest of the repository:

| `source` | Meaning | The skill's folder is |
|---|---|---|
| `.` | The skill lives in **this collection's repository** | committed here, at `<parent>/<name>/` |
| `owner/repo` | The skill lives in **that repository** | not here — consumers clone that repo for it |

Both are first class. Which you want depends on who owns the skill:

- **You wrote it, and it belongs to this collection** → let kitcrate copy it in, and record `.`.
- **It already lives in its own repository that people find on its own** (aave/skills, vercel-labs/…)
  → record `owner/repo`. The collection is a curated list; the skill keeps its home.
- **It is a private skill you maintain elsewhere?** → record `owner/repo`, and leave indeed
  consumers to get access to that repository.

A single collection can mix the two, and usually should.

## Publishing a new collection

```sh
cd ~/my-skills
npx kitcrate create
```

`create` discovers the skills in that directory — nested `.agents/skills/<name>/SKILL.md` folders
included — and then asks, in order:

1. **Collection name** — normalized to lowercase-alphanumeric-with-hyphens. Unsupported characters are
   refused rather than guessed at.
2. **Description** — one line.
3. **Visibility** — private by default. Public asks again, explicitly, because it cannot be undone
   quietly.
4. **Which skills to include** — space toggles, enter finalises, nothing pre-ticked.

Then it:

- writes a `.gitignore` that ignores `.env` and `.env.*` but keeps `!.env.example`;
- writes `collection.json`;
- `git init`, and stages **only** `collection.json`, `.gitignore`, and the selected skill folders —
  never `git add .`;
- unstages credential files (`.env`, `.env.*`, `.netrc`, `.npmrc`, …) so they stay on disk and never
  reach the push, and scans the files that would be pushed, reporting secret findings without
  blocking;
- commits, tags `v0.1.0`, and runs `gh repo create ... --push`;
- prints the install command.

## Where a new skill's folder goes

When `create` copies a skill into a collection, it puts the folder beside the members that are already
there. If they share a parent directory, that is the one; otherwise `skills/<name>`. A collection you
start from scratch uses `skills/`.

The entry itself is always `"source": "."` for a copied skill, whatever the folder:

```json
{ "source": ".", "skill": "web-recon" }
```

The folder name in the repository does not have to appear in the entry. kitcrate finds the member by
the `name` in its `SKILL.md`, so a skill may live in a folder with a different name.

## Hand-writing a manifest

You can write `collection.json` yourself. Then `create` will validate it with `kitcrate validate`:

```sh
npx kitcrate validate
```

```json
{
  "name": "web-security",
  "version": "0.1.0",
  "description": "Web app security review skills",
  "skills": [
    { "source": ".",                   "skill": "web-recon"   },
    { "source": "acme/web-security",   "skill": "xss-review"  },
    { "source": "other/shared-skills", "skill": "burp-notes", "ref": "v2" }
  ]
}
```

### Rules the schema enforces

| Field | Rule |
|---|---|
| `name` | lowercase, alphanumeric, hyphens between segments: `^[a-z0-9]([-a-z0-9]*[a-z0-9])?$` |
| `version` | semver, e.g. `1.2.0` |
| `description` | non-empty |
| `skills` | at least one entry |
| `skills[].source` | no `://`, no `..`, not absolute, not starting `\` |
| `skills[].skill` | a simple name — no `/`, no `..` |
| `skills[].ref` | optional; non-empty if present |

The `source` rule is the one worth internalising: **a GitHub repository is written `owner/repo`, never
`https://github.com/owner/repo`.** A manifest comes from the network unordered and is handed to an
installer, so it may not name a URL or a path that escapes the repository.

### Keeping the entry shape compatible

`source`, `skill`, and an optional `ref` are deliberately the same three keys skills.sh packs use, so a
manifest can move between the two formats without translation. Do not add keys to an entry.

## Static collection or growing one?

A collection whose members all live under `.` is self-contained: everything it offers is in its
repository, and a consumer installs whatever is committed. Growth means editing the repository, and
uses [`kitcrate publish`](publishing-changes.md).

A collection of `owner/repo` members is a curated list whose content arrives from elsewhere. Growth
means editing `collection.json` to add a line pointing at an existing repository that is not this one.

Both can be mixed. Neither needs a running server: a consumer resolves the manifest from git, and the
commits and the hash in their `kitcrate-lock.json` are the whole record.

## Tips

- **One collection is a coherent choosable unit** — a domain, a stack, a workflow. If two people would
  want to install halves of it separately, that is two collections.
- **Do not add a skill twice under different sources.** Names are what installers key on, and a
  duplicated name has to be disambiguated by hand wherever it is read.
- **Keep `.env.example` up to date** — it is the one env file that publishes.
