---
name: guide
description: How to set up, use and change OpenOv AI (ovai) and its limits. Use when asked how, if or why a thing is done here, without "ovai". Their words, ovai's: permission popup, allow/deny box (card); always allow, ask every time, blocked by auto mode (permission rules); chats, other agents (panels, Leader, Workers, hiring); stop button; API error, overloaded, timed out, retrying (cut reply); up arrow, previous message; jump to latest; links; model, effort, fast mode (seat models); /mcp, /plugin, /config, any slash command (admin mode); MCP sign-in, plugins; sandbox, settings, gear, output style, env; usage line, fable figure; idle timeout, desk size, quota warning, context limit (openovai.json); wake-up; long run, background, overnight, sweep (ovai run); update, red version, start, stop, restart, reload, url; team notes (knowledge); standing rules (customization); where files go; diffs; another ovai, pairing, connector, peer down (peers); microphone, dictation, speaker, read aloud (voice). Not for the user's code.
---

# ovai guide

This guide describes the ovai installed here, at the version in `lib/VERSION`. Read the one topic
file the question is about, beside this file, and answer from it. When a topic says ovai cannot do
something, say so and give the nearest thing it can.

`<instance>` in these pages is the instance directory, where ovai is installed. When you answer,
write the real path in its place, as your instructions give it, so the person can copy the line.

- `setup-and-update.md`: install, sign-in (`ovai login` or a token), start, stop, restart, a new browser link (`ovai url`), `ovai update` and `--downgrade`, the notice of a newer release, what an update replaces, old runtimes removed once no instance uses them, and the settings in `openovai.json`: changing them by asking the Leader, which apply while the server runs, and which need a restart.
- `panels-and-team.md`: the Leader and Workers, hiring and letting go, the buttons on the Leader's head and the settings sheet its gear opens, auto mode, the restart, update and reload buttons, the Leader's status row, models and effort per seat, why fast mode is off, desks, why a session closes or restarts, what to send when Claude's service cuts a reply, the Leader's bottom line, the jump pill beside it and the wake-up, the newest fifty rows a panel draws, file links in rows, the Leader's words shown as they come and a Worker's held until its turn ends, long runs (`ovai run`) that outlive a session, and bringing back a previous message with the up arrow.
- `permissions.md`: the permission popup and its buttons, what "Always allow" writes, ask-every-time and deny rules, a popup that times out, and asking the Leader for a rule.
- `slash-commands-and-admin-mode.md`: why panels take no slash commands, what to do instead (ask in words, or admin mode for `/mcp`, `/plugin`, `/config`), and what admin mode does and leaves out.
- `claude-code-settings.md`: which settings files the seats and admin mode read, the sandbox, env, the output style, the hooks ovai wires, and which files sessions may not edit.
- `mcp-and-plugins.md`: adding an MCP server and signing in to it, installing a Claude Code plugin, and a tool the workspace serves itself (`ovai plugin <name>`).
- `knowledge-and-customization.md`: the team's notes in `knowledge/`, and standing rules in `customization/`: who writes them and when a change takes effect.
- `diff-view.md`: seeing what changed in a repository as a code review does: asking a session for a diff in words, the `/diff/` link it answers with, what a capture holds and how long it is kept, and the page — side by side or unified, folds, next and previous change and stepping through a long one, the list of files.
- `voice-input.md`: the Dictate pill on the Leader's panel: turning it on with the Dictation switch or by asking the Leader, choosing its language, what it installs and where, its own Python, dictating with a click or Tab, its controls and keys (Abort Esc, Pause Space, Stop Tab, Send Enter), the voice pill, the microphone and the browser, the voice mark the Leader sees, its cost, and removing it.
- `voice-mode.md`: the speaker button on the Leader's head and the Voice mode switch: picking one of 28 voices and their samples kept on disk, the Leader's spoken summaries read aloud, the local text-to-speech it installs and where, skipping and stopping with Esc, replaying a summary, never talking over the person (a summary left unheard while they dictate, and the Leader told so), a page reloaded by itself that waits for a click before it can be heard, which tab plays, its cost, and removing it.
- `peers.md`: another ovai or a program paired with this one: pairing on a card with six digits, the Leader's messages to and from a peer, wake and limits and the card that widens them, an address change on a card, a peer that cannot be reached and when the panel says so (`peers.quiet`), the listener and the network it is allowed on, `ovai peer` in a terminal, the library `@openovai/ovai/peer` for a connector, and what pairing risks.
- `workspace-layout.md`: what each directory in the instance directory is for (desks, projects, reference, temp, knowledge, customization, .local, bin, lib).
- `limits.md`: what ovai cannot do, and the nearest thing it can do for each.
