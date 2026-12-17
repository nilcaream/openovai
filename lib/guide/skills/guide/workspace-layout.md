# Workspace layout

What is in the instance directory, and what each part is for.

## Where work goes
- `projects/`: what is worked on. A repository the team should change is cloned here. Something in `reference/` that needs edits is cloned or copied fresh into `projects/`, never moved.
- `reference/`: what is kept to look at: documents, sources, clones for analysis. It is added to, never worked on.
- `temp/`: scratch. Anyone may delete anything in it at any time; how a session deletes so that auto mode does not block it is in panels-and-team.md, under Auto mode. `temp/diffs/` holds the diff view's captures, each dropped 24 hours after it was made (see diff-view.md).

## The team
- `desks/<Name>/`: one directory per seat. `STATE.md` is the desk file the session keeps. `conversation.json` is its panel. `persona.md` is what it was told at its last start. `runs/` holds the long runs it started with `ovai run`, one directory each with its command, log and end. The listing of `desks/` is the roster.
- `archive/`: desks of Workers that were let go, moved whole.
- `knowledge/`: the team's notes, one Markdown file per topic, and `knowledge/files/` for files a note needs (see knowledge-and-customization.md).
- `customization/`: `common.md`, `leader.md`, `worker.md`, the person's standing rules. An update never touches them.
- `plugins/`: tools the instance serves itself, one file each. They are the person's and kept across updates.

## The tool
- `bin/ovai`: the one command.
- `lib/`: everything else a release ships, with its version in `lib/VERSION`. An update replaces it whole, including this guide.
- Sessions' file tools are denied writes to `bin/` and `lib/` (see permissions.md); a checkout of ovai under `projects/` stays writable.
- `openovai.json`: the instance's description of itself: user, Leader, models, port, sign-in mode, and the optional settings in `setup-and-update.md`, which the Leader changes when asked. It holds no paths.
- `instructions.json`: the settings document every session is started with, written at every start.
- `runtime.json`: the running server's address, pid and start time. `runtime.log`: what the server said, every run appended.
- `usage.json`: the last reading of the account's usage windows and when it was taken, so the head's usage line is there after a restart.
- `claude-variables`: the Claude Code variables of the shell the server was started from, and what sessions get of each, masked. Written at every start; `ovai start` and `ovai configuration` print it.
- `page-session`: the key a signed-in browser's cookie carries. Delete it to sign every browser out. `page-link`: the pending one-time link.
- `introduced`: the version whose introduction the page last showed.
- `admin.json`: what admin mode left when it closed.
- `peers.json` and `peers/`: the paired peers, this instance's peer key and certificate, and what waits for each peer (see peers.md). Made the first time they are needed; sessions' file tools are denied them.
- `.claude/settings.json`: Claude Code's project settings for every session: permission rules, the hooks ovai wires, attribution off. Beside it, `.claude/seat-rules.json` holds the rules for one Worker alone, and `.claude/allowed.md` records who asked for each rule granted from the page, and why (see permissions.md).
- `.local/`: the instance's own Claude Code home: account, transcripts, memory, user-level settings, MCP servers and plugins added in admin mode.

The instance directory and `.local/` are readable by their owner only. So are `runtime.json`, `runtime.log`, `claude-variables`, `page-session` and `page-link`.
