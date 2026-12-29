# The private content repository

This repository (`soro`) is **public**. Approved course content is not: it lives in a separate
**private** repository, `soro-content` (tasks T157). Nothing approved for learners is ever
committed here.

## What lives where

| Where                    | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `soro` (public)          | `content/languages/` (every language bundle, including `zz-synthetic`), `content/policy/`, `content/keys/` (public release keys only), `content/fixtures/` (dev and test courses, never shipped), every schema in `content-schema/`, and all code.                                                                                                                                                                                                                                                                                                                            |
| `soro-content` (private) | `content/courses/<courseId>/`: the approved courses (`course.json`, `lessons.json`, `exercises.json`, `items.json`, `learning-items.json`, `tips.json`, `pack-versions.json`, `media/`). Also, per course, its plan (`plan.json`), sentences (`sentences.json`) and spot checks (`spot-checks.json`); the spine (`content/spine/spine.json`), the drafts awaiting review (`content/drafts/`, whose run files `soro content pull` brings into the course once approved) and the R-05 speech-eval recordings (`evals/speech/<code>/recordings/`, see `evals/speech/README.md`). |

`content/courses/` and `content/drafts/` are in this repository's `.gitignore`
(`tools/tests/gitignore.test.ts`), and a test (`tools/tests/content-repository.test.ts`) fails if a
course appears there.

## How the tools find courses

Every command that reads a course takes the private courses root as a parameter:

```sh
# Either pass it each time…
pnpm soro pack build --course yo-from-en --env prod --courses /path/to/soro-content/content/courses
# …or set it once for the shell.
export SORO_COURSES_ROOT=/path/to/soro-content/content/courses
```

A course is looked up in the courses root first, then in `content/courses/` and
`content/fixtures/` of this repository. Bundles, policy and keys always come from this
repository's `content/` (`--content` overrides it). `soro content verify` needs no courses root:
it checks built packs against the bundles. `soro draft`, `soro pack build` and
`soro pack publish` accept `--courses`. Use absolute paths: `pnpm soro` runs inside `tools/`.

## Spine, plans and spot checks

- **The spine** (`content/spine/spine.json`) is the one language-neutral sequence of sections and
  units every course follows, with each unit's points and the score bands, jump-ahead and section
  review settings. The maintainer approves it per section (`soro spine approve`).
- **A plan** (`courses/<courseId>/plan.json`) is a course's design on that spine: units, syllabus,
  recycled items and key phrases. Approved per section (`soro plan approve`); `soro course
generate` builds only from approved sections.
- **Spot checks** (`courses/<courseId>/spot-checks.json`) are appended by `soro review spot-check
record`. A prod build fails for a unit without a current one (`SPOT_CHECK_MISSING`,
  `SPOT_CHECK_STALE`).

## Drafts are private

AI drafts (`soro draft`) and generated clips awaiting review (`soro content synthesize`) are
written to the private drafts directory, never to this repository (T290): `--drafts <dir>`, else
`SORO_DRAFTS_ROOT`, else `../drafts/` beside the courses root, which with the layout above is
`soro-content/content/drafts/`. A directory inside this repository is refused
(`PUBLIC_REPOSITORY`), except under `content/fixtures/` for tests. `soro policy lint` checks only
the fixtures here; `soro check` (T130) checks drafts where they live.

## Corpora for drafting context are private

`soro draft --task draft.sentence` (prompt version 3 on; T180) may give the model example
sentences from a corpus. Only a resource that the licence audit cleared for `draftingContext`, with
commercial use allowed and no share-alike duty, is read; anything else is never retrieved. The
examples are unchecked context: they may contain mistakes, and they never make a draft correct.
Correctness comes only from review under the approval policy. Their IDs are recorded in each
drafted item's provenance (`retrievedExampleIds`).

A resource's examples are in `<corpora>/<languageCode>/<resourceId>.json`
(`{"examples": [{"exampleId", "text"}]}`), where `<corpora>` is `--corpora <dir>`, else
`SORO_CORPORA_ROOT`, else `../corpora/` beside the courses root (`soro-content/content/corpora/`).
A corpus is never committed to this repository; with no corpus file, drafting goes on without
examples and warns `CORPUS_NOT_FOUND`.

## CI access

The `checks` job in `.github/workflows/ci.yml` checks `soro-content` out read-only with a deploy
key, builds every course in it with a throwaway dev key, and runs `content verify` on the result.
Pull requests from forks cannot read secrets, so there the private-content steps are skipped with
a notice, not failed. The key is never stored in either repository.

## Setting it up (the maintainer, once)

1. **Create the private repository.** On GitHub: New repository, owner `SodiqAdetola`, name
   `soro-content`, **Private**, with a README. Then add the layout:

   ```sh
   git clone git@github.com:SodiqAdetola/soro-content.git
   cd soro-content
   mkdir -p content/courses content/spine content/drafts evals/speech
   touch content/courses/.gitkeep content/spine/.gitkeep content/drafts/.gitkeep evals/speech/.gitkeep
   git add -A && git commit -m "Layout for approved content" && git push
   ```

2. **Create a deploy key pair** (on your machine; no passphrase, since CI uses it unattended):

   ```sh
   ssh-keygen -t ed25519 -N "" -C "soro CI read-only" -f ~/.ssh/soro_content_deploy
   ```

3. **Add the public half to `soro-content`** as a **read-only** deploy key: `soro-content` →
   Settings → Deploy keys → Add deploy key. Title `soro CI (read-only)`, paste the contents of
   `~/.ssh/soro_content_deploy.pub`, and leave **Allow write access unticked**.

4. **Add the private half to `soro`** as an Actions secret: `soro` → Settings → Secrets and
   variables → Actions → Secrets → New repository secret. Name `SORO_CONTENT_DEPLOY_KEY`, value:
   the whole contents of `~/.ssh/soro_content_deploy` (including the `BEGIN` and `END` lines).

5. **Name the repository for CI**: on the same page, Variables → New repository variable. Name
   `SORO_CONTENT_REPO`, value `SodiqAdetola/soro-content`.

6. **Delete the private key from your machine** once the secret is saved (`rm
~/.ssh/soro_content_deploy`); a new pair can be made if it is ever needed again.

The next CI run on this repository shows the "check out private content" and "private content
verify" steps running instead of "private content skipped".

## The local clone

Clone `soro-content` **beside** this repository, so the two sit in the same folder:

```sh
cd ..                     # the folder that holds soro/
gh repo clone SodiqAdetola/soro-content
```

Then tell the tools where the courses are, once, in your shell profile (`~/.zshrc`):

```sh
export SORO_COURSES_ROOT="$HOME/soro-content/content/courses"   # adjust to where you cloned it
```

The spine (`content/spine/spine.json`) and drafts (`content/drafts/`) are then found beside the
courses root without further settings (contracts/tools-cli.md "Private content"). Your clone uses
your own GitHub sign-in, so you can push to it; the deploy key is for CI only and is read-only.

## Moving content in

When review approves content for a course, it is written to `soro-content`'s
`content/courses/<courseId>/` (never to this repository), committed there, and built from there.
The first real course is `yo-from-en` (T137), which waits for the Yoruba profile review (T159).

## Reviewing from the console

Most review work (text and audio review, spot checks, problem reports, design approvals, drafting
and releases) can also be done in the local review console, which runs the same commands with
your own session: see [review-console.md](review-console.md).
