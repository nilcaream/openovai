# Claude Code settings under ovai

Every session is a normal Claude Code, started by ovai with the instance as its working directory and `.local/` as its Claude Code home (`CLAUDE_CONFIG_DIR`).

## Which settings files are read
| File | Sessions on the page | Admin mode (`ovai claude`) |
|---|---|---|
| `.claude/settings.json` (project) | read | not read |
| `.claude/settings.local.json` (local, where Claude Code saves an output style) | read | not read |
| `.local/settings.json` (user) | read | read |
| `instructions.json` (written at every start; keeps CLAUDE.md files above the instance out) | read | not read |

- A setting for every session on the page goes into `.claude/settings.json`. A setting for the page's sessions and admin mode alike goes into `.local/settings.json`.
- No session may edit either file: both are denied to them. The Leader can add permission rules through its permission popups (see permissions.md), but any other setting is changed in admin mode (`/config`, or ask it to edit the file) or in an editor.
- Sessions read their settings when they start. After a change, restart them: ask the Leader, or run `ovai restart`. Two exceptions: a permission rule applies at each session's next call (see permissions.md), and the output style at each session's next turn (below).

## Output style
- Claude Code's output style, the setting `outputStyle`, works under ovai, but it shows less than in a plain Claude Code. ovai's own instructions already shape how the Leader writes.
- The styles are Concise, Proactive, Explanatory and Learning; unset is Claude Code's default. Measured on Claude Code 2.1.329, with the Leader's instructions:
  - Explanatory adds a "★ Insight" box to every answer;
  - Concise drops headings and shortens an explanation by a sixth to a third, less the more an instance's `customization/` adds, and changes a status report little;
  - Proactive barely shows in words; its rules are about acting sooner and asking less;
  - Learning has a session write a `TODO(human)` into code and wait for the person to fill it in, which suits neither the Leader, who does no project work, nor a Worker, who has nobody waiting.
- To turn it on, write `"outputStyle": "Concise"` (or another style) into `.claude/settings.local.json` or `.claude/settings.json` at the instance root, in an editor. Every session on the page, the Leader and every Worker alike, takes it from its next turn, with no restart and nothing lost. Taking it out gives the default back the same way. In `.local/settings.json` it reaches admin mode too.
- There is no style for the Leader alone: the sessions share these files.
- Two ways that do not work:
  - Typing `/output-style` on a panel: a panel line never runs as a slash command (slash-commands-and-admin-mode.md).
  - Admin mode: `/output-style` and `/config outputStyle=…` there answer that "Output styles are saved to local settings (.claude/settings.local.json), which this session doesn't load", and change nothing.
- The Leader does not edit Claude Code's settings files; asked, it says how.
- Cost: a change adds one message of about 1,500 characters to each running session's conversation, and while a style is on, every later turn carries a short reminder of about 100 characters ("Concise output style is active. Be concise: …"). The cached prompt is kept, so a style costs only those messages.

## The sandbox
The sandbox is Claude Code's own; ovai adds nothing to it and changes nothing in it. Turn it on with a `"sandbox"` block in `.claude/settings.json` for the page's sessions, or in `.local/settings.json` for them and admin mode, then restart the sessions. Its keys and its platform requirements (bubblewrap on Linux; not native Windows) are on https://code.claude.com/docs/en/sandboxing, for the Claude Code version the release pins (see `lib/RUNTIME`).

## What ovai wires into .claude/settings.json
- A hook when a subagent starts. The subagent is handed `customization/common.md`.
- Commit and pull request attribution is turned off.
- The permission rules a fresh instance starts with.

An update wires a missing hook and takes out the ones ovai no longer runs, and never adds a rule a fresh instance would have. At each start the server asks the User on a card for each such rule the settings hold in no list: the recommendation (Allow, Deny or Ask every time) or Ignore, which is kept in `.claude/ignored-defaults.json` so that rule is never asked again.

## Environment
- `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` are always removed. `CLAUDE_CODE_OAUTH_TOKEN` is kept only for an instance that signs in by `inherit`.
- Variables from a Claude Code session ovai itself was started from are removed.
- Claude Code's own updater is off.
- A session on the page runs at the effort its model names (e.g. `opus/high`), so `CLAUDE_CODE_EFFORT_LEVEL` is removed for it. Admin mode keeps the person's own.
