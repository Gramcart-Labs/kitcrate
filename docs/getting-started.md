---
title: "Getting started"
description: "Install kitcrate, install your first collection, keep it up to date, and remove it again."
---

## Requirements

- **Node.js `>=22.20.0`.** kitcrate depends on the `skills` package, which requires this.
- **`git`** on `PATH` — kitcrate shells out to it rather than reimplementing it.
- **`gh`** ([GitHub CLI](https://cli.github.com)) on `PATH`, authenticated — needed by `create`, `publish`, and the sign-in commands. Either `gh auth login` or `kitcrate login` provides that login.

kitcrate checks for these before a command does any work, and says which one is missing and how to
get it. `kitcrate list` and `kitcrate validate` need neither.

```sh
npx kitcrate whoami    # the account kitcrate acts as, or exit 1 when there is none
npx kitcrate login     # GitHub's device flow; does not need a gh login first
```

## Install

```sh
npm install -g kitcrate
# or
pnpm add -g kitcrate
```

A **global** install also installs the Agent Skill that teaches a coding agent to use this CLI: it lands in `~/.agents/skills/kitcrate`, and a later install updates it in place rather than adding a second copy. Adding kitcrate to a project's dependencies does not install it, because that says nothing about wanting a skill in that project. `KITCRATE_NO_SELF_SKILL=1` opts out.

## Install a collection

A collection is a git repository with a `collection.json` at its root. Install one by its
`owner/repo`:

```sh
cd my-project
npx kitcrate add acme/web-security
```

You will be asked where the skills should go:

- **This project** — into `my-project/.agents/skills`. The default.
- **Globally** — into `~/.agents/skills`, shared by every project on the machine.

The choice is recorded per collection in `kitcrate-lock.json`, which you should commit. Every later
kitcrate command reads it from there, so nobody has to remember which collection went where.

To skip the question:

```sh
npx kitcrate add acme/web-security --yes        # this project
npx kitcrate add acme/web-security --global     # globally
```

A collection also takes an optional git ref. This is how you pin one:

```sh
npx kitcrate add github:acme/web-security@v1.2.0
```

## See what you have

```sh
npx kitcrate list
```

One block per collection you installed, with its skills beneath it:

```text
web-security (acme/web-security)

Skills:
- account-activity (from aave/skills)
- xss-hunt

Agents: Claude Code, Codex, Gemini CLI, GitHub Copilot, OpenCode +2 more
```

The heading is the collection and its source. A skill names its own repository in parentheses when
that differs from the collection's — a collection can gather skills from several repositories, and it
is the skill's own repo you
fix a bug in.

Add `--json` for a machine-readable version.

## Keep it up to date

```sh
npx kitcrate update              # every collection
npx kitcrate update web-security # just one
```

This re-resolves each collection's ref and compares the new `collection.json` with the one you have
locked. New member skills are installed, dropped ones are removed, and the lock entry is rewritten.

`update` refuses to remove skills without `--yes`, so a destructive change is never silent:

```sh
npx kitcrate update --yes
```

## Start over somewhere else

Commit `kitcrate-lock.json`. On another machine, or after a fresh clone:

```sh
npx kitcrate install
```

This restores every collection into the scope it was installed at and checks each one's
`manifestHash`, so a collection that changed underneath you fails loudly instead of quietly
installing something else.

## Remove a collection

```sh
npx kitcrate remove web-security
```

kitcrate deletes only the skills **it** installed. A skill that was already there when you added the
collection, or that another collection also claims, stays. See [Concepts](concepts.md#ownership).

## Next

- Publishing your own collection: [Writing a collection](writing-a-collection.md).
- Adding skills to a collection later: [Publishing changes](publishing-changes.md).
- Every option: [Commands](commands.md).
