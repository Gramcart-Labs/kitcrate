---
title: "Security"
description: "Credential files kept out of the commit, secret findings that never block a publish, and why the two differ."
---

kitcrate publishes to repositories other people install from, so the two things it must never do are
**push a credential** and **run code it did not write**. Both are structural, not a matter of care.

## Credential files are kept out of the commit

Before `create` or `publish` commits, kitcrate looks at the files it is about to track and **unstages
any that are a credential file**, so the file stays on disk and is never part of the commit or the push.

A credential file is one of these names:

| Name | What it is |
|---|---|
| `.env`, `.env.*` | environment files with real values, whatever the suffix |
| `.netrc` | netrc credentials |
| `.npmrc` | npm credentials |
| `.pypirc` | PyPI credentials |
| `credentials` | a generic credential blob |
| `.htpasswd` | htpasswd hash file |

**`.env.example` is the exception**: it is a template with placeholder values, not credentials, so it
publishes. `kitcrate create` writes a `.gitignore` that ignores `.env` and `.env.*` while keeping
`!.env.example`, so a new collection ignores its own real env files from the first commit.

The exclusion is by file name, and it is applied to whatever is tracked. A credential file you already
committed in an earlier commit of a collection is **history**, not something this can remove — if a
repository has one, `create` warns about it before publishing, and the fix is to remove it from history.

## Secret findings never block a publish

After the credential files are unstaged, the files that would still be pushed are **scanned** for
secret-shaped content: private key headers, common API key patterns, and token-shaped strings. The
findings are printed, with a file and a line.

**The scan does not stop the publish.** Findings are reported and the publish goes ahead.

That is deliberate, and the reasoning is the one worth arguing with before changing it:

- **Excluding a credential file prevents something.** It keeps the file out of the commit, which is the
  only point where that can be decided, and the publish has nothing to lose by proceeding without it.
- **A scan finding does not.** A scan is a guess from a pattern. It cannot know whether a string in a
  template, a fixture, a doc example, or a `README` is a secret the author meant to publish or a
  placeholder that looks like one. Refusing on a guessing match means refusing to publish correct
  collections — and once an author has met one false refusal, they route around the check, which is
  worse than not having it.
- **Only the author can decide.** The finding is reported with enough detail to act on. The publish
  proceeding is not a claim that the finding is harmless.

`--allow-secrets` therefore does nothing. It is accepted, so a script written when findings did block
publishes keeps working, and it is ignored.

## The manifest from the network is untrusted

A `collection.json` a consumer fetches came from someone else's repository. It is:

- **parsed with zod**, field by field, before anything reads it. An unknown shape is a reported error
  with the offending fields, not a partial install;
- **refused if a source contains `://`, `..`, or starts with `/` or `\`**. A member is `owner/repo`, a
  ref, or `.` — never a URL, and never a path that climbs out of the repository a consumer thinks they
  are installing from. The refusal is in the schema, so it happens at parse time and cannot be
  anticipated by one command and missed by another;
- **pinned by `commit` and `manifestHash`** in `kitcrate-lock.json`. `kitcrate install` re-resolves the
  collection and compares the hash; a manifest that changed underneath the lock fails loudly rather
  than quietly installing different code.

## Nothing from a collection is executed

Installing a collection installs skills. kitcrate does not run a script, a hook, an install step, or a
post-install step from a collection: there is no such concept in `collection.json`. What lands on disk
is skill folders — instructions, a `SKILL.md`, references, assets — which an agent reads, not a
program the install runs.

Scripts that are *part of* a skill are still scripts that agent may later run. That is why the trust
prompt lists them: the author is being told what is being installed, not that it has been executed.

## Auth is `gh`'s job

kitcrate never stores a token. It shells out to `gh`, which holds its own credentials in its own
store, and to plain `git` with the credentials git already has. Nothing kitcrate writes — the lockfile,
a manifest, its output — carries a credential. Which is also why `gh auth status` has to be clean
before `create` or `publish` can reach GitHub.

## Publishing never deletes

`create` and `publish` add commits and move release tags **kitcrate itself made**. Neither force-pushes,
rewrites earlier history, deletes a branch, or removes a remote that was already configured. A tag
kitcrate did not make is left exactly where it is, and the publish stops instead of moving it.

## What kitcrate cannot protect you from

- **A credential file you committed earlier.** It is in history; `publish` does not rewrite history, and
  a new commit does not remove it.
- **A secret in the content of a skill.** The scan catches patterns and reports them; it does not stop
  the publish, and it cannot know a placeholder from a value.
- **A skill that misbehaves when an agent reads it.** kitcrate decides what is installed, not what an
  agent does with it afterwards.

The first two are the author's to manage. The scan exists to make them visible before the push, not to
decide them.
