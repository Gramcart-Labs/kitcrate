---
title: "kitcrate"
description: "Collections of agent skills: publish them to GitHub, install a whole set into a project, and keep it updated."
---

kitcrate is a collections layer on top of [Vercel Labs' `skills` CLI](https://github.com/vercel-labs/skills).
The `skills` CLI installs one skill at a time; kitcrate lets you publish a set of skills together as a
*collection*, install the whole set into a project with one command, and keep it updated.

Git is the backend. There is no server and no registry — a collection is a repository, and GitHub access goes through the [`gh` CLI](https://cli.github.com/), signed in either by `kitcrate login` or by `gh` itself.

## Contents

| Guide | What it covers |
|---|---|
| [Getting started](getting-started.md) | Install kitcrate, install your first collection, publish your own |
| [Concepts](concepts.md) | Skills, collections, the manifest, the lockfile, install scope |
| [Commands](commands.md) | Every command, its arguments, options, and what it changes |
| [Writing a collection](writing-a-collection.md) | What goes in `collection.json`, how members resolve, how to publish |
| [Publishing changes](publishing-changes.md) | `kitcrate publish`: adding skills to a collection that already exists, and where the change lands |
| [Security](security.md) | Credential files, the secret scan, and what kitcrate refuses to push |
| [Reference](reference.md) | File formats, exit codes, environment variables, and the on-disk layout |
| [Troubleshooting](troubleshooting.md) | The failures you are likely to hit, and what each one means |

## Getting the CLI

```sh
npm install -g kitcrate
# or
pnpm add -g kitcrate
```

Requires **Node `>=22.20.0`** — kitcrate depends on the `skills` package, which requires it — and the
**`gh` CLI** authenticated against GitHub for anything that talks to a remote:

```sh
gh auth status
```

## The five commands you will use most

```sh
npx kitcrate add github:acme/web-security   # install a collection into this project
npx kitcrate list                            # what is installed, and where it came from
npx kitcrate update                          # pull the latest from every collection
npx kitcrate create                          # publish a brand-new collection
npx kitcrate publish                         # push a change to a collection that already exists
```

The full set is `add`, `install`, `update`, `remove`, `list`, `validate`, `create`, `publish`, plus the three sign-in commands `login`, `logout`, and `whoami` — see [Commands](commands.md). A global install also drops an Agent Skill into `~/.agents/skills/kitcrate` that teaches a coding agent to use the CLI.
