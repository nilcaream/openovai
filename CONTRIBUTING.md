# Contributing

Thanks for looking. The toolkit is in early development — in daily use by the team that builds it,
and changing fast — so the most useful contribution is a clear issue: what you tried, what
happened, and what you expected.

## Getting a clone

```sh
git clone https://github.com/nilcaream/openovai.git
cd openovai
```

There is no build and no package yet.

## Language

English everywhere: code, comments, documentation, commit messages, issue and pull request
text.

## Branches

Branch off `main` and name the branch `<type>/<short-slug>`, using the same types as the
commits below — for example `feat/quota-gate` or `docs/quick-start`.

## Commits

**Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).
This is required.**

```
<type>(<scope>): <subject>

<body>

<footer>
```

- **type** — one of `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `build`, `ci`.
- **scope** — optional, the part of the toolkit touched: `install`, `ovai`, `chat`, `knowledge`,
  `personas`, `docs`.
- **subject** — imperative mood, lower case, no trailing period, 72 characters or fewer.
  Write `feat(hooks): name a new worker session`, not `Added the naming hook.`
- **body** — optional. Explain why the change is needed, not what the diff already shows.
- **breaking change** — put `!` after the type or scope and add a `BREAKING CHANGE:` footer
  describing what a user has to do differently.

One logical change per commit.

## Shell scripts

- Start with `#!/usr/bin/env bash` and `set -euo pipefail`.
- Quote expansions; prefer `[[ ]]` over `[ ]`.
- Keep [ShellCheck](https://www.shellcheck.net/) clean. Continuous integration runs it over
  every tracked `*.sh` file, so run it locally first:

  ```sh
  shellcheck -x path/to/script.sh
  ```

  Silence a warning only with a `# shellcheck disable=SCxxxx` comment that says why on the
  line above.

## Tests

One suite per module, all on Node's own test runner, under `tests/`:

```sh
node --test tests/openovai.test.mjs         # resolve a release, fetch it once, hand over to its installer
node --test tests/install.test.mjs          # install an instance, check what came out
node --test tests/runtime.test.mjs          # where the toolkit's own node and claude are, and how they are fetched
node --test tests/ovai.test.mjs             # what status reports and what login hands over
node --test tests/start.test.mjs            # what has to be true on disk before an instance is served
node --test tests/chat.test.mjs             # serve the chat, talk to it, stop it
node --test tests/lifecycle.test.mjs        # start, tell, restart and stop the seats
node --test tests/lifecycle-quota.test.mjs  # hold what is written behind a spent window, release it at the reset
node --test tests/lifecycle-idle.test.mjs   # tell about an idle seat, ask it to stop, end it
node --test tests/lifecycle-stop.test.mjs   # stop, park and retire the seats, and stop the server
node --test tests/lifecycle-close.test.mjs  # close a Worker's session at the end of the turn that writes its desk
node --test tests/checkpoint.test.mjs       # count a Worker's calls to the Leader's checkpoint, and tell both
node --test tests/desks.test.mjs            # a desk is one directory, and filing it away is moving it
node --test tests/quota.test.mjs            # read the windows, stage them, hold at the gate
node --test tests/usage.test.mjs            # the account's usage windows, and when the page is told
node --test tests/permissions.test.mjs      # ask to be allowed, and answer
node --test tests/hook.test.mjs             # wire the subagent hook, take out the retired ones, hand a subagent common.md
node --test tests/environment.test.mjs      # start a server or a seat with nothing of the session it was typed in
node --test tests/dialog.test.mjs           # show a question in the words it was asked in
node --test tests/frames.test.mjs           # frame what a session is told
node --test tests/peer-store.test.mjs       # keep what an instance holds for its peers, and only narrow it from disk
node --test tests/peer-api.test.mjs         # pair a client, carry its messages both ways, refuse what the threat table refuses
node --test tests/peer-dial.test.mjs        # dial another ovai, pair on two cards, and read every answer as hostile
node --test tests/peer-network.test.mjs     # keep a listener on a network address up only on the network it was allowed on
node --test tests/peer-guard.test.mjs       # catch a fault in every entry point of the peer code, and go on serving
node --test tests/peer-storm.test.mjs       # storm the peer listener with connections and malformed input, then serve
node --test tests/peer-two.test.mjs         # two instances on one machine pair, talk, and come back after a restart
node --test tests/peer-library.test.mjs     # a program that imports only @openovai/ovai/peer pairs with ovai and talks both ways
node --test tests/secrets.test.mjs          # mint, resolve and revoke a secret
node --test tests/knowledge.test.mjs        # index and validate what the workspace knows
node --test tests/personas.test.mjs         # tell a Leader and a Worker only what is there
node --test tests/panels.test.mjs           # place the seats in columns (three from 1800px, then two, one below 1091px) and keep their rows
node --test tests/page.test.mjs             # the stylesheet read as rules, one token table per theme
node --test tests/render.test.mjs           # draw a row as markdown, and nothing a row must not do
node --test tests/lines.test.mjs            # draw a tool call as the line its summary composes
node --test tests/log.test.mjs              # the server's log: one writer, one row shape
node --test tests/mask.test.mjs             # hide a secret's shape, and leave everything else byte for byte
node --test tests/update.test.mjs           # take a newer version from a release, and refuse to
node --test tests/tag.test.mjs              # what a release of this tree would be, and what it refuses to be
```

Run them all with `node --test tests/*.test.mjs`. Continuous integration runs each as a job of
its own, so a red one is named.

The update suite serves a release to itself — a directory for one already unpacked, and a local
HTTP server answering the shape GitHub answers in, with a real `.tar.gz`, its `SHA256SUMS` and a
signature made by `ssh-keygen` with a key made for the run — so no check reaches the network and no
check needs a release to exist. The `openovai` suite runs a copy of the command with that key in
place of the one it pins.

They need Node.js and nothing else. The install suite skips the checks that start an instance
when Claude Code is absent, and says it skipped them rather than passing quietly. The others
never run Claude Code at all: the stand-in in `tests/helpers.mjs` goes first on the PATH and
speaks the streaming protocol the way a session is run — one process, user frames in, result
frames out — so what gets checked is our side: the arguments a seat is started with, the frames
it is written, and what its panel says. It takes its behaviour from environment variables, so one
stand-in serves every suite.

They install into `.tmp/` inside the clone and clean up after themselves. Continuous
integration runs them when started by hand, and every release runs them before it publishes.

### Proving a check

A new check has to be shown failing before it is worth having: break the thing it is about, watch
that check go red and the unrelated ones stay green, then put the code back. A **mutation** is that
deliberate break, and `tests/mutate.mjs` runs a list of them for you — a sweep done by hand gets
the baseline, the bounds or the restore wrong in a different place every time, and each of those
mistakes reads like a finding about the suite.

```sh
node tests/mutate.mjs tests/mutations-dialog.json --suite tests/dialog.test.mjs
```

You write the list. It is JSON, and it lives beside the suite it is about:

```json
[
  {
    "name": "the dialog says what the call is for in the server's words",
    "catches": "carries the reason the session gave, verbatim, or none",
    "edits": [
      { "file": "lib/chat/dialog.mjs", "from": "  const reason = input[REASON_FIELD];", "to": "  const reason = \"for the task\";" }
    ]
  }
]
```

- **`name`** — what the mutation does, in the words you would say out loud.
- **`catches`** — the one check it was written to redden. A mutation that cannot name its check is
  a guess, and the sweep refuses a list without it.
- **`edits`** — applied in order to one copy of each file, so two edits to the same file cannot
  clobber each other. Every `from` has to match **exactly once**: none means the anchor is stale
  and the mutation never applied, more than one means it applied somewhere nobody meant.

Write the mutation before the check. A check written first and mutated afterwards is a check you
have already talked yourself into.

The sweep never writes to your clone. It lays down pinned copies of the tree — the committed tree
with your uncommitted work over it — runs the suite green on each copy first, then sweeps the
mutations across them in parallel. The suites wait far more than they compute, so the copies are
nearly free: two side by side finish in 113.2s against 111.4s for one alone. `--copies` sets how
many, four by default, bounded by memory rather than by cores.

What comes back, per mutation:

| verdict | what it means |
|---|---|
| `BIT` | the check named in `catches` went red. It is proven |
| `NOTHING NOTICED` | nothing went red — never "the code is fine". Dead code, a vacuous check, or a check nobody wrote, and which one has to be answered before moving on |
| `WRONG CHECK` | something went red, but not the one named. Another check already covers this |
| `HARNESS` | the mutation could not be applied. The list is wrong, not the suite |
| `TIMED OUT` | the run did not finish inside its bound, so nothing about it can be read |
| `UNREPORTABLE` | fewer checks ran than the baseline, so the suite died early. A short run with no failures looks exactly like a clean pass |

The last line of a finished run is `=== SWEEP COMPLETE ===`, and the exit code is 0 only when every
mutation bit its check and every copy was green again afterwards.

The sweep refuses to report at all on a baseline that is not green, a run that timed out, a run
that counted fewer checks than the baseline, or a clone that changed while the copies were being
made. Each of those is a sweep to throw away rather than a finding about the suite.

Run `node tests/mutate.mjs` with no arguments for the rest of the options.

## Releases

A release is a tag plus three files attached to it: `openovai-<version>.tar.gz`, which is
`git archive` of the tag, `SHA256SUMS` naming it, and `SHA256SUMS.sig`, a signature over that by
the release key. The same version is also published on npm. Cutting one is a click:
**Actions -> Release -> Run workflow -> main**.

Everything it needs is already in the repository, so there is nothing to type into that form and
nothing to paste afterwards:

1. Put the new version in `lib/VERSION` and the same version in `package.json`. A test and the
   publish job both refuse a release where the two differ.
2. Add a `## <version>` section to `NOTES.md` saying what changed for the Leader of a workspace
   taking it. The file keeps the older sections; the workflow publishes only the new one.
3. Merge both to `main`.
4. Run the workflow.

It reads `lib/VERSION`, tags that commit with `v<version>`, and drafts a release named for the
version whose body is that section of `NOTES.md`. It refuses, loudly and before anything is
tagged, when the version is not three numbers, when `v<version>` is already a tag, or when
`NOTES.md` says nothing about that version. Then its sign job clones the tag, makes the package,
signs `SHA256SUMS`, checks the signature against the tag's `lib/RELEASE_KEYS`, attaches the three
files and publishes the release as the latest. That job runs no action, only git, `ssh-keygen` and
`gh` on the runner. If it fails, the release stays a draft that nobody updates to: re-run the
failed job.

Once the release is signed, its publish job puts the same version on npm as `@openovai/ovai`, made
from the tag: the package is the release, and `npx @openovai/ovai@<version>` installs it. It first
checks that `package.json` and `lib/VERSION` both say the version of the tag, then runs
`npm publish --provenance`. If it fails before the publish, re-run the failed job. A version on npm
is final: the number can never be used again, even removed, and a second run for a version that is
already there is refused.

The token is the one GitHub gives the run, and `contents: write` is the only permission the
workflow asks for, except in the publish job, which asks for `id-token: write` instead. Nothing is
stored for npm: the package's Trusted Publisher entry on npmjs.com names this repository and the
file `release.yml`, and a run of that file proves who it is with the token GitHub mints for it.
The key is the repository secret `RELEASE_SIGNING_KEY`, an Ed25519 key with no passphrase, used by
the sign job alone, but a repository secret is readable by a workflow run from any branch that
somebody with write access pushes: whoever can push a branch can read it. Its public half is pinned
twice, in `lib/RELEASE_KEYS` and in the `release_keys=` line of `openovai`, and the two must match.
An instance checks an update against the keys it already has, and the command checks a release
against the keys it was installed with.

To replace the key, make a new one and set it as `RELEASE_SIGNING_KEY_NEXT`, and add its line to
both places. Every release then carries a second signature, `SHA256SUMS.next.sig`, and either key
is enough. Once instances have taken such a release, move the new key into `RELEASE_SIGNING_KEY`,
delete `RELEASE_SIGNING_KEY_NEXT`, and drop the old line from both places. An instance that never
took a release signed by both is refused from then on, and is reinstalled with the command.

The signature proves that a package was made by this repository's release workflow. It does not
prove that anybody reviewed it: whoever can push to `main` or change the workflow can have a
release signed.

The deciding half lives in `.github/tag.mjs` rather than in the workflow, so it can be run and
checked without a runner:

```sh
node .github/tag.mjs            # what a release of this tree would be, or why there is not one
```

It is beside the workflow rather than in `lib/` because `lib/` is payload: it is copied into
every instance, and cutting a release is something this repository does rather than something an
instance does.

## Documentation

A change in behaviour updates its documentation in the same commit. A pull request that
changes what a user sees and leaves the docs behind will be asked for the missing paragraph.

## Legal

No contributor licence agreement and no sign-off are required. Contributions are accepted
under the [MIT License](LICENSE), the same terms as the rest of the project.
