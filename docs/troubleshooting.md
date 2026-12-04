---
title: "Troubleshooting"
description: "The failures you are likely to hit, what each one means, and what to do about it."
---

## kitcrate refuses to start: a tool is missing

```
kitcrate create cannot run:
  - git: `kitcrate create` needs it to commit the collection and tag its release
    Install it from https://git-scm.com/downloads, then retry.
```

This is kitcrate's preflight, not a crash. It checks for `git` and `gh` **before** it does anything, so
nothing was cloned, committed, tagged, or pushed.

Which commands need which:

| Command | Needs |
|---|---|
| `add`, `install`, `update`, `remove` | `git` |
| `create`, `publish` | `git` and `gh` |
| `list`, `validate` | neither |

Install what it names, then retry. For `gh`:

```sh
gh auth login
gh auth status     # should report a logged-in account
```

`kitcrate list` and `kitcrate validate` never need either tool, so they remain usable on a machine
where the publishing tools are not set up.

## `gh auth status` fails, or "Failed to create GitHub repo"

kitcrate does not hold a token. Everything GitHub-side is `gh`'s own authentication.

```sh
gh auth status
gh auth login
```

If `gh` works but the repository is on an organisation, check that the token carries the `repo`
scope and that you may push there:

```sh
gh api repos/<owner>/<repo> --jq .permissions.push
```

`publish` uses exactly that call. `true` updates the collection's repository; `false` (or a
non-GitHub source) publishes to a new repository under your account instead.

## `kitcrate publish`: nothing happened

```
Nothing to publish: web-security v0.1.1 is up to date.
```

No skill was added and no member changed, so there was no release to make. Check that:

- the skill you meant to add is **installed** in the collection's scope — `kitcrate list` shows what
  kitcrate can see, and `publish` only offers installed skills. An uninstalled skill has no folder to
  copy.
- your edit is in a member whose source is `.`. A member served by another repository is not updated
  from this one; `publish` says so and names the repository to commit it in.

## `kitcrate publish`: "left alone", with a reason

```
left alone:
  - xss-review: its manifest source is acme/web-security, so consumers install it
    from that repository. ...
```

The collection you published does not own that skill. Consumers fetch `xss-review` from
`acme/web-security`, so the copy in *this* repository is never read. Commit the change in
`acme/web-security` and run `kitcrate publish` there, where the skill is a `.` member.

## "More than one collection is installed; name the one to publish."

Under `--yes` (or `--json`, or a piped run) kitcrate will not pick one of several candidates for you.
Name it, as the next line of the message lists:

```sh
npx kitcrate publish web-security
```

The same applies interactively: with more than one candidate you get a picker rather than a guess.

## "No installed collection named ..." / "No collections to publish"

`publish` only works on a collection that **already exists**, and it finds one through:

- `kitcrate-lock.json` in the project (with the scope its skills were installed at), or
- the global `skills` lockfile, for skills installed with `--global`.

A collection you have only ever written locally, and never installed, is not visible to `publish`.
Publish it the first time with `kitcrate create`.

## `kitcrate update` refuses with "Use --yes to proceed"

Any member removed by the new manifest, or any change to the manifest hash, is destructive enough to
need `--yes`. Read what is listed and pass the flag when it is what you meant:

```sh
npx kitcrate update
npx kitcrate update web-security --yes
```

## `kitcrate install` fails on a mismatched `manifestHash`

That is the check doing its job: the collection at its ref is not the one the lockfile pinned. Either
take the change deliberately —

```sh
npx kitcrate update web-security
```

— or find out what moved. If the collection's author force-pushed a mutable ref, the fix on their side
is publish releases under tags, not to reuse a branch, and pin the collection with `@v1.2.0`.

## `kitcrate update` changes nothing on a collection I pinned

Expected. `update` re-resolves the same ref it was added with, so a collection added as `@v1.2.0`
re-resolves to `v1.2.0`. To move to a newer tag:

```sh
npx kitcrate remove web-security
npx kitcrate add github:acme/web-security@v1.3.0
```

Pinning is a choice to stop moving; unpinning it is a choice too.

## A skill I added shows the collection's repo as its source

`Source:` comes from what the `skills` package recorded when it installed the skill, and kitcrate
displays it rather than keeping a second copy. A skill shows `not recorded in skills-lock.json` when:

- it was written by hand in `.agents/skills/`, not installed by `skills`, or
- it was copied into a collection as a `.` member, so its repository *is* the collection.

Both are accurate, not a bug.

## `kitcrate validate` warns about a source it cannot reach

`validate` resolves each remote source to confirm the skill is there. A warning means the
repository or skill could not be fetched — usually no network, a private repository your `gh` cannot
see, or a branch that has since been renamed. It is a warning rather than an error on purpose: the
manifest is still structurally valid, and a collection can legitimately point at a repository you do
not have access to.

A member with `source: "."` resolves beside the manifest itself and never touches the network.

## `kitcrate list` is slow

Reading the **global** scope is the expensive half — it measures a copy of every skill for every agent
on the machine, and costs seconds where the project scope costs milliseconds. `kitcrate list`
reads only the scopes your collections actually use, so a project-only project does not pay for the
global scan. If you do have a global collection, the spinner covers the wait; `--json` runs are
skipped by design.

## I deleted a skill and `kitcrate remove` reported it

`remove` only deletes what kitcrate installed, and only while the skill's `skills-lock.json` entry
still matches what it installed. If you edited the skill, or reinstalled it with `skills add`, the
entry no longer matches and kitcrate leaves the copy alone. Remove it yourself:

```sh
skills remove <name>
```

## Getting more detail

```sh
kitcrate <command> --debug     # stack trace on error
kitcrate <command> --json      # machine-readable output
```
