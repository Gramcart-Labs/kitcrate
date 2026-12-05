---
title: "Publishing changes"
description: "Push a new skill or a local edit to a collection that already exists, and see where the change lands."
---

`kitcrate create` publishes a collection that does not exist yet. `kitcrate publish` pushes a change
to one that does: a skill you have since written, or an edit you have made to one the collection
already carries.

```sh
npx kitcrate publish                       # choose the collection interactively
npx kitcrate publish web-security          # this one, no question
npx kitcrate publish web-security --yes    # take every new skill, don't ask
```

> `kitcrate update` is the opposite direction — it pulls a published collection *into* your project.
> `publish` pushes your work *out*.

## What it does

1. **Finds the collections you could publish.** Candidates are every collection in the project's
   `kitcrate-lock.json`, labelled with the scope its skills were installed at, plus every repository
   among your globally installed skills. A global collection has no lockfile of its own —
   `kitcrate-lock.json` always lives in the project that asked for it — so the repository it came from
   is the only record of it, and that is what is listed.
2. **Clones the chosen collection into a temporary directory.** **Your working tree is never written
   to.** Publish only ever edits the temporary clone and pushes it.
3. **Puts the clone on the ref you installed from** — the branch, as a local branch, so a tag you
   already published is not collided with. A lockfile entry may name a tag; a tag is a release, not a
   place to build the next one, so the release is built from the default branch instead and the
   command says so.
4. **Compares the local skills with the collection.** It finds two things:
   - installed skills the collection does not list yet — **new members**, offered in the same picker `create` uses (names only, an empty box that becomes a green tick, nothing pre-ticked); when the collection's own scope has nothing new, the globally installed skills are the next place it looks. Only when a person can choose: under `--yes`, `--json`, or a non-TTY run every offered candidate is taken, so the whole global scope is never swept in;
   - existing members whose local folder differs from their folder in the repository — **local
     changes**.
5. **Copies both into the clone.** A picked skill becomes a member with `source: "."`, meaning "this
   collection". An edit to an existing member replaces its folder in the clone.
6. **Bumps the patch version** (`0.1.0` → `0.1.1`), commits as `chore: collection <name> v<version>`,
   tags `v<version>`, and pushes.

`--yes`, `--json`, and a non-TTY run take every new skill without the picker.

## Only a `.` member is updated from your local copy

A member whose manifest entry names another repository is installed by consumers **from that
repository**. Rewriting its folder inside the collection repository would change nothing for them —
they never read it from there. So `publish` reports those differences instead of copying them, naming
the file that differs and the repository the change belongs in:

```text
left alone:
  - xss-review: its manifest source is acme/web-security, so consumers install it
    from that repository. Commit the change there (xss-review/references/notes.md in
    that repository); changing its folder in this collection would change nothing
    for them
```

Copy it and push it to `acme/web-security` instead. `publish` in *that* repository will pick it up,
because there it is a `.` member.

## Where it goes

```sh
gh api repos/{owner}/{repo} --jq .permissions.push
```

| Answer | Destination |
|---|---|
| `true` | The collection's own repository, on the branch you installed from. Your `origin` is left alone. |
| `false`, or the source is not a GitHub repository | A **new** repository under your own GitHub account, named after the collection, **private** unless you explicitly ask for public. |

In the second case the old repository stays as `origin` in the clone and the new one is added under a free name: `github` when `origin` is taken, and a generated `kitcrate`, `kitcrate-2`, … when both are. kitcrate never renames or removes a remote that was already there, and it reports the name it chose — a new repository that is not on `origin` is stated rather than left to be discovered.

## Every new repository is tagged as a collection

A repository kitcrate creates — by `kitcrate create`, or by `publish` publishing to a new one — is
tagged with the `kitcrate-collection` topic:

```sh
gh repo edit acme/web-security --add-topic kitcrate-collection
```

The collection's own repository is not touched when you have push access to it, because a topic is
not a change to the collection. `gh` refusing the topic is reported; it does not fail the publish.

## Nothing to publish is not a release

If no skill is added and no member changed, no version is raised and nothing is pushed. `--yes` on a
collection you have not touched is a no-op, not an empty `v0.1.2`.

```sh
$ npx kitcrate publish web-security --yes
Nothing to publish: web-security v0.1.1 is up to date.
```

`--json` reports `"published": false` in that case.

## Credentials never travel

The same gate `create` runs, run before this commit:

- Credential files (`.env`, `.env.*`, `.netrc`, `.npmrc`, `.pypirc`, `credentials`, `.htpasswd`) are
  **unstaged**, so they stay on disk and are never pushed. `.env.example` is a template transaction
  and does publish.
- The files that would be pushed are scanned for secret-shaped content — private keys, common API
  key and token patterns — and the findings are printed.
- **Findings never block the publish.** The scan is a warning, not a gate. Only credential *files* are
  kept out of the commit.

See [Security](security.md) for why the two are treated differently.

## When it fails

| Symptom | Cause |
|---|---|
| `No collections to publish.` | Neither the lockfile nor the global skills record a collection. `add` one, or `create` one. |
| `More than one collection is installed; name the one to publish.` | Under `--yes` kitcrate will not guess. Pass the name. |
| `No installed collection named "..."` | The argument matches no recorded name or source. The message lists what is known. |
| `This repository has no collection.json` | The source is not a collection. |
| `Nothing was left to commit after the publish gate` | Every candidate file was a credential file that the gate refused. |
| `kitcrate did not make that tag` | A tag kitcrate would have to move was created by someone else; it will not move it. Move it yourself with `git tag -f ...` once you are sure. |

Exit codes: `0` success, `1` a reported failure, `130` a cancelled prompt.
