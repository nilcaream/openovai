# What changed

For the Leader of a workspace taking this version. Short, and about what is different for the people
working there — not a developer changelog. A section per release, newest first; a release page
carries only its own.

## 0.30.0

**This version pins Claude Code 2.1.352, where the last pinned 2.1.336.** Claude Code now ends a
whole run with an error when auto mode cannot check a call. Sessions here keep the earlier
behaviour: the call comes back blocked and the session goes on.

**The Leader does not talk over you.** While you type or dictate on the Leader's panel, what the
Leader sends you is no longer put on the panel or read aloud: the Leader is told it was not
shown, keeps it, and answers once your line is in, with your new words taken into account. If
you stop and send no line, what it kept shows as it was sent once the typing has been quiet, and
the Leader is told it is on the panel. If the Leader's session ends first, in a restart or a stop,
what it kept shows then. Its work goes on meanwhile, and its messages to Workers and the permission cards show as before. It
follows the same settings as a turn waiting for your words: `typing.quiet`, the seconds after
the last key or dictated word that count as speaking, 10, and `typing.cap`, the longest the
Leader is kept quiet, 30. A long dictation that should keep it quiet longer wants a higher cap;
0 in either turns it off. When it turns Dictation on, the Leader says how it waits while you speak
and offers to raise them.

**A call auto mode blocks never ends a task.** A session used to take a block as an answer and go
on without the call, so a step could quietly drop out of a task. Now it says what was blocked, the
call exactly as made, and why the task needs it, goes on with what does not wait on it, and takes
the call up again once a rule allows it. When a Worker's call is blocked, the Leader hears of it
from the server, with the whole call, and asks you on a card for the narrowest rule that allows
it; after Allow the Worker goes on. A call auto mode's check could not judge is not a block: the
Leader is not told of it, and the session does what its text says about trying again.

**A rule can be for one Worker alone.** The card the Leader raises for a Worker's blocked call
names that Worker and its task, and Allow gives the rule to that Worker and to no other session.
It holds through a restart of the Worker or of ovai, settles the call before auto mode's
classifier as any rule does, and shows under the Worker's name when the Leader lists the rules.
The Leader takes it out when the task is over, and it goes with the desk when the Worker is
retired, and so does a card still open for it. A rule this instance denies or asks about is not
given to one Worker: the answer says which list wins. The rules are kept in
`.claude/seat-rules.json`, and `.claude/allowed.md` says whose each one is.

**A stop says it is shutting down, not "Disconnected".** From the moment `ovai stop` (or a restart
or an update) begins, the Leader's bottom line says the sessions are writing their desks, in
amber, and counts them as they close. Each panel's dot keeps showing what its session does. When
the server has stopped, the line says when, and that every session wrote its desk, or names the
one ended at the deadline with the time of the desk it had. After that it adds that `ovai start`
starts it again. These lines, and the one after a restart or an update that found no server, are
written as sentences: "Shut down at 13:08. Every session wrote its desk." A Worker that closed in
the stop keeps a grey dot once ovai is started again. A red "Disconnected" now means only a
server lost with no stop: a crash, a kill, or the network.

**A picture left open no longer holds back an update.** A file opened from a row, such as an image
or a web page, opened in a program that carried this instance's variables, and `ovai update`
counted it as a running session and refused to go on. It now opens without them.

**A failed call and the retry that worked are two lines.** Repeated calls fold into one line,
"×2", only when they ended the same way, so a failed desk write no longer makes the successful
one after it look failed too.

**The usage limit is said once per window for each thing waiting.** While a spent window holds
the Leader, a peer in a lively chat used to draw a "Limit exhausted …, the message from the peer
telegram is waiting" row for every message it sent, a hundred in an hour. Now each sender is one
row until the window resets; every message is still held and delivered after the reset, in order.
Your own line still gets its row every time.

**Trouble with a peer is said only once it has lasted 5 minutes.** A connection reset, a refused
call or an ovai that does not answer in time, as after the machine wakes or the network changes,
usually clears within seconds, and is no longer a row. This instance keeps trying as before. When
there has been no working contact with a peer for 5 minutes, the Leader's panel says it once,
"Collecting from the peer luna has failed since 08:01: …", and once more when it works again.
Messages from a peer held at the other end by this instance's own limits follow the same rule.
The 5 minutes is the setting `peers.quiet`: ask the Leader to change it; 0 says trouble at once.

**Dictation and Speech are two features, each on or off whatever the other is.** Dictation is you
speaking to the Leader: the Dictate pill, and your dictated line marked as such. Speech, which was
"voice mode", is the Leader speaking to you: the speaker button on the Leader's head and the
Speech switch in the settings sheet, there now with Dictation off too. With Speech on, the
Leader's turns are marked for it and its spoken summaries play as they land. With it off, nothing
plays by itself, but a row's speaker button plays its summary on a click, where it used to say
"Not spoken", once Speech has been installed. Before the first switch-on, the button's hover and
the switch's line say it installs local text-to-speech, about 0.6 GB, apart from Dictation's
install. The guide page is now `speech.md`; the settings keep their names, `voice.on` and
`voice.speak`.

**A Worker that is finishing is no longer asked for a report it already sent.** A checkpoint
stops counting once a Worker calls `done` or is told it is closing, for a stop, a park, the usage
limit or idleness. Before, the `write_desk` of its closing turn often reached the checkpoint, and
its panel ended in a red "Not delivered" row for an event it could never read. A restart keeps the
checkpoint, as before, and a new order sets a new one.

**A desk header too long is refused only past double what is asked.** `write_desk` asks for a
title of up to 120 characters and a status of up to 80, as before, and now takes either up to
double that, 240 and 160, where it used to refuse past 150 and 100. A status a little over the
old limit was a red line on Workers' panels every day. Its answer also says that the "changed on
disk" notice the session may see next is this write's own, so a Worker no longer ends its turn on
that notice as if it were words for its panel.

**A message held for a Worker the usage limit closed waits for that Worker.** A message held
over a spent window used to come back to its sender at the reset, with a red "Not delivered"
row, when the Worker had been closed meanwhile. Now it waits for the Worker's next start on its
desk and goes in first, ahead of whatever that start brings. It goes back to its sender, with the
row and the event as before, only if the desk is filed away or the server stops first. A start
that fails leaves it waiting for the next one.

**A file added or deleted whole is one panel in the diff view.** Side by side, such a file used to
show its lines beside an empty, hatched panel. Now its lines take the whole width, numbered, green
for an added file and red for a deleted one. Unified is as before.

**Sessions' file tools no longer write ovai's own `lib/` and `bin/`.** That code runs at the next
start and an update replaces it, so no work of yours belongs there. A fresh instance denies
`Edit(/lib/**)` and `Edit(/bin/**)`. After the update, each is asked once on a card on the
Leader's panel, with Deny and Ignore. A refused write tells the session "File is in a directory
that is denied by your permission settings." A shell command still reaches both directories: this
keeps a file tool's slip out of the code, nothing more. `plugins/`, `.local/plugins/` and
`.mcp.json` stay writable, so sessions can still write ovai plugins. A checkout of ovai under
`projects/` stays writable.

**Linux is what runs ovai.** The README and the guide now say what holds today: ovai runs on
Linux; macOS and native Windows are not supported, and WSL 2 is not tested.

**Spoken summaries that waited while you were away are heard when you come back.** Back from
another login on the same screen, the first click on the page started the summaries that had
come meanwhile, the pill said "Speaking...", and nothing was heard. Now that click says them
in the order they came, each from its start, through a fresh audio output. The page coming into
view or focus tries the same first, so where the browser allows it they play without a click.

## 0.29.0

**This version pins Claude Code 2.1.336, where the last pinned 2.1.329.** Claude Code's changelog
says it is rolling out an earlier automatic compaction on most current models with a 1M context,
near 400K. It does not reach the sessions here, which no longer compact on their own (next).

**Sessions no longer compact on their own.** Every session starts with Claude Code's automatic
compaction off, the idle one with it. A session wraps up at the context size ovai tells it, writes
its desk and hands over to a successor, as before; before this, Claude Code would also have
summarized a session that grew near its context limit, and the session would have gone on from a
summary nobody here sees.

**Sessions clean up `temp/` without being blocked by auto mode.** Every session is now told to delete
in a Bash call of its own, `rm -rf` with each path written out in full and nothing chained to it.
A call like that is settled by the instance's `rm` rule, so auto mode's classifier never judges it.
Before this, a delete inside a longer command went to the classifier whole, and the classifier
blocks deleting files that existed before the session unless you named them.

**Another ovai, or a program, can talk to the Leader.** Ask the Leader to pair with another ovai
("pair with the ovai at 192.168.1.20 port 21443, as office"), or to open a pairing window of two
minutes for a program at an address you name. Both ends show the same six digits on a card: press
Pair only when they match. Nothing secret is copied between the two, and a pairing lasts a year. A
peer's text reaches the Leader only, marked as from that peer and never as your words, and every
message in and out is a row on the Leader's panel, named "office (peer)". The Leader sends with
its `peer_send` tool, with no card, since pairing was the grant; a send that holds one of this
instance's secrets is refused. Each peer has limits on the size and number of its texts, and wakes
a stopped Leader only when you allow it. Ask the Leader to change a peer's wake or limits, or a
dialled ovai's address: a change that only narrows applies at once, and one that widens anything
is a card that says what changes, from and to. A block is at once too. For a peer to dial in, this
instance listens, and the listener is off until you allow it on a card: on 127.0.0.1 for programs
on this machine, or on one of its network addresses, and then only while the machine is on that
network. `ovai peer` in a terminal lists the peers and the listener, and blocks or removes a peer.
A program of your own pairs the way ovai does with the library ovai uses itself,
`import { createPeers } from "@openovai/ovai/peer"`.

**The Leader's head keeps four buttons, and the gear holds the rest.** The messages switch, the
status switch, voice mode's speaker and a gear stay at the head's right edge however narrow the
panel is. The gear slides a settings sheet down over the rows: Look (light or dark), Notifications,
Voice, Sessions (the two auto-mode switches) and Server (reload and restart), each a row with its
icon, its name and one line of what it does. The gear again, Esc, or a click outside slides it up.

**Dictation turns on from the page.** The sheet's Dictation switch sets `voice.on`, as asking the
Leader still does. Its line says, before you turn it on, that the speech is turned into text on
this machine and the audio never leaves it, and that the first click on Dictate installs about
2.1 GB; once on, it names the language and says to ask the Leader to change it. While dictation is
off the Dictate pill is greyed, and the install stays on disk.

**Dictation has a pill of its own, with Abort, Pause, Stop and Send.** The microphone button has
left the Leader's box, which keeps only the stop button of the Leader's turn. A "Dictate" pill at
the left of the Leader's pill row starts a dictation, as Tab in the Leader's box still does, and
while it goes four controls show beside it, each with its key. Abort (Esc) stops at once, and the
text of the parts already done lands in the box, never sent. Pause (Space) stops listening, the
pill saying "Paused at 0:07", and becomes Resume. Stop (Tab) lands the text in the box to read
before you send it. Send (Enter) sends it as soon as it lands, also when pressed while the speech
is still being turned into text, and the pill says "Sending...". The controls stay in the same
places, greyed when they do nothing then, and their keys work on the whole page while a dictation
goes, wherever the focus is. Voice mode changes none of it: Stop never sends, Send always does.
While it listens the pill says "Listening... 0:07", its ground filling from the left with how loud
the microphone hears you, the level read in the page and sent nowhere; then "Transcribing...".
After a dictation that gave no text it says why for a second, in a word or two, such as "No
speech" or "Mic muted".

**Voice mode: the Leader's answers read aloud.** A speaker button on the Leader's head, and the
Voice mode switch in the settings sheet, turn voice mode on and off (`voice.speak`); it needs
dictation on, and the speaker is away while that is off. In voice mode the Leader's answer to you
carries a spoken summary of one to four short sentences, sent with `tell_user` beside its text,
which the page reads aloud and never shows; a message on the way carries one only for a question
or a result, and where the work stands is only read. A row that has one carries a speaker button,
in the look of the head's, that plays it again: it cuts off whatever is being said and drops the
summaries waiting, and while its own summary is said it shows a stop square, a click on which
stops it. The pill says "Speaking..." while a summary sounds. Esc skips the summary being said, a
second Esc within two seconds stops them all, and starting a dictation stops it too. A summary said
after a quiet spell plays through a fresh audio output, so one that went dead while the machine
slept, or while the screen was switched to another login, is not used again. The speech is made on
this machine by Kokoro-82M, English only, in the voice picked under the Voice mode switch: US or UK,
female or male, and a step through the 28 voices by name, each heard at once in a short sample
(`voice.speakVoice`, `af_heart` unless picked). The samples, about 3 MB for all 28, are made in the
background once voice mode is ready and kept on disk with the install, so a voice plays the moment
you pick it; one picked before its turn is made next. The first time voice mode is turned on it
downloads about 440 MB (620 MB on disk) beside voice input under `~/.local/share/openovai/voice/`,
every file checked against a sha256 ovai ships, with the voice pill saying "Speech 1/4: runtime..."
to "Speech 4/4: model 42%". Its pinned packages are built for Linux, on x86_64 and arm64. A summary
belongs to a turn that arrived in voice mode: measured on one task, the Leader's answer carried one
in 10 of 10 runs with voice mode on, and none of 121 messages in 30 runs with it off.

**In voice mode the Leader never talks over you.** While you dictate, a pause included, and while
your words are turned into text, a new spoken summary is not played: its speaker glyph stays lit,
and a click plays it. Starting to dictate stops what is being said at once, and that summary and any
waiting count as unheard too. Your next line tells the Leader how many of its summaries you did not
hear, and its next answer is one: what those were for, as things stand after your words, with its
answer to them. While you dictate, a turn about to begin waits for your words as it does while you
type.

**A Worker can have an advisor.** Ask the Leader for one with the model, after a plus:
"sonnet+opus", "haiku/low+sonnet". Claude may then consult that stronger model at key moments.
While it waits for the answer, the Worker's panel shows an "Asking the advisor" row, and the
Leader's line says the same.

**A wake-up comes on its minute.** The Leader's `wake` used to fire at the server's next
once-a-minute check, up to 59 seconds after the time it was set for; it now fires at that time.

**A run's end reaches its session at once.** When a run ends by itself, the session that started
it is told within moments of the exit, not at the server's next check. A run started again under
the same name before the end of the one before was told is now told when it ends as well: each end
names the start of the run it was for. Before this, the new run's end could go untold.

**Runs that ended before the update are told once more.** After the update from 0.28.0, the session
that started each run that had already ended is told of that end once again, one time only: the
record of which ends were told now names the start of the run it was for, and an older record does
not.

**The diff view steps through a long change.** The change Next lands on is put at the middle of
the view, so what comes before it shows above, and the accent line marks its first row. A change
too long to be seen at once is stepped through: each Next moves about twenty of its lines further,
the accent line moving onto the row the step lands on, even through one long wrapped paragraph, and
only past its end does Next go to the next change. Previous goes back into a long change at its
end and walks up through it. A file opens on its first change the same way, and after a click in
the list of files `n` and `p` work at once.

**A long panel opens at once.** A panel draws its newest fifty rows, and fifty more each time you
scroll up. Older rows are all kept.

**The Leader's output style is a setting.** Ask the Leader for one of Claude Code's output
styles, "turn on Explanatory", and it sets `outputStyle.leader` in `openovai.json`; it writes in
that style from its next turn, with no restart. Unset, ovai hands it no style and the person's own
Claude Code settings decide. The guide names what each style changes here.

**The Leader's words show as they come.** Nothing on the Leader's panel is held back until the
turn ends any more: its words and its progress notes are rows the moment it writes them, before
its calls, between them and after the last one, as in Claude Code's own terminal. The 0.28.0
experiment that did this is now the only Leader, and its setting `experiment.leaderCli` is gone:
an `openovai.json` that still has it is read without it. Workers' panels are as they were.

**The Leader talks to you through `tell_user`, and its words reach you whole.** Words the Leader
writes between its calls can come back from Claude's service as a short summary of what it wrote,
and no client receives the original. The Leader now has a `tell_user` tool, and it is the only way
the Leader talks to you: a result, a question, where the work stands. What it sends is a row on its
panel like any other words, shown the moment it is sent, whole; in voice mode the same message
carries the spoken part beside its text. After a turn whose words reached the panel only as such a
summary, the server tells the Leader that summary (`summarized`), and the Leader sends again with
`tell_user` whatever of it you should read whole. After a voice-mode turn that answered you and
said nothing aloud, the Leader is told so (`unspoken`) and sends what you should hear. Measured on
the bug-table task, 30 runs each: the Leader gave its table whole in 11 of 30 runs without the
tool, and in 30 of 30 with `tell_user` as its only way to talk.

**The Leader is no longer told "the user hasn't heard from you in a while".** Claude Code's
silent-turn reminder is now off for the Leader too, as it has been for Workers: the Leader talks
to you through `tell_user`, and the reminder only drew plain words between its calls that nobody
needed. A `CLAUDE_CODE_SILENT_TURN_REMINDER` set in the shell the server starts from still stands,
for every seat.

## 0.28.0

**This version pins Claude Code 2.1.329, where the last pinned 2.1.323.** Two of its changes show
on the page. Claude Code suggests a rule only when saving it would let the same command run again
with no popup, so a command whose rule would not match it next time comes to a permission popup
with Allow and Deny alone. And auto mode sets some allow rules aside and lets its classifier judge
those calls: a rule that runs any package, such as `Bash(pnpm dlx *)`, and wildcard shell rules
that name no program or start with `$HOME`. It also stops some shell commands that ran before, and
may block a git command that discards changes until the working tree has been checked. Such a call
can get the "Blocked by auto mode" row with an allow rule in place; ask the Leader for an `ask`
rule to answer it on a popup instead.

**Voice input on the Leader's panel.** A microphone button in the Leader's box turns speech into
text on this machine, with faster-whisper and the Whisper large-v3-turbo model on the CPU: nothing
goes to a cloud service and no model rewrites the text, which lands at the cursor to read, edit and
send. It is off until the person asks the Leader to turn it on (`voice.on`, and `voice.language`,
English unless another is asked for); while it is off the button is there, greyed, and its hover
says to ask the Leader. Turning it on installs nothing: the first click on the button, or Tab in
the Leader's box, installs it, about 2.1 GB under `~/.local/share/openovai/voice/`, shared by every
instance on the machine: its own Python, the packages, every wheel pinned by its sha256, and the
model, every file checked against a sha256 ovai ships. Meanwhile a voice pill at the left of the
Leader's pill row says which step it is at, "Voice 1/4: runtime..." to "Voice 4/4: model 42%", or
"Voice failed, click to retry" with the reason in its hover.

**Dictation is turned into text as you speak, with no length limit.** Click the button or press
Tab in the Leader's box, speak, then click or press Tab again. The recording is cut at pauses and
each part is turned into text while you go on speaking, so the wait after Stop is a few seconds
however long you spoke. Meanwhile the box takes no typing and the voice pill says "Listening...
0:07", then "Turning speech into text…", its ground filling as the work goes; after a recording
that gave no text it says why for a few seconds, such as "No speech heard" or "Microphone appears
muted". While speech is turned into text the microphone button is a cross: a click on it, or Esc,
stops the work, and the text of the parts already done lands in the box. Esc while recording does
the same. One dictation runs at a time: one started in another tab takes the voice, and the tab
that had it ends its recording and says "Another tab took the voice". A line sent after dictating
reaches the Leader marked as voice, so it reads it as transcribed speech, and Whisper is given a
glossary of the team's names, the projects and the words on the Leader's panel, to spell them.

**Ask any session to show a change, and its reply links a diff view.** "Show me the ovai work from
last week", "r24 vs r26", "what is uncommitted in projects/site": the session turns the words into
exact revisions and its `diff` tool captures both sides of every file that differs, the working
tree's uncommitted and untracked files included. The `/diff/<id>` link opens in a tab of its own:
one file at a time with the list of files beside it, side by side or unified, three unchanged lines
around each change and the rest folded, Next and Previous for changes (`n` and `p`, or F7 and
Shift+F7) and for files (`[` and `]`), word wrap on or off, and highlighting in the page's theme.
It only shows: no comments on lines, no editing, no marks inside a changed line, no blame. A
capture is what the repository held when the session asked, and it is kept 24 hours under
`temp/diffs/`. A file the file view never shows, such as a key or a `.env`, is listed by its name
with no content; one that is not UTF-8 text or is larger than 1 MiB is listed with a note, as is
every file past 32 MiB in all; a diff of more than 1000 files is refused.

**The Leader's bottom line is a pill that stays under the rows.** It sits in a row of its own
whatever the rows are scrolled to. While a panel is scrolled up, a jump pill says "↓ Latest", or
"↓ 2 new" when messages have landed below since, and a click on it goes to the newest row: on the
Leader's panel at the right of the bottom line, on a Worker's at the bottom right of its rows.
Hovering the bottom line opens a box above it, drawn by the page itself, that says each part in
full.

**A path in plain words is a link.** A file a row names opens with a click when it is a bare path
with a slash in it, such as projects/site/index.html, as it does in backticks; an absolute path is
linked when it is inside the instance. A path is linked only when the file is there and the file
view may show it, so words like and/or never link, and nothing in a code block or in the person's
own rows is.

**Commands to paste come in fenced blocks, one job per block.** A command the person is to paste
into a terminal comes in a code block, which has a copy button, and never as inline code. The
commands of one job, such as a stop, an update and a start, share one block, one command per line,
each line but the last ending in `&&`, so the block pastes whole and stops at the first command
that fails. The admin command in the introduction is such a block too.

**A progress note ends in a faint " · summary".** For the words a session writes between its calls,
Claude's service returns only its own short summary of the longer note, and no client receives the
original words. The mark says the row is that summary, as the terminal draws it.

**An experiment: the Leader run like Claude Code's command line.** With `experiment.leaderCli` set
to true, nothing on the Leader's panel is held back until the turn ends: its words and its progress
notes are rows as they come, as in the terminal. It is off unless asked for, applies from the
Leader's next start, and Workers are never under it. It is an experiment and may change or go in a
later release.

**What a long run leaves running ends with it.** When a run's command ends or the run is stopped,
whatever it started that is still running, such as a server, is ended too, and the run's log says
what was ended. `ovai stop` and `ovai update` name only the runs still going.

**Old runtimes are removed once no instance uses them.** Every server start removes the Claude
Code and Node.js versions, and the voice installs, under `~/.local/share/openovai` that no
instance of the user pins and no running process uses, one log row each. Instances taking this
version record themselves there when they start; one still on an older version is counted while
it runs, and if a stopped one lost a version it pins, its next `ovai start` fetches it again.
Anything fetched within the last hour is kept as well.

**Smaller changes.** The stop button and the Leader's microphone button are one group over the
box's right edge, faded and shown together on a computer with a mouse, so the microphone never
covers what is being typed. A wake-up or a quota reset that has passed leaves the Leader's bottom
line without a reload of the page.

## 0.27.0

**This version pins Claude Code 2.1.323, where the last pinned 2.1.314.**

**Settings in `openovai.json` apply while the server runs.** The server reads the file again
within about 5 seconds of a save and tells the Leader the names of the keys that changed. Every
setting takes effect at once, a default model from each session's next start; `user`, `leader`,
`port` and `auth` still wait for `ovai restart`, and a save that changes them is told to the Leader
as not applied. A file that does not read as JSON changes nothing: the Leader is told, and told
again once it reads. To change a setting, ask the Leader ("raise the desk limit to 256 KB",
"Workers on sonnet"): its `settings` tool lists each setting as the server holds it, or writes a
checked change and applies it at once. The sessions' file tools are denied this instance's
`openovai.json`; a workspace taking this version is asked for that rule on a card on the Leader's
panel, and until it is accepted the file stays open to them.

**Long runs outlive the session that started them.** Work that may outlast a session, an overnight
sweep or a long build, is started by a Worker in its shell with
`<instance>/bin/ovai run <name> -- <command>`. A run survives its Worker's stop, restart, idle
close and quota stop, and a server stop, restart or update; a reboot ends it, and it is then told
as lost. When it ends, the Worker that started it is told, or the Leader when that Worker is not
running. A parked room does not start anybody for it: the notice waits for the Leader's next start.
Each run is a directory on its Worker's desk, `desks/<Name>/runs/<run>/`, with its command, its log
and how it ended, and the Leader cannot retire a Worker with a run going or one whose end it has
not been told. `ovai runs` lists them from a terminal and `ovai run --stop <Name>/<run>` stops one.
A seat has at most 8 runs going and a run is stopped after 24 hours: the settings `runs.most` and
`runs.hours`. A background command started any other way still ends with its session, and the
sessions are told so.

**The Leader sets a wake-up.** Its `wake` tool takes a time, `hh:mm`, a date and time or a usage
window's reset, and a short reason; at that time the server starts the Leader, or tells it when it
is running. The Leader sets one by itself when work waits on a time, or when asked ("pick this up
at 9:30"). There is one at a time, a message still starts the Leader sooner, and parking the room
or a server stop cancels it.

**Off a turn, the Leader's bottom line says what comes next.** It is the state, then each fact
that holds, joined by " · ": "Waiting for instructions" or "<Name> has left"; then "Wake-up: 18:40"
or "Quota reset: 18:40", whichever comes first; then "Runs: Axel, Mia", the seats with a long run
going. A time is the time alone today, the full weekday within the week, the date further on.
Hovering the line says each part in full.

**Restart and reload from the page.** A power button, last on the Leader's head, does what
`ovai restart` does, after asking, since the room parks as at `ovai stop`. A circular arrow beside
it asks every running session to read its skills and then its plugins again, with no restart: use
it after adding a plugin or a skill in admin mode. Each panel gets one row that says what was
applied; plugins that would change the tools the conversation's cache rests on are held until that
session's next start. While the server is away, the bottom line says "Restarting…" or
"Updating…", and when no server answers within the time the commands wait, it names
`runtime.log` and `ovai start`. A press while the room parks, or while a reload runs, does
nothing. An instance on port 0 has neither button: it comes back on another port, where the page
cannot follow.

**A newer release turns the version on the Leader's head red.** The server asks GitHub once a day
for the latest release: one request, with nothing about the instance in it, and nothing
downloaded. Hovering the version names the release and its date. A click asks first, then stops
the server, updates and starts it again; the start runs even when the update failed. On port 0 the
version is red and takes no click. `update.check` set to false turns the asking off, for an
instance that is offline or must not reach GitHub.

**A turn Claude's service cuts is a row of ovai's own.** When the service fails in the middle of a
turn ("API Error: 529 Overloaded", "Request timed out" and the like), the panel shows, in place of
the service's words drawn as the session's, whether the message reached the session, each thing it
did before the failure with its time, and what to send. The session keeps the message and what its
calls returned, so "go on" gets the reply and nothing is done twice; ovai does not send it by
itself. A session that is ended over the failure, on its first turn or while it was being stopped,
says it stopped and to send the message again. The row ends with Claude Code's own words and a link
to status.claude.com. "Not logged in" and an expired sign-in keep their own rows.

**While Claude Code tries a failed request again, the panel says so.** Claude Code tries a server
error, an overload, a dropped connection or a timeout again by itself, up to 10 times over about
three minutes, before the turn is cut. Meanwhile the Leader's bottom line reads "Claude's service
failed, trying again (3 of 10)", and a Worker's head reads "retrying (3 of 10)", with the sentence
on hover.

**Up brings back what was typed.** Each input box keeps the last 10 messages typed on its panel.
With the cursor at the very start of the box, Up shows the previous one, greyed; Up and Down move
through them, and Down past the newest or Escape brings back what was being typed. Enter or a click
puts the message shown into the box to edit; it is sent only by the next Enter.

**A model written as an alias follows Claude Code.** `opus`, `opus/high` or `sonnet` runs the
newest model of that name the pinned Claude Code ships, so a newer model arrives with an update; a
full id such as `claude-opus-5-5` pins that one version. This holds for the default models and for
a hire, and the Leader is told so.

**The sessions keep their context lean.** They are told that what a call brings back stays for the
rest of the session: search first and read the part that matched, read a file once unless it
changed, and send output that is only to be judged, a test suite or a build, to a file under
`temp/` and read its tail. A note in `knowledge/` stays the size of one topic, split by sub-topic
as it grows.

**A call auto mode's check could not judge is not a block.** Its row reads "Not run — auto mode's
check gave no verdict — <the call>", and the session does what Claude Code says about trying it
again, and says so if it still did not run.

**Smaller changes.** A stamp row writes its date as ISO 8601, "2026-11-13 Friday 13:33:14", older
ones included. A scroll made by the browser's find (Ctrl+F) lets a panel stop following the newest
row, as a scroll by hand does. On a computer with a mouse, the stop button over the box shows while
the mouse moves, for 2 seconds after, and while the mouse is on it. An account whose usage lists no
Fable window has no "fable" part in the usage line. The Remove card shows the line
`.claude/allowed.md` has for the rule for every list that holds it. A sign-in that reached its time
limit ("Failed to authenticate: this login reached its time limit…") is followed by the row that
says to run `ovai login`, as one whose renewal was refused is.

## 0.26.0

**This version pins Claude Code 2.1.314, where the last pinned 2.1.300.**

**Every seat starts in auto mode, as the Claude Code CLI does.** The two bolt switches on the
Leader's head are on whenever the server starts: Claude Code's classifier settles the calls no rule
settles, and most of them run with no card. A switch turned off puts that role in Manual, where
every such call asks on a card, until the server stops; nothing about the switches is saved. Deny
rules still refuse what they name, `git push` inside a chain of commands included, and ask rules
and Claude Code's protected paths still raise a card in either mode. A call the classifier blocks
is a row on its panel, as before, and a seat is told that a block is an answer, not something to
spell another way. The classifier's calls count toward usage the way they do in the CLI. The
welcome a new instance opens with says so: a box with Allow, Always allow and Deny comes for a
call a rule says to ask about, and in Manual for every call not allowed yet.

**No hook runs before a shell command.** The hook that let a chain of allowed commands through,
and refused other chains toward a script, is gone, and an update takes it out of
`.claude/settings.json`. The Workers are no longer taught spellings that only served to avoid a
card: one command per call, a `cd` alone, a pattern file for a backtick. They still write files
with Write and Edit, never through the shell.

**A new instance no longer allows `node`, `bash` or `sh` by rule.** A rule for an interpreter
holds whatever program it is handed, so a script is the classifier's to judge, or the User's on a
card in Manual. A workspace taking this version keeps the rules it holds.

**The User takes a rule out, or moves it, on one card.** When the User wants a held rule gone,
the Leader calls `remove_rule` with the rule and why, and its panel shows a card with the rule, the
list that holds it, the line `.claude/allowed.md` has for it, and Remove and Keep. Only the press
writes, and it reaches the Leader as a `permission` event, decision remove or keep; a removed rule
stops applying at every session's next call, with no restart. One of ovai's defaults that is
removed is not offered again after an update, and the card says so. The rules that keep the file
tools away from the instance's own settings, login and page keys stay the User's to remove by hand.
A held rule the Leader asks about with `permission` comes on one card that says where it stands
now, and the press moves it to the list pressed, also at the next call.

**A rule written by hand as `Bash(npm *)` is the rule `Bash(npm:*)`.** Claude Code reads the two
spellings as one, and so does a rule card: settling `Bash(npm:*)` in a list takes a hand-written
`Bash(npm *)` out of the other lists, where it would still have decided, and a card that removes
the rule takes out either spelling.

**A topic stays open until the User closes it.** Each thing the User asks for is a topic, open
until they say it is done, accept it, use the result or drop it; the Leader's report closes
nothing. A result the Leader has reported is a **Waiting for you:** bullet in its status until
then. The Leader's desk holds what is true now, one entry per open topic, and when a topic closes,
its facts go into `knowledge/` and its entry leaves the desk. A stopped Worker that nothing open
names is retired, once `knowledge/` holds what its desk knew; `done` and `stopped` both say so.
When every name on the roster is held, the hire's answer says so, with the count of stopped desks.

**A desk past 128 KB is saved whole, and its seat is told once.** When `write_desk` finds the desk
past the limit, the server copies it beside itself as `STATE-<time>.md`, and the answer asks the
seat to archive what current work no longer needs and to keep open topics and standing decisions
word for word; with most of it still open, it asks for a higher limit instead. It names no size to
reach, and it is not said again until the desk has been below the limit. The limit is
`"desk": { "limit": <bytes> }` in `openovai.json`. Every seat is told where its history is: its
panel, those copies, and the git logs of its projects, searched when it is asked about the past.

**A click on a bullet of the Leader's status quotes it in the reply.** It puts
`(status/HH:MM:SS/N)` at the cursor, the status's time and the bullet's number, and the page keeps
the bullet as it is drawn. At the send, the page writes each such token out as one line,
`> Status (11:50:13) - ` and the bullet's text without its markdown, on a line of its own with no
blank line around it, so what the Leader reads is the bullet as the User saw it, whatever the status says by
then. A token deleted before the send quotes nothing, and after a reload one goes as typed. In the
User's row, a line that starts that way is drawn as a quote; any other `>` stays as typed.

**A turn ends the same on the panel whatever started it.** A turn started by an event of the
server's, a checkpoint or a closing, and a seat's first turn after a restart, now end in the rows a
turn started by a line or a message ends in: a run that failed, the row that says to run
`ovai login` after an expired sign-in, a turn stopped from the page, a process gone before it
answered, a frame never read. An event the Leader never read and is handed again draws no "Not
delivered" row: the panel shows how the event's second delivery ended. That holds for an event
held for a spent usage window too: at the reset it is handed to the Leader, and once more if that
Leader ended before reading it, never a third time, and its panel shows one row for it.

## 0.25.0

**This version pins Claude Code 2.1.300, where the last pinned 2.1.296.**

**What waits for the User is one row above the Leader's box.** The Leader keeps its status in
`STATUS.md` on its desk, apart from its desk file, and calls `confirm_status` at the end of every
turn that brought it anything. The row shows the status as it stood at that call, stamped with the
call's time, and beside the stamp whether anything has reached the Leader since: up to date,
checking, or how many new. A click on the time asks the Leader to check it. The status holds two
kinds of bullet and nothing else: what only the User can do, starting with a bold "Waiting for
you:", and the loose ends, started and stopped or found and not closed, that nobody is on. Work
that is moving or finished, progress and housekeeping stay out of it: a message on the panel says
what happened. A bullet goes the moment it no longer waits or is no longer loose. The Leader keeps
it to one short bulleted list, the waits first, in the same order from one confirmation to the
next, and a ticket or a page is a link with a short label. There is no title, headings or
sections, and the row is as tall as its text; a heading that gets in anyway shows as a plain line.
The row appears after the Leader's first confirmation, and a switch on the Leader's head hides it.

**A panel shows a turn's answer, not its way there.** Words a seat writes before a call are now
held while the turn runs, like the notes between calls. When the turn ends with words of its own,
only those words show. When it ends with no words, what it held shows as ordinary rows. When it
ends in `<noop/>`, nothing it held shows, notes included. Such a turn now counts as having said
nothing, so the Leader is told when it was a line of the User's that it left without an answer.
The first words after a line of the User's or an urgent message came in during a turn still show
at once.

**Claude Code's "the user hasn't heard from you" reminder is off in every seat unless the person sets it.** That
reminder belongs to Claude Code's own command line. A seat's panel shows the call it has out, and
the words it writes between calls are held anyway. A `CLAUDE_CODE_SILENT_TURN_REMINDER` set in the
shell the server starts from stands. The Leader and Workers are no longer told how to answer
the reminder, and they are told that a plan for the next call stays in thinking.

**The platform lines say what has been tried.** macOS is built for and checked with stand-ins on
Linux, but ovai has not yet been run on a Mac. WSL 2 has not been tried, and native Windows is not
supported. A seat may now run `shasum`, the checksum tool a Mac has, beside `sha256sum`: a
workspace taking this version gets a card on the Leader's panel that asks to allow it.

**The User's rows are teal, like the accent.** The User's rows, what the User types to a Worker on
the Leader's panel, and a card's Allow button were a bright green, so the light theme read green
beside the teal accent. They now take the accent's teal in both themes, pale in light and deep in
dark. The Leader's status row stands on a reply's ground instead of a colour of its own: the pill
above it and its fixed place already set it apart. Inline code sits on a fainter grey in the light
theme and a slightly stronger one in the dark.

**An expired sign-in says what to do.** When the instance's claude.ai sign-in has run out and
Claude Code cannot renew it, every turn fails with "Failed to authenticate: OAuth session expired
and could not be refreshed". Under that row the panel now says, once, to run `ovai login` in a
terminal and type again. This shows on the Leader's panel and on a Worker's, since the Leader
fails the same way and cannot pass the word on. It shows again only after the seat has answered
a turn in between.

**The Leader's panel says ahead when the sign-in runs out.** Claude Code keeps the time the
instance's sign-in expires, and warns about it only in its own terminal. The server looks at that
time once a day. Five days before it, the Leader's panel gets one row with the date and the hour,
saying to run `ovai login` before then. An instance that inherits the machine's token, or whose
time cannot be read, gets no row and nothing else changes.

## 0.24.0

**This version pins Claude Code 2.1.296, where the last pinned 2.1.293.**

**A note between calls no longer shows as a second message.** Since 0.23.0 a note a seat wrote
between its calls became a row the moment it came, so a turn that went on to answer in words put
two messages on the panel for one answer. Now the notes are held while the turn runs. When it ends,
they are dropped if the turn answered in words, and shown as ordinary rows if they were all it
said, so a seat that only wrote notes is still heard.

**An answer is written once, after the calls.** The Leader and Workers are told that an answer to
the User is the turn's last text, written once after its calls and never before them. The
Leader's instructions for settling a permission rule now say the same: the cards come first, and
its answer lands after them.

**The head and the message box keep their space from the rows wherever the rows are scrolled.**
The space below the head and the space above the box were the margins of the first row and the
last, so they scrolled away with the rows and a row slid right up to the head or the box. The
Leader's "Waiting for instructions" pill, the last row there, kept a 3px margin of a tool line's
and stood 3px above the box, a pixel less than the 4px of a row. Now the panel puts the one gap,
`--gap` (4px, the space between two rows and between two panels), between its head, its rows and
its box, and the first row and the last keep no margin of their own towards it. On the Leader's
panel with the messages between sessions switched off, the first row shown stands 4px below the
head as well, where it stood 8px.

**The app's icon is teal.** The icon of the installed app and of the browser tab takes the page's
teal accent in place of the slate it had; its rings are unchanged.

## 0.23.0

**This version pins Claude Code 2.1.293, where the last pinned 2.1.289.** With it, a Haiku seat runs
in auto mode too when its auto switch is on.

**`npx @openovai/ovai@latest` installs a release.** With Node.js 24 or newer, npm is a second way
in beside the `curl` one. The package is the release, so the command takes the same flags,
`--root`, `--user`, `--leader`, `--leader-model`, `--worker-model`, `--port` and `--auth`, and
asks on a terminal for whatever is left off; `@openovai/ovai@<version>` installs the one you name.
It downloads nothing: Node.js and Claude Code come with the first `ovai start`, as on the other
way in, and `ovai update` still takes signed releases from GitHub whichever way the instance was
made.
`@latest` is written out because npx reuses a copy it has cached for a name given with no version.
npm refuses a system that is not Linux or macOS, and the installer's usage text now says that the
command is `openovai`, `npx @openovai/ovai@latest` or `./install.sh --source <dir>` in a clone.
The Release workflow puts the tag's package on npm with provenance.

**An open page loads the new version after an update.** A page that was open while the instance
was updated and started again used to show the old page until it was reloaded by hand, with the
new version's buttons missing. Now, when the stream opens again on a server of another version,
the page reloads itself once. What is typed in a composer and not yet sent is put back in its
panel; scroll position and folded rows are not kept, and the panels start from their newest rows.
A page that was opened from 0.22.0 has no such code, so the update into 0.23.0 still needs one
reload by hand; from the next update on, the page does it.

**A Leader reads what waits for it before it stops.** A park ended with "Not delivered: <Leader>
stopped before reading it" when a Worker's report arrived during the Leader's last turn and the
Leader's `stop_session` ended the session on it. Now `stop_session` is refused while a Worker's
message, a line of the User's or an event waits, and the answer names what waits and says to end
the turn, read it and stop again; the Leader's instructions say so. `restart_session` is as before
and carries the queue to the next session. The "Not delivered" row names what was lost, "<Worker>'s
message", "your line" or "the <event> event", and `runtime.log` names the frame in its `queued`
and `dropped` lines, has an `unread` line for a frame answered unread, and has `parking` and
`parked` lines that say whom a park told and how it went, for the tool and for the server's stop.

**Words a seat writes between its calls show on its panel.** On Opus 5.5 and Sonnet 5.5 a note
written between two tool calls reaches ovai as a thinking block, and ovai dropped it, so a seat
that said "now checking the log" before a call seemed silent. Claude Code lists such blocks in the
frame, and each now becomes a row of words on the panel. A turn whose only words are a note is no
longer taken for a silent one. A reasoning summary, an empty note and a note cut off by the output
limit make no row.

**The page draws no day pill.** After a park, the message that woke the Leader was stored a moment
before the start stamp of its session, and the page drew a day pill on the message and another on
the stamp, both reading the same date and time. The page now draws a time pill only where the
server stored a stamp row, a session's start or end, and a stamp less than a minute after the last
one drawn is still hidden. A session that runs past midnight gets no date marker. The notes of
0.11.0, 0.19.0 and 0.20.0 describe the pill as it was then.

**The page's accent is teal.** Links, the border of a focused composer and the other marks the page
draws in its accent were blue and are now the teal of the ovai site, a deeper one on the light
theme and a paler one on the dark.

## 0.22.0

**This version pins Claude Code 2.1.289, where the last pinned 2.1.285.** `lib/RUNTIME` names it,
and the README says so where it lists what ovai relies on that Claude Code does not document.

**A Worker writes a file with the file tools, never through the shell.** Its instructions now say
that a file is created or changed with Write and Edit, and that a `cat > … <<'EOF'`, an `echo … >`,
a `sed -i` or a script whose only work is to write a file puts on the card what the file tools
would have shown as a diff. The sentence stands before the one about a line of more than one
plain command, which is still a one-time script. The hook's refusal of a line with a backtick,
`$(`, `<(` or `<<` says the same: put the pattern in a file with the Write tool and pass it with
`grep -f`, or write the steps in a script with the Write tool, on the desk or in `temp/`, and run
it with `node` or `bash`.

**A command holding a here-document gets no Always rule, and the hook refuses it, quoted or
bare.** Any line with `<<` in it is read neither into the rules a card would save nor into the
sides the hook weighs: its body is text for the program that reads it, and cut at its newlines every
line of it looked like a command. A script written out through `cat > f <<'EOF'` was offered
`Bash(rowsSince:*)`, `Bash(shown:*)` and `Bash(EOF:*)`, rules that name no program, saved into the
settings file for good. Now the card has Allow and Deny and no Always button for such a line, and
the hook answers it before anything runs with the refusal above, so a session usually never raises
the card at all. Both reasons the hook gives now say a held line stops on "a card, or auto mode's
classifier", since a session may be in either mode.

**A card has no Always button where Claude Code offers no rule.** Two kinds of call lose it. One is
a call Claude Code itself marks as one it will not save a "don't ask again" for, such as an MCP tool
that needs the person, or `rm -rf ~`; a press of Always that arrives for one anyway is refused with
"Claude Code offers no always rule on that call; allow or deny it", and the card stays. The other is
a stop on Claude Code's safety check that comes with no allow rule to save: a write to a settings
file, or under `.git`. That check runs before the rules are read, so a rule saved for
the path would never be honoured. A safety-check stop it does suggest a rule for, such as an `rm -rf`
of `.git`, keeps its button. What is protected is Claude Code's to say; ovai keeps no list of its
own.

**Two switches on the Leader's head turn on Claude Code's auto mode.** One is for the Leader's
session and one for the Workers'. In auto mode a classifier settles the calls no rule settles,
where a card would have asked. Both are off at every start of the server and written down nowhere,
and there is no switch per desk. A click asks the server, and every open page draws the answer, so
two pages never disagree. A running session of that role is switched at once over its pipe, with no
restart, and a session started later starts in the mode that role is in. A model with no auto mode,
Haiku, starts in the mode it has and keeps asking as before. When the classifier refuses a call, no
card is raised and the session is told the call failed; the panel gets a row, "Blocked by auto
mode: Credential Exploration — the call", the call cut at 300 characters, and the log holds it
whole. A rule's own refusal is not such a row. The hook refuses such a line before the mode is
looked at, so in auto mode too the classifier never sees it.

**A Leader with no process is grey, and the usage line stays.** A Leader that stopped itself, was
stopped with the instance or died has its dot grey, not red, and says so on its bottom line: "<name>
has left — the next message starts a fresh session", with the Leader's own name. The row that said
it between the sessions is gone, and a stale context size is no longer carried over from the
session before. The account's usage line on the Leader's head is the last reading, kept in
`usage.json` at the instance root, so the line is there after a restart too, with no session
running. It is drawn dimmed once it is a quarter of an hour old, its tooltip ends with "updated at"
and the time it was taken, and a window whose reset has passed is still drawn, with no time to its
reset. The usage endpoint is asked every
five minutes while at least one page is open, and when a page opens or a turn ends, once the last
reading is a minute old; with no page open the clock asks nothing and only a turn's end asks.

**The Leader's head has no state or connection word, and "Disconnected" is its bottom line.** After
the model, the Leader's head holds the version, the usage line and its buttons, and nothing that says
listening, working, waiting or connected: its dot, its bottom line and the cards in its panel say
that. A Worker's head keeps its state word. While the page has no stream, the Leader's bottom line says
"Disconnected" in red, over whatever it said, and every dot is red as before.

**A panel draws its newest hundred rows and loads older ones as the reader scrolls up.** The
Leader's panel and every Worker's draw the newest hundred rows a reader can see, so a long
conversation costs a hundred rows to draw and to resize, not thousands. A reader who lets go of the
newest and scrolls to within a screen of the top gets a hundred older rows before the first one
drawn. A panel that follows its newest row stays at the last hundred. Rows the comms switch hides
are not counted.

**The page has fewer columns in a narrow window.** Below 1800px the Workers are one column, on the
left, in the order their panels appeared, and the right column is gone; a window that is widened
again gives each panel back its side. Below 1240px the Leader's head says its quota as three
percentages, `5% / 7% / 0%`, for the session, all models and the one model with its own window;
the tooltip keeps the labels and the resets. Below 1091px, where the Leader's head no longer fits
beside the Workers' column, the page is one column with the Leader first.

**A turn that ends the Leader's session raises no unanswered event.** The event tells a Leader that a
line of the User's got no words on the panel, and one raised by a turn that was ending the session
was queued on a process about to close and handed to the next Leader, which never read the line.

## 0.21.0

**The page now signs a browser in with a one-time link.** Anything on the machine that could reach
the port used to get the page, and with it the right to answer permission popups and speak as the
User. Now `ovai start` prints a link that works once, for ten minutes, and `ovai url` prints a new
one. Open it once in each browser and that browser stays signed in, across restarts and updates. A
page left open from before the update shows where to get a link until you open one. A `page-session`
with nothing in it is made anew, as a missing one is, and an empty cookie never signs in. The
instance directory is now readable by its owner alone, and so are the files that hold its address
and keys. The page's two keys, `page-session` and `page-link` in the instance directory, sign a
browser in as the page, so a new instance refuses both to the Read tool and to the tools that write
files, and the file view refuses both names at any depth. An instance that has not got the four
rules is asked for them on cards after the update, and nothing is added without a press. The rules
bind the file tools only, and a new instance allows `Bash(cat:*)`, `Bash(node:*)`, `Bash(bash:*)`,
`Bash(sh:*)` and `Bash(curl:*)` itself: a session on a default instance reads either file through
the shell with no permission popup, and so can sign in as the page. That is not new in 0.21.0, and
it is still open. So is the key's cookie: it lasts 400 days, renewed at every load of the page, and
a browser sends it to every local port, not only the page's, so any server on the machine that the
browser reaches under the same host name is handed it.

**A session's secret is no longer in its environment.** The secret a session's calls to the chat are
known by was in the session's process environment, and every process of the same user can read that
at any time through `/proc/<pid>/environ`. One `grep` from any seat found the Leader's secret and
could call `hire`, `retire` or `permission` as the Leader. The secret is now handed over in a file
only this user can read, `desks/<seat>/mcp.json`, named on the command line by its path and removed
when the session first uses it, which Claude Code does as it starts, before it is asked anything:
about a quarter of a second after the start, measured on Claude Code 2.1.285. The environment
variable `OPENOVAI_SESSION_SECRET` is gone. Three things are still open. A process of the same user
that watches for the file can read it in that moment. A process that can read another process's
memory can read the secret there: on Linux that takes ptrace permission, which
`kernel.yama.ptrace_scope` set to 1 limits to a process's own descendants, and set to 0 gives to
every process of the same user. And a seat that runs commands as the user can change ovai's own
code, which every session runs.

**The Leader is no longer told that only its words after the last tool call reach the panel.**
The context error said so, and it was never true: every text a session writes in a turn is a row
on its panel, before a tool call as much as after one. A Leader that believed it wrote its replies
twice, once before its calls and once after them. The instruction is otherwise the same: write the
desk, call `restart_session`, then "Back in a moment" as the whole reply.

**The Leader's last word before the User speaks again stands alone.** The User reads it first, on
a panel full of Workers' messages. The Leader is now told it says where things are now and the one
question open, so that nothing above it needs reading to act on it.

**Every session is told what Claude Code's two nudges mean.** Claude Code adds lines of its own
to a turn. "[Your previous response had no visible output …]" looks at the last response of the
turn only, so a session that had already said its words could read it as "my words were lost" and
say them again. The common frame now says the words are on the panel already and are never said
again: say what is still unsaid, or reply `<noop/>`. "The user hasn't heard from you in a while …"
counts calls, not the panel, and a `message` is not among them. The sentence that said to reply
`<noop/>` to a request for a visible response is folded into this paragraph.

**Every session is told that an answer is words in its reply.** This closes a gap in what reaches
the panel. A session could answer in its thinking or on its desk, end the turn as `<noop/>`, and
the panel showed nothing; a later "as above" then pointed at words nobody had seen. The common
frame now says that thinking and the desk reach nobody, that a turn which answers the User is
never a `<noop/>` turn, and that "above" points only at words written as text.
It also says an answer to the User is written as text before the turn's first call, never only
in thinking.

**Every session is told the scratchpad Claude Code gives it under `/tmp` is the one exception to
"nothing goes in `/tmp`".** With `CLAUDE_CODE_ARTIFACT=1`, Claude Code gives every seat a
`/tmp/claude-<uid>/` scratchpad and a line in its system prompt telling it to use that instead of
`/tmp`, and writes there raise no card. The common frame said `/tmp` stops on a card, while Claude
Code told the seat to use it. It now says the scratchpad is for what nobody but the seat reads
again, and that anything another session, a later session or the User needs goes in `temp/`.

**A model may name the effort it runs at: "opus/high".** The Leader's model, the workers' model,
a desk's `MODEL` file and `hire`'s `model` all take "model" or "model/effort". The part before the
slash goes to Claude Code as `--model`, as before, and the effort goes as `--effort`. With no effort
written, no `--effort` is passed and Claude Code picks its own for the model, which is `medium` for
Opus 5.5 and Sonnet 5.5. The effort is not checked against a list, and neither is the model.
Claude Code answers an effort it does not know with a warning on stderr and runs at its default.
ovai keeps a session's stderr and shows it on the panel only when the session ends before answering,
so the warning of a session that goes on running is not shown. Everywhere a model is shown, it is
shown as written: "opus", "opus/high", "claude-opus-5/low". A seat no longer inherits
`CLAUDE_CODE_EFFORT_LEVEL` from the shell the server was started from. Claude Code reads that
variable before `--effort`, so a value left in that shell would have set every seat's effort over
the one written here.

**A new workspace runs its Leader on Opus and its workers on Sonnet.** The installer now offers
"opus" for the Leader and "sonnet" for the workers, where it offered "opus" for both. By
benchmarks, Sonnet 5.5 on high effort performs near Opus while being cheaper. A workspace that is
already installed keeps the models it has.

**The Leader is told a hire's model may name an effort.** Its instructions and the `hire` tool say
a model is written as "model" or "model/effort". The tool gives "opus" and "claude-opus-5/low" as
examples and names the levels Claude Code takes: low, medium, high, xhigh and max.

**Fast mode stays off for the sessions on the page, and the guide says why.** Claude Code's fast
mode runs Opus faster at a higher price per token, billed from the account's usage credits. A
session on the page runs in print mode, where Claude Code turns fast mode off unless the `--settings`
it is started with say `"fastMode": true`. ovai does not pass that, so fast mode is off whatever the
person's own Claude Code setting says. Passing it would switch fast mode on for every session ovai
starts, not only make it available. At the command line a person turns fast mode on for the one
session in front of them. Here the Leader starts Workers on demand, and ten of them could run up a
large bill within minutes. Fast mode may come back later as a choice per Worker, beside its model
and effort.

**The text after an inline `<code>`, `<pre>`, `<kbd>` or `<script>` in a row is escaped.** This
closes a gap in how a row's markdown is drawn. The tag itself was escaped, but marked handed over
the text after it as already escaped, in that paragraph and in every heading, list item, table
cell and quote after it until the tag was closed. A tag with no `>` of its own in that text was
drawn on the page as live HTML, closed by the `</p>` after it, so a reply or a message between
sessions could put a script on the page. That text now goes through marked's own escaping, like
any other text; an entity such as `&amp;` reads as it did.

**The page is sent with a Content-Security-Policy.** This closes a second gap behind the one
above: the page had no policy, so HTML that got into a row could run as the page, with its
secret. It now runs its own two inline scripts and its one inline style, each allowed by the
digest of its text in page.html, and nothing else inline, so an event handler or a script tag a
row brings with it is not run. Everything else comes from the page's own origin, as the file
view's does; nothing may frame the page, and it sets no base address and sends no form.

**The file view refuses credential files by name at any depth, and a file with a second name.**
This closes a gap in what the view shows. It refused a Claude Code home only at the top of the
instance directory, and credentials only under two names, so a nested instance's `.local/`,
`.ssh/id_rsa`, `.aws/credentials`, `.git-credentials`, `.netrc`, `.npmrc` and `.pgpass` were shown.
It now refuses a Claude Code home, a `.git`, `.ssh`, `.aws` or `.gnupg` directory anywhere on the
path, and `.credentials.json`, `.git-credentials`, `.netrc`, `.npmrc`, `.pgpass` and `.env` files at
any depth. A hard link to a refused file could be shown under a name of its own. The view cannot
see a file's other names, so it now refuses any regular file that has more than one. The list goes
by name, and a copy of a credential under another name is still shown.

**A new instance refuses the account's credential to the Read tool and the tools that write files.**
This closes a gap in the seeded rules. `Read(/**)` reached `.local/.credentials.json`, the account's
access and refresh token, so any session could read it with the Read tool and no permission popup. A
new instance now carries `Read(/.local/.credentials.json)` and `Edit(/.local/.credentials.json)`
among its deny rules. It refuses that one file and not the rest of `.local/`, because Claude Code
keeps large tool results and skills there for a session to read. An update counts both rules for an
instance that has not got them and adds neither: the server asks for each on a card of its own, at
every start until it is answered, and the press decides. The rules bind the file tools only, and a
new instance allows `Bash(cat:*)` and `Bash(node:*)` itself, so a session on a default instance
still reads the file with no permission popup. A `Bash(...)` deny would stop one spelling of the
command out of endless ones, so none is added.

**A panel no longer masks the word after "key:" or "secret:" in what is said.** Masking replaced
the value after any word that names a secret, and it did that in replies, messages and the User's
own prompts as well as in commands. So "public key: HTTP 403" was shown as "public key: *** 403",
and "Actions secret: the Release job" as "Actions secret: *** Release job". It also reached across
a line break, so a list item after a line ending in "secret:" lost its `-` and the list broke.
Now what is said in words is masked only for a token's own shape, such as `sk-…`, `ghp_…`, a JWT or
a Bearer value. A tool call's line and runtime.log are masked by name too, as before. A name and its
value count only when they are on the same line. A password written in prose, "password: hunter2",
is now kept as written.

**An update takes only a signed release.** This closes a gap in how a release reaches an instance.
`ovai update` took whatever archive the releases API named, and `openovai` whatever the tag's
archive held, and neither checked a byte of it. A moved tag, a mirror, or anything between the
machine and GitHub could hand an instance other code to run. Each release now carries its package,
`SHA256SUMS` and a signature made by the release workflow. `ovai update` checks the signature with
the keys in the instance's own `lib/RELEASE_KEYS`, checks the package against `SHA256SUMS`, and
checks that the `lib/VERSION` inside matches the tag, all before anything is replaced. It never
takes GitHub's own archive of the tag. `openovai` checks the same with `ssh-keygen` before it
unpacks anything, and now needs `ssh-keygen` from OpenSSH 8.1 or later. The release key's
fingerprint is `SHA256:aPDZIYeTixbEFoDRX5ytVJ+TvZub0hlFDreET4iB8Lk`. Three things are still open.
The update to this version is itself taken the old way, unchecked. Get the `openovai` command again
with the `curl … | sh` line so it pins the key too, since a copy installed earlier never checks. And
the signature proves a release was made by the repository's release workflow, not that anybody
reviewed it: whoever controls the repository can have a release signed, and the key is a repository
secret, which a workflow run from any branch that somebody with write access pushes can read.
`update --from` a directory is not checked, as before. An instance on 0.21.0 cannot
`update --downgrade` to 0.20.0 or earlier from GitHub: those releases carry no signed package, and
the updater refuses them with "carries no signed package". `update --from` a directory of that
release still works.

**ovai introduces itself.** `lib/templates/introduction.md` says in one screen what ovai is, what it
does not do, where Claude Code's own commands go and how to ask about the tool. It is filled with
the instance's root and the version in `lib/VERSION`: a release number, or the commit an instance
taken from a checkout is on. An instance with no version file gets a heading that names none.
The page shows it on the Leader's panel, as markdown and unfolded, the first time the server starts
on a version: on a fresh instance and after each update. `introduced` at the root holds the version
last shown. Delete it to see the introduction again at the next start.
The Leader is handed the same text in its instructions, in a frame of its own after its role, and
is told to answer a question about the tool from ovai's guide, in the asker's own words. Workers
and admin mode get neither.

**The Leader answers questions about ovai from ovai's own guide.** `lib/guide` is a Claude Code
plugin named `ovai`, passed to the Leader's session with `--plugin-dir`. Its one skill,
`ovai:guide`, is picked when the person asks how to do something here, in their own words or
ovai's, and reads the topic page the question is about. It lives in `lib/`, so an update replaces it
together with the code it describes. Workers and admin mode are not given it. It has nine topic
pages: setup and update, panels and the team, permission popups and rules, slash commands and admin
mode, Claude Code settings (the sandbox among them), MCP servers and plugins, knowledge and
customization, the workspace layout, and what ovai cannot do.

**`ovai start` says what sessions get of the shell's Claude Code variables.** This closes a gap:
what ovai removed or set for its sessions was said nowhere, and a variable left in the shell the
server was started from could change every seat without anybody seeing it. `ovai start` now prints
one line per Claude Code variable, sorted by name, under "Claude Code variables (values masked):",
and `ovai configuration` prints the same lines last, under "claude variables". A variable found in
the shell reads `(removed)`, `(overridden: <the value sessions get>)`, `(overridden)` or
`(passed on)`; one ovai sets that the shell did not have is shown with its value alone.
`ANTHROPIC_MODEL` reads `(overridden)`: every seat is started with `--model`, which wins over it on
Claude Code 2.1.285. The lines are written at each start to `claude-variables` at the root, which
only its owner can read, and both commands read that file, never the shell they are typed in. The
variables are every `CLAUDE_` and `ANTHROPIC_` one and a short list of others Claude Code documents.
Values are masked before they are written: a name that says key, token, secret, password,
passphrase, headers or auth is shown as `***`, and so is every query value of a URL. A token in a
URL's path has no name to be found by, and it is shown as it is.

**A link that cannot open on the desktop says why.** The server hands a file or directory link to
the desktop's opener in its own environment. Started outside the desktop, through `su` for
instance, it has no display, and on Linux the page showed only "xdg-open exited with 3", with
nothing in the log. With neither `DISPLAY` nor `WAYLAND_DISPLAY` set, the page now says "the server
runs without a desktop session, so nothing can open it", with the opener's exit after it. Every
open that fails writes an `unopened` line to `runtime.log`, with the path from the instance
directory and the reason. Start the server from a terminal of the desktop session to open links.

**The Leader is told when it left the User's line with no words.** Sometimes the Leader read what
the User typed and ended its turn without a word on its panel: nothing, only `<noop/>`, or only
calls. The User was left without an answer. Now the server tells the Leader at once, with an
`unanswered` event that names the time of that line, and the Leader answers it in words. The
event comes once for such a turn, and a turn that reads it never raises another, so it cannot
loop. A turn that failed, or that the page stopped, raises none. It catches a turn with no words,
not a turn whose words answer something else. Workers are not told: what the User types on a
Worker's panel already reaches the Leader.

**Sessions are no longer told that everything in `/tmp` stops on a permission popup.** It holds
for the file tools only. An allowed shell command such as `cp` or `find` runs there with no popup,
because a shell rule matches the start of the command, not the paths it names.

**New default rules are asked on cards, not listed in the terminal.** An update used to print every
rule a new instance starts with that yours lacked, and the Leader had to ask for each one on a card
with Allow, Deny and Ask, which made it easy to press the wrong one. Now the update prints one line,
and ovai itself raises a card on the Leader's panel for each such rule, at every start of the
server. The card says that the rule came with the update, what it does and why. It has two buttons:
what ovai recommends, labelled as what it does (Allow, Deny or Ask every time), and Ignore. Ignore
is remembered in `.claude/ignored-defaults.json`, and that rule is never asked again. A rule you
took out earlier gets the same card. A rule you hold in any list, even another one than ovai's, is
left alone. A card nobody answered comes back at the next start. The Leader is not told about the
press.

**`ovai update --from` says what is wrong with a path.** A path that did not exist, or that the
user running the update could not read, was asked for as a web address, and all the update said was
"did not answer (ERR_INVALID_URL)". Now only an http or https address is fetched. Anything else is a
directory, and the update names it and says that it does not exist, that it cannot be read (with the
reason, such as EACCES), or that it is not a directory.

**The Leader is told when nobody is doing anything.** When every running Worker has been idle a
minute, with nothing waiting for it, and the Leader is not on a turn, the Leader gets one
`all-idle` event naming them: usually a report or a `done` it has not acted on. It comes once, and
again only after a Worker has taken a turn; the Leader's own turns do not bring it back. A Worker
waiting on a permission popup is not idle, and with no Worker running nothing is sent. The minute is
`idle.all` in `openovai.json`.

**A newer Claude Code, and Sonnet 5.5.** This version pins Claude Code 2.1.285, where the last pinned
2.1.280; the node it brings is the one it brought before. Claude Code 2.1.284 is the first that
knows Claude Sonnet 5.5, so a Leader or a Worker can now run on it: `sonnet` resolves to
`claude-sonnet-5-5` on the Anthropic API, and the full name works too. Every session on the page is
now started in Claude Code's default permission mode, `--permission-mode default`, so a call no rule
settles still comes to a permission popup: a plain `claude -p` on 2.1.285 with no mode configured
starts in auto mode, where Claude Code's classifier decides such a call itself, and a
`permissions.defaultMode` in a settings file would do the same. An instance takes the new Claude
Code the way it takes any other change to the toolkit — `ovai update`, and the sessions started
after it run on it.

## 0.20.0

**An update is finished by the version it brings in.** `ovai update` used to finish in the code it
was replacing, so a hook or a retired file a new version added was left out until somebody wired it
by hand. From this version on, it swaps the payload, then runs `bin/ovai update --finish` from the
payload it just put in place. That fetches the new runtime, takes away what the new version
retires, seeds what is missing, wires the hooks and turns attribution off, all in the new code.
`ovai update` on the version the instance is already on no longer says "Nothing to do": it runs the
same finish. Taking 0.20.0 itself is still finished by the version before it, so run `ovai update`
a second time once it is through.

**`ovai update --from <checkout>` takes a build of main, named by its commit.** A directory that is
a git checkout is taken only when it is on `main` with nothing `git status --porcelain` lists;
otherwise the update refuses in one line that says which. The instance is then on the first 8
characters of that commit's hash (`12345678`), and that is its version wherever ovai shows one
(`ovai configuration`, the page, the server's health). A hash has no order: a release is always
taken onto a build, with no `--downgrade` and never "Nothing to do"; another commit is always taken;
the same commit replaces nothing and runs the finish, as the same release does. A directory that is
not a checkout — an unpacked release — is taken as before. Going back with `--downgrade` to a
version older than 0.20.0 no longer ends in "finishing it failed": the finish is not handed to a
version that does not take it. The hooks in `.claude/settings.json` still name `lib/hooks/run.sh`,
which the older version does not have: the downgrade says so, and they must be rewired by hand. An
instance on 0.19.0 reads a checkout as the release its `lib/VERSION` names, so the first build is
taken with the checkout's own updater:
`node <checkout>/lib/ovai.mjs --root <instance> update --from <checkout>`.

**`install.sh --source <checkout>` puts the instance on the commit it was installed from.** When
the source is a git checkout with nothing `git status --porcelain` lists, on any branch, the
instance is on the first 8 characters of that commit's hash, as a build taken with `update --from`
is. A source with changes, or one that is not a checkout, is installed on the `lib/VERSION` it
carries, as before. `update --from` still takes only `main`.

**The Leader's panel head shows the version the server runs.** After the connection word and
before the quota, behind the same dot: `Bobby · opus 53k · listening · connected · 0.20.0 · 55% (46m)`,
or the 8-character commit on a build (`… · connected · 12345678 · …`). The page takes it from the
snapshot the server sends first, which now carries `version`.

**The Leader gives the whole open list in two cases, said plainly: when the User asks where things
stand, and when the Leader asks the User what to take next.** The instruction used to read as
though the Leader were the one telling the User where things stand. A Leader hired before this
version keeps the persona it was rendered with.

**A turn with nothing for the panel says `<noop/>`, and the panel shows nothing.** Claude Code asks
for a visible response once whenever a turn ends with no words, which used to put filler like
"Nothing to report." on the panel. The Leader and Workers are now told to reply exactly `<noop/>`
in that case: after a sent report, with nothing in flight after a restart, and (for the Leader)
when a turn holds nothing for the User. A reply that is exactly `<noop/>`, spaces aside, is kept
in the panel's conversation marked `noop` and is not drawn, and the turn gets no silent row either:
the panel shows nothing. Words that only mention `<noop/>` show as usual. A reply that has words
and then ends in `<noop/>` shows its words, as they were written, without the marker at the end:
those words were sent, so they are shown. The Leader and Workers are told so, and told to send
the words alone or `<noop/>` alone. Sessions hired before this version keep the persona they were rendered with.

**ovai's own mechanics for every seat live in `lib/templates/common.md`, in a frame that names it.**
A Leader's and a Worker's instructions now open with `<ovai source="lib/templates/common.md">`,
then the role's template in `<ovai source="lib/templates/leader.md">` (or `worker.md`), then the
User's customization frames as before. So every instruction says where it came from, and
`customization/common.md` holds only the User's own lines. `common.md` takes the same placeholders
as the role templates. Its first content is the `<noop/>` definition, stated once; the role
templates point to it. A subagent is not given it: the SubagentStart hook still hands a subagent
`customization/common.md` alone.

**What the Leader and a Worker are told alike is said once, in `lib/templates/common.md`.** The
desk and `write_desk`, the three directories and where nothing goes, the frames and the queue,
`message` and `room`, where a turn's words land, the `restarted` and `undelivered` events, the
permission card and Claude Code's own directories, the customization frames and what a line in
them is, the knowledge notes, and the brief budget used to be written twice, once in each role's
template, in wordings that had drifted apart. They are now one text in the common frame, and the
role templates keep only what is theirs. Both roles are now told what only one of them used to be:
the Leader that its own unsettled call stops on a card, that `/tmp` asks, that the desk title is
how everybody sees what everybody is on, and that the frames are there to be followed; a Worker
how long a seat has been idle, and that a message to a Worker that is not running is refused while
one to the Leader starts it. The restart event no longer tells either role how to pick the work up
beyond going on from what the desk says. Sessions hired before this version keep the persona they
were rendered with.

**The server answers only to its own address.** A request whose `Host` is not `127.0.0.1:<port>`
or `localhost:<port>` is refused with 421 on every route, the page included. A request that changes
something (anything but GET, HEAD, OPTIONS) and carries an `Origin` is refused with 403 unless that
origin is `http://127.0.0.1:<port>` or `http://localhost:<port>`. Before this, a web page whose own
name was pointed at 127.0.0.1 could load the page, read its secret and drive every seat. ovai has
had no security hardening, and this closes that one gap and nothing else: any process or user on
the machine that connects to the port directly still gets the page and its secret from `GET /`.

**A file a reply names opens read-only in a tab of its own.** A backticked path in a reply or a
message, or a markdown link to one, is a link when the file view would show that file, and plain
code when it would not. `path:12` links the path, and the line stays in the words. Paths are read
from the instance root and nowhere else. The view is `/view/<path from the instance root>`:
- a markdown file is drawn the way a reply is, its fenced code highlighted;
- a code file is one block in its language, from the extension or, for `Dockerfile`, `Makefile`
  and `CMakeLists.txt`, the whole name, highlighted with every language highlight.js ships, in
  the theme's colours, its lines numbered in a gutter beside the code that a selection never takes;
- any other text goes in a plain block, its lines numbered the same way.

The view is the file's content alone, across the whole page. Nothing inside the page scrolls and
no line wraps: a wide line, code block or table widens the page, and the window's two scrollbars
are the only ones, always shown, so the toggle in the corner never moves. The toggle, fixed in the
bottom right corner, reads `View source` and swaps the drawn file for its text as it is, in
place, its lines numbered outside the text; the choice is kept nowhere, and a reload draws the
file again. A file larger than 256 KB opens as that text alone, never highlighted and with no
toggle. The view's window is titled as the page is, with the file's path from the root after it
(`OpenOv AI ~/workspace/desks/Paul/STATE.md`), and shows the page's own icon.

The page and the view are drawn in the theme the page last chose, from their first paint: the
page keeps its theme in a cookie for its port as well as in its storage, and the server writes
that theme into both before they are sent, the window's ground and an installed app's title bar
included. A page kept dark no longer opens light for a moment.

It shows a regular file whose real path, symlinks followed, is inside the instance, and which is
at most 1 MiB of UTF-8 text. It never shows the instance's Claude Code home (`.local/`), a `.git`
directory, a `.env` or `.env.*` file, or a `.credentials.json`, however the name is cased, since on
a filesystem that ignores case `.GIT` is the same directory as `.git`. The server runs that same check on
every row it sends, to decide which paths the page links, and again when a link is opened. The page
sets its secret as a cookie for its own port (`HttpOnly`, `SameSite=Strict`), and the view answers
only a request that carries it. The view's page allows no inline script or style and is not cached.
The Leader and the Workers are now told to name a file or a directory by its whole path from the
instance root every time, never by its bare name under a line that names its directory, and one
outside the instance by its absolute path.

**A web page a reply names opens in the browser.** Clicking a link to an `.html` or `.htm` file
opens it the way a double click in a file manager does: the server hands its real path to the
desktop's opener (`xdg-open`, or `open` on macOS), and the default browser opens it as a `file://`
tab, where the files it loads beside it load too. The view shows no web page, its source
included, and says where it opens. This is the one route that starts a program on the machine,
so it is narrowed:
- it takes only a POST whose `Origin` is the server's own and that carries the page's cookie;
- the file must be one the view would show;
- its real path must end in `.html` or `.htm`, so a page's name that leads to a `.desktop` file
  opens nothing;
- the opener is given the absolute path as an argument, not a shell line.

**An image a reply names opens in the image viewer.** Clicking a link to a `.png`, `.jpg`, `.jpeg`,
`.gif`, `.webp`, `.bmp` or `.svg` file, in any case, opens it as a web page's link does: the same
POST, the same `Origin` and cookie, and the desktop's opener given its real path. An image is not
text and is often larger than the view reads, so it is held to where it is rather than to what the
view would draw: inside the instance by its real path, none of what the view never shows (the
Claude Code home, `.git`, `.env`, `.credentials.json`), a file, and an image by its real path's
extension, so an image's name that leads to a `.desktop` file opens nothing. The view shows no
image and says where it opens.

**A directory a reply names opens in the file manager.** A backticked path or a link to a directory,
with or without a slash at its end (`temp/shots/` or `temp/shots`), is a link, and clicking it opens
the directory the way an image's link opens the image: the same POST, the same `Origin` and cookie,
and the desktop's opener given its real path. It is held to where it is: inside the instance by its
real path, so a symlink to a directory outside it opens nothing, and none of what the view never
shows (the Claude Code home, `.git`). A name with a slash at its end opens only a directory. The view
shows no directory and says where it opens.

When the opener is missing or fails, the panel says so beside the link. This closes the ways in
that the checks above name, and nothing else. A page opened this way runs as a local file in the
browser, with whatever that browser lets a `file://` page do.

**A User's message that waited says only when it went in.** Beside its stamp, a message that waited
five seconds or more used to read `delivered 22:31:01 ✓ — 10 seconds after 2026.09.26 Saturday
22:30:52`. It now reads `delivered 22:31:01 ✓ 2026.09.26 Saturday 22:30:52`: the delivery time, then
the time it was typed. When a message is queued and delivered is unchanged.

**Every path ovai shows is read from the instance root, or absolute outside it.** The instructions
no longer call the desk the session's working directory, since a session runs in the instance
root. They name the common note `knowledge/common.md`, and a note cites its own files as
`knowledge/files/…`. `index` and `validate` name each note `knowledge/<name>.md`. Sessions hired
before this version keep the persona they were rendered with. On the panels, a tool line such as
`Reading …` shows a file inside the instance from the root and any other file by its absolute path,
and never writes the home directory as `~`. The installed app is named as the page's title names
it, such as `OpenOv AI ~/openovai`, so the apps of two instances are told apart in a launcher; an
app installed before takes the name when the browser next reads the manifest. When the installer or
an update refuses a directory that is not an instance, it names each missing entry by its whole
path, such as `<source>/lib/VERSION`.

**The hooks run on ovai's own node.** The two hooks in `.claude/settings.json`, the one that lets
a compound of allowed commands through and the one that hands a subagent
`customization/common.md`, used to run `node`, which was whatever node the session's PATH had.
On a machine with no node of its own, every Bash call hit a failing hook. They now run
`sh "${CLAUDE_PROJECT_DIR}/lib/hooks/run.sh" compound` and `… subagent`, which starts the node the
instance's version pins. `ovai update` replaces the old commands with these and keeps any hook of
your own.

**The installer takes a Mac.** `openovai` and `lib/runtime.sh` used to refuse anything but Linux.
They now take macOS too, and fetch the `darwin-arm64` or `darwin-x64` Node.js archive from
nodejs.org. Claude Code comes from the same `npm install`, which picks its macOS build by itself.
Where there is no `sha256sum`, the archive is checked with `shasum -a 256`, and a machine with
neither is refused before anything is taken as verified. Assumes: this has been tested with a
stand-in `uname` and `shasum` on Linux, not yet run on a Mac.

**On a Mac, ovai finds its own processes with `ps`.** Linux reads `/proc` as before. A Mac has no
`/proc`, so there `ovai update` found no running session to refuse over, a seat's leftovers were
never ended, and "port taken" could not say who held the port. On a Mac the process table is now
read from `ps -A -ww -o pid=,command=` and `ps -A -ww -E -o pid=,command=`: what the second line
has beyond the first is the environment. The port's holder is read from
`lsof -nP -iTCP:<port> -sTCP:LISTEN -t`. A Mac gives a command's arguments back as one line, so a
session is recognised by the toolkit's claude command appearing anywhere in it, as a word of its
own. That errs toward leaving a process running. Assumes: that `ps -E` prints a user's own
processes' environment after the command, one space apart, and that `lsof` answers the same way
on a Mac. The checks use stand-ins that print that, and nothing has been run on a Mac yet.

**On a Mac, the usage line stays empty, and the log says why.** The usage line reads its
percentages with the token Claude Code keeps in `.credentials.json` in the instance's home. On a
Mac, Claude Code keeps the sign-in in the Keychain instead, and ovai does not read the Keychain.
So there, the head shows no usage line rather than a number it does not have. The quota guard
still holds sessions at the 5-hour and 7-day limits, from what each turn reports. The weekly limit
of a single model, which only the usage line reads, is not guarded. When there is no token, the
server log now says so once, and on a Mac it names the Keychain. Assumes: where a Mac keeps the
sign-in is taken from Claude Code's documentation, not seen on a Mac.

**Where ovai runs is written down.** The README's requirements now say Linux or macOS. On Windows,
ovai runs in WSL 2 as on Linux, with the instance kept in the Linux file system and off `/mnt/c`.
Assumes: WSL 2 has not been tried.

**`ovai configuration` reads the credential from the exit status of `claude auth status`.** That
status is the part Claude Code's CLI reference documents: 0 when signed in, 1 when not. The JSON
it prints beside it used to be read, and is not any more. Any other status says `cannot tell —
Claude Code did not answer`, as a claude that could not be started does.

**The Leader says "Back in a moment", with a capital B, before it restarts itself.** A Leader
hired before this version keeps the persona it was rendered with.

**A permission card stays inside its panel, however long the rule.** Always used to carry the
rules it saves on its own label, so a rule with a long path pushed the button out of a narrow
Worker panel, and the row broke up by the label's length: Allow on the left, Always on a row of its
own, Deny on the right. The rules are now shown on the card under `Always allow saves:`, one to a
line, wrapped at any character and scrolled past a few lines. The buttons read `Allow`,
`Always allow` and `Deny`, always in that order. On a Worker's panel they share the card's width
equally, a label too long for a very narrow panel wrapping inside its button, and the reason a deny
needs has a whole row under them. On the Leader's wider panel they are as wide as their labels, and
the reason takes the rest of their line. A question's Send and Cancel and a rule request's three
buttons are laid out the same way.

**A permission card says when a subagent made the call.** A call one of a session's subagents
made used to reach the panel as the seat's own. The card now says so under its heading, in the
words the session started the subagent with: `from its subagent Explore — “find the card CSS”`.
Where the server did not see that subagent start, the card says `from a subagent`.

**The Leader's panel always ends with a pill that says what it is at.** The line that said what
the Leader was at used to be the last row of its panel only during a turn, so each time it came and
went every row above it moved up and back down. It is now a pill like the one between two days,
always there as the last row: "Waiting for instructions" between turns, "Working…" on a turn (it
said "Thinking…"), and the call the Leader has out while it has one. It is one line high whatever
it says, a long call cut with an ellipsis, so no row moves for it. New rows go in above it, so
the pill is never taken out and put back. A panel at the newest row scrolls to a new row before
it is drawn, so the pill never drops below the edge for a moment. It scrolls with the rows:
scrolled up, it is out of view. A call stays on it for one second at least (it was half a
second). Nothing queues behind it: when the second is up, the pill says what the Leader is at by
then, so ten calls of 10 ms show the first for a second and then the newest word, never the ten
in turn. When the turn ends, the pill says "Waiting for instructions" at once. Nothing on the page
casts a shadow, the pills included.

**A Deny says who gave it.** A Deny on a card used to reach the session as its bare reason, or as
"not allowed by the Server" with none, and a session could take a reason like "this is a test" for
something the call's own output made up. The call's error now reads `<User> denied this call on
the panel: "<reason>"`, or `<User> denied this call on the panel.` with no reason, under the
instance's user name. Every session is told that a Deny comes back that way and is the User's
answer, not an injection.

**A card nobody answers is a Deny after 10 minutes, or 2 for a subagent's.** A card that holds a
session's call, the permission card or a question, used to hold it for as long as nobody pressed,
and the session and everything queued behind it with it. Now it leaves the panel as an answered
card does: after 10 minutes, or after 2 when one of the session's subagents made the call, since a
subagent is not built to be stopped and the session's prompt cache lives 5 minutes. The session
gets `<User>, the person who answers permission cards on the ovai page, did not answer this card
within <N> minutes, so it was denied: try something else.` as the call's error, and the panel says
`Waited <N> seconds for permission, timed out: <the call>`. This applies to the Leader and the
Workers alike. The clock is read once a minute, so a card goes within a minute after its time. A
rule card the Leader raises with `permission` holds no call and never times out. The Leader's
`<server-event type="permission" who="…" minutes="…">` now comes when a Worker's card times out,
with 10 or 2, not while it still waits, and the `permission.wait` setting it used to be sent on is
gone. What every session is told says that this Deny is nobody's answer: the session goes on with
what it can do without the call, says what waits on it, and asks for it again once the User is
back, never looking for a way round it.

**An urgent message the Leader sent reads `To <name> (urgent)` on its panel.** It used to read
`Urgent to <name>`, which looked like a sender named Urgent. It is now a `To` row like any other,
marked urgent after the name.

**A note never names a desk or the archive as its source.** A desk is filed away when its seat
retires, and what is filed away is history, so a note that sent its reader there sent them after
something that had moved. Every session is now told that what a note needs from a desk is copied
into the note, or under `knowledge/files/`, and `validate` reports a source whose path starts
with `desks/` or `archive/`, one line each, saying why. It still checks the form only and opens
nothing. A note that already names one is reported on the first `validate` after the update.

**The space above the message box is the space between two rows.** On every panel the last row
used to stand 9 to 10px above the box, more than twice the 3 to 4px between two rows, because the
panel's own gap and an empty stack of cards each added one more. Now the last row's own margin is
the whole space. A card stands 4px from the last row, from the next card and from the box.

**The space below a panel's head is the space between two rows too.** The first row, a message,
a tool line or a pill, used to stand 6 to 7px below the head, because a margin of the head's own
was added to the row's. Now the first row's own margin is the whole space.

**The pill between two days, and the one between two sessions, is spaced like a tool line.**
`2026.09.27 Sunday 12:16:31` and `Bobby has left — the next message starts a fresh session` used
to stand 12 to 14px from the rows around them. They now stand 3 to 4px from them, as a tool line
does, and a pill whose words wrap stays one pill.

**Scrolled up on any panel, one click takes you back to the newest row.** The pill at the bottom of
the Leader's rows used to come only when a row landed below where you were reading, and a Worker's
panel had none. Every panel now shows it as soon as you are scrolled more than 80px above the
newest row, saying `↓ latest`. On the Leader's panel it says `↓ new messages` once a row lands below
you. A click on it takes you to the newest row either way.

**A seat has the Artifact tools, as `claude` at the command line does.** Claude Code withholds
Artifact, ArtifactComments and ArtifactData from a session in print mode unless
`CLAUDE_CODE_ARTIFACT` turns them on, and every seat runs in print mode. A seat now starts with it
set to `1`. A value already in the environment the server starts from is yours and stands, `0`
included. `ovai claude` is your own session and is left as Claude Code has it.

**A seat has the claude.ai account's connectors, as `claude` at the command line does.** MCP servers
added to the claude.ai account the instance signs in with reach every seat again, beside the
instance's own server and whatever admin mode added. A call to one is a card, as any tool the
permission rules do not name. To keep them from the seats, set `ENABLE_CLAUDEAI_MCP_SERVERS=false`
in the environment `ovai start` runs in: every seat inherits it.

**Every seat is told the instance root by its whole path.** The first paragraph of
`lib/templates/common.md` now opens with "The instance root is /…/, and it is your working directory:
every path in these instructions — `desks/`, `projects/`, `temp/`, `knowledge/` — is under it."
Told only its desk, a session had been seen to take the directory around the instance for its root.

**A turn that already said something just ends.** The Leader and Workers are now told that words
once written stay on the panel, and never to make a call only to start a fresh reply that holds
`<noop/>` alone. A session had written its words, then run a Bash call that did nothing to get that
fresh reply.

## 0.19.0

**The Leader stops and restarts Workers; a Worker only works.** A Worker no longer has
`stop_session` or `restart_session`, and is no longer told of its context or asked to stop itself.
All of that is the Leader's now:

- `stop_worker` and `restart_worker` close one Worker. It is told its session is closing, writes
  its desk, and goes when that turn is over; a restart starts its successor on the desk. With
  `interrupt`, the turn it is on is cut first. Both answer at once, and the Leader hears the
  outcome as a `stopped` event: why is stop, stop-deadline, restart, idle, idle-forced or quota;
  restart-failed when no successor could be started, with the reason as the body; and exited when
  the Worker's process ended on its own, closing or not, with what it said as the body.
  A desk not written within the deadline (5 minutes after an interrupt, the park deadline
  otherwise, or the one given) is taken as it was last written.
- A Worker's context reaches the Leader, not the Worker, as a `context` event naming the Worker —
  at the warning size and at the error size only. At the error size the Leader restarts it with
  `restart_worker` at a moment that suits the work.
- That size is measured at every request of a turn, so a long turn is told when it passes a size.
- `message` takes `urgent`, the Leader's only: it reaches a Worker mid-turn, at its next tool call.
- A Worker says it is done with the new `done` tool, with a one-line note if it likes. The Leader
  gets a `done` event and decides whether it stops. The report still goes as a message.
- The Leader's own session is unchanged: it still ends and restarts itself.
- Every seat is told its desk and desk file as whole paths, with the instance root joined, where
  it was told `desks/<Name>/`. A session left to work out the root has guessed wrong, reaching for
  another instance's desk of the same name when its own instance sat inside that one.
- `ovai start` typed in a session's shell no longer hands that session on. The server, and every
  seat it starts, drop what Claude Code put on the session: its id, pid, entry point, effort,
  messaging socket and token, and the shell's PWD and OLDPWD. The server also drops the seat's
  name and secret. The machine's sign-in, CLAUDE_CODE_OAUTH_TOKEN, stays under `inherit` as before.
- When a usage window that reached a stage resets, the Leader gets a `quota-reset` event with the
  window, and the model when it is one model's own; a stopped Leader is started by it — after a
  warning too, since from there hires are refused and the Leader stops whoever can wait — to bring
  back the Workers that stopped on the window. A park forgets the resets to come, and a server
  restart before the reset loses them.
- `hire` with a model on a desk a Worker had now runs it on that model and keeps it for the desk
  from then on; without a model, the desk's own stands as before.
- Every row a panel shows from the Server starts with a capital letter — `Waited 40 seconds for
  permission: …`, `Limit exhausted (5-hour window) …`, `Stopped; nothing waiting`, `No turn to
  stop`. Where the log repeats a row, as it does for `No turn to stop`, it says the row's words.
- A turn that held several frames and ended without an answer — the session gone, the run failed,
  the turn stopped — is one row on the seat's panel, not one for each frame.
- No day pill stands right before a row that says a session ended or started: that row names the
  day itself.
- The question card reads as a form: a rule between questions, the options in a column, Other as
  the last option with a line of its own to type in, and Send and Cancel.
- `permission` settles a rule that names one file, `Edit(/knowledge/common.md)` or
  `Read(/notes/plan.md)`. A card never offers one as its Always.
- The Leader keeps a Worker's checkpoint to itself: it tells the User nothing about it, only the
  Worker's report when that matters to them.
- A Leader's turn with nothing in it for the User ends without a word: no "nothing to report", no
  filler. Only what the User needs lands on the panel.
- The Leader gives the whole open list each time it says where things stand or asks what to take
  next, never a list written earlier, and keeps inline code for a name, a path or a short command:
  quoted or proposed text goes in a blockquote, longer code in a fenced block. A Worker is told
  that `/tmp` is no place for its files either: it is outside the instance, so every use stops on
  a card for the User.
- The quota line in the Leader's head is current without a page open: the usage windows are read
  every 5 minutes while any session runs, and at a turn's end and a page load when the last read
  is a minute old. Its tooltip says when each window resets, each at its own time: `5h resets
  today at 12:12, 7d on Monday at 13:41, 7d fable tomorrow at 23:11`. Fable's own weekly window,
  which only this read carries, now reaches the quota gate with no page open too; before, a fable
  Worker could not be held at that window while nobody was looking.
- Text the page and the terminal show spells its units out where there is room: `Waited 233
  seconds for permission: …`, `delivered 13:42 ✓ — 12 seconds after`, `The hire tool took 12.3
  seconds`, `Limit exhausted (7-day fable window) …`, and `ovai stop`'s `Stopped (sessions gone
  after 1.4 seconds).` Where room is tight they stay short: the quota line and the context size in
  a panel's head.
- A line carries a reference only when the User pins one by clicking a timestamp. A row arriving
  while the User types no longer puts a reference to an earlier row in front of the line.
- A click on a timestamp puts `(ref/15:08:11/123)` into the box where the cursor is: the row's time
  to the millisecond. The line is kept and shown exactly as typed, and on the panel every reference
  that names an earlier row there is a link that brings the row into view. The session gets the
  line as typed and, inside the same `<user>`, the whole row each reference names, as `<ref
  to="15:08:11/123" from="Anna" at="2026-09-25T15:08:11.123">…</ref>`, `from` the name of whoever
  wrote it — the seat, the User, or `Server`. A line typed on a Worker's panel reaches the Leader
  with the same `<ref>`s, resolved on the Worker's panel. A reference is read from the text alone,
  so one typed by hand works the same, and one that names nothing stays text.
- A third switch on the Leader's head, after the two notification switches, hides the messages
  between the Leader and the Workers, and one Worker's to another, from the Leader's panel; what
  the User typed to a Worker stays. Shown by default, kept in the browser as `openovai-comms`. A
  hidden row reached from a click — its Sent or Received line on a Worker's panel, a reference —
  is shown opened, and hides again when it is folded.
- A code block wider than the panel shows a thin horizontal scrollbar in the theme's colours, the
  only scrollbar on the page, and only while the code overflows. Its copy button stays in the
  block's top-right corner however far the code is scrolled, and shows while the block is hovered.
- A click on a reference, or on a Sent or Received line, stays on the row it brings into view: a
  panel that was following its newest row lets go, as it does for a wheel turned up, and follows
  again once it is scrolled back to the newest.

**A Worker's session is closed for it, and never in the middle of a step.** When a Worker has to
end — idle at 55 minutes, its usage window spent, the room parking — the server tells it one thing,
`closing`, with why. The Worker writes its desk, and the session ends when that turn is over:

- The close is read at the start of a turn of its own. It never goes into a turn already under way,
  and a line you type while it waits goes in with it, behind it.
- The session ends when the turn that wrote the desk is over, not at the desk write, so whatever the
  Worker does after its desk in that turn is done before it goes. A later message does not take a
  close back; a word to an idle Worker still does, since that is what it was waiting for.
- A close that waits too long for its desk ends with the desk as it was last written. The deadline
  counts from the turn that read the close, and never ends a turn that is running. Idle and a spent
  window give the desk 5 minutes; a park keeps its own deadline.
- A close whose turn is refused by the service ends at once, since no turn is left to write a desk
  in.

**A Worker the service refuses no longer sits there looking well.** A turn can come back from the
service refused: a model this Claude Code does not have, a sign-in missing, the service down.
Every time that happens, the service's own words go in the log as a `died` row. From there:

- If it is the Worker's very first turn, the Worker has never worked and cannot. It is ended at
  once, and the Leader is told why in the service's own words, through the `stopped` event with
  why="first-turn-failed".
- If the Worker has worked before, it keeps running, since the failure may pass. The Leader is told
  once, through the new `died` event, and is not told again until the Worker has answered a turn.
- A refused turn does not count as activity. A Worker whose every turn is refused still reaches the
  idle ending instead of sitting until somebody notices.

**No card for a backtick in an otherwise allowed command.** A grep whose double-quoted pattern held a
backtick or `$(` stopped on a card even with grep allowed, because Claude Code reads the span as a
program hidden in the line.

- When every side of such a line is allowed, the hook now refuses it instead, with a reason the
  session reads: put the pattern in a file for `grep -f`, or the steps in a script on its desk.
- The session spells the command again and you are not asked.
- A card for a line that holds a backtick or `$(` no longer offers an Always rule drawn from
  inside that span, such as `Bash(Use the:*)`.
- A line with a side the rules do not allow is refused toward a script (below).

**No card for a compound line; the session is told to write a script.** A subagent a session starts
with the Agent tool is given none of the instance's rules, so it ran pipes and `&&` chains, and each
one stopped on a card for you. The hook runs for a subagent's commands too.

- A line that is more than one plain command, such as a pipe, a chain, a loop, `$(` or a
  here-document, with a side no rule allows, is now refused with a reason. The reason says to
  create the script with the Write tool, in temp/ or on the desk, and to run only `bash <file>`.
- The session, or the subagent, writes the script and runs it, and you are not asked.
- One plain command no rule allows still asks, so a new program is still yours to answer.
- A line with a side the rules refuse (`git push`, `sudo`, `ssh`), or one the hook cannot read,
  still asks, and is never sent toward a script.
- A variable set in front of a command, as in `PATH=/tmp/x:$PATH git status` or
  `LD_PRELOAD=/tmp/x.so ls`, changes what runs, so a rule for the command no longer lets it
  through. Such a line asks, and so does a variable set on its own.

**A subagent is handed `customization/common.md`.** What you set for every session here used to
reach the seats only. A subagent a seat started knew none of it unless the seat copied it into
the prompt.

- A new hook, `lib/hooks/subagent.mjs`, runs when a subagent starts. It hands the subagent
  `customization/common.md` in the same frame a seat reads it in, word for word.
- It hands over `common.md` only. A subagent is neither the Leader nor a Worker, so the role files
  stay with the seats.
- With no `common.md`, the subagent is handed nothing.
- An update wires the hook into settings that lack it, beside the compound hook, and adds no rule.

## 0.18.0

**A seat waits for you while you type to it.** When something arrives for a seat — a Worker's
message, a server event — while you are typing in that seat's box, the seat does not start on it
straight away: it waits until you send your line or stop typing, so what you were about to say goes
in with it instead of landing behind a turn spent on something else.

What is held, and what is not:

- Only a turn made of Worker messages and server events, and only before it begins. A turn already
  under way runs on: the server cannot pause a session between its own tool calls.
- Your own line is never held. Pressing Enter takes whatever is waiting in with it, as one turn,
  in the order it all arrived.
- Only the seat whose box you are typing in. Every other seat carries on as before.
- A keystroke counts, text sitting in the box does not: a box you walked away from with words
  still in it holds nothing once the quiet has run out.

Two settings, under `typing` in `openovai.json`, both in seconds:

```json
"typing": { "quiet": 10, "cap": 30 }
```

- `quiet` (10) — how long after your last keystroke you still count as typing. The page tells the
  server about a keystroke at most once every two seconds, so the quiet is counted from the last
  keystroke the server heard, which can be up to two seconds before your real last one. A `quiet`
  under two seconds therefore holds only in patches.
- `cap` (30) — the longest a waiting turn is held, counted from when it started waiting (the
  moment it would otherwise have begun), however long you keep typing. Once it goes in and its turn
  ends, the next thing that arrives while you are still typing can be held again, for a fresh cap.
- `0` in either one turns the hold off. A value that is not a number, or is below 0, is taken as the
  default.
- The server reads `openovai.json` when it starts: a change takes effect at `ovai restart`.

A timeline with the defaults, on the Leader's panel:

1. **Typing, a message arrives, Enter.** You start typing at 14:00:00. At 14:00:04 a Worker's
   message arrives and the Leader, idle, does not start on it. At 14:00:09 you press Enter: your
   line and the message go in together as one turn, the message first because it arrived first.
2. **Typing stops without sending.** You type from 14:00:00 to 14:00:03 and stop, the words left in
   the box. At 14:00:04 a Worker's message arrives and is held. Ten seconds after the last
   keystroke the server heard, at about 14:00:13, it goes in on its own.
3. **Typing past the cap.** You type without a pause from 14:00:00. At 14:00:04 a Worker's message
   arrives and is held. At 14:00:34 the cap is reached and it goes in while you are still typing.
   When you send your line it reaches that turn the way any line of yours does: at the turn's next
   tool call, or after the turn if none is left.

What `runtime.log` shows, one row when a hold starts and the usual `wrote` row when it ends, with
how long it held and what ended it — `user` (your line), `quiet` or `cap`:

```
held <seat> - typing, 1 waiting
wrote <seat> - queue x2 (#41..#42: message, user), 0 waiting, after typing held 5.0s (user)
```

**A panel with no rows shows nothing.** It stays empty until the seat's first row arrives.

**A Worker writes anything longer than one command as a script on its desk.** A pipe, a chain or
a loop becomes a one-time script on the Worker's own desk, run by its interpreter, so the card you
are asked on shows one short line and the script stays there to read.

**A card offers no Always for a one-off command, and a wait row is one line.** A command longer
than 80 characters, or one holding a pipe, a chain, a redirect, a `$` or a newline, is answered
Allow or Deny: nobody keeps its whole text as a rule. The panel row saying how long a card waited
shows its first line; double-click it for the whole call.

**Your words reach the turn under way.** A line you type while a seat is working does not wait for
the turn to end: while one of the turn's calls is out, it goes into that turn and the session reads
it at its next step. With no call out it waits for the next call, or for the turn's end. The label
under a waiting line reads `queued — <name> reads it at its next step`. Worker messages and server
events still wait for the turn to end.

**A turn the session begins itself is a busy turn.** A line that reaches a session after the last
call of its turn gets a turn Claude Code begins on its own. The seat reads busy through it, and
what arrives meanwhile waits behind it. `runtime.log` names it `self-started`.

**A line you type while rows arrive says which row it answers.** The box remembers the last row
shown when you start typing into it empty. If a row arrives before you send, your line goes with a
reference to the row you were reading, spelled like a clicked stamp. A line that waited 5 seconds
or more before the session had it says so: `delivered 19:22:36 ✓ — 40 s after`.

**Every panel says when a session started and when it ended.** One row marks each start and each
end with the moment, in the machine's time zone: `2026.09.23 Wednesday 16:03:40`. Of two such rows
less than a minute apart, the page draws only the first.

**A session's question is answered on its card.** When a session calls AskUserQuestion, its card
shows each question with its options and a line for your own words, and Answer sends them back to
the session. An answer that leaves a question out is refused, and a question has no Always. A new
instance's allow list holds `AskUserQuestion`, so no permission card stands before the question.
An instance made before this version is told the rule by `ovai update`, as `allow AskUserQuestion`
among the rules its settings lack, and nothing is added for it: add it to the instance's
`.claude/settings.json` with an editor, then `ovai restart`.

**A message nobody read comes back.** A message queued for a session that ends before it reads it
goes back to its sender: a row on the sender's panel, and `<server-event type="undelivered"
to="…">` with the words as they were sent. A Leader that is not running is started by it. A line
of yours that was never read shows as not delivered on the panel you typed it on. A server event
for the Leader that asks nothing, queued while the Leader was ending, goes once more to the Leader
that comes next — never while the server stops or the room parks.

**Secrets are masked everywhere they are shown.** A secret's shape is hidden in every panel row,
in `conversation.json` and on the page alike, in `runtime.log`, and in the permission rules
admin mode reports. A permission card still shows the call exactly as the session made it: what
you approve is what runs.

**The Leader learns what admin mode changed.** When the `ovai claude` door closes, the
`admin-closed` event names what moved, by name and never by value: marketplaces, plugins and
whether each is on, skills, MCP servers by scope, claude.ai connectors, permission rules and other
settings keys. A running server tells the Leader within seconds. The first time on an instance,
the door also says that Claude Code runs its own first-launch setup, and that if it asks for an
account, you pick the one the instance is already signed in to.

**A seat runs without the claude.ai account's connectors.** MCP servers added to the claude.ai
account the instance signs in with do not reach the seats. A seat keeps the instance's own server
and whatever admin mode added. `ovai claude` is your own session and keeps them.

**A note keeps its own files in `knowledge/files/`.** A template or an image a note needs goes
there, cited by its path from `knowledge/`. `index` and `validate` do not look inside it; any
other directory under `knowledge/` is reported.

**A brief's tool budget is a checkpoint.** The Leader sets `checkpoint` on its message to a
Worker, a number of tool calls, and the server counts the Worker's own calls. When they reach it,
the Worker is told to report and carry on (`<server-event type="checkpoint">`), and the Leader is
told at the same moment. A checkpoint fires once; a new one replaces the one pending. The first
sentence of a brief reads "Report after N tool calls", with N sized for the round.

**The margin `ovai stop` allows is a setting.** `park.margin` in `openovai.json`, in seconds (15),
is how long past the park's timeout `ovai stop` waits for the sessions to finish.

**Stopping the server waits for the Leader too.** A server stop parks the room with the Leader in
it, and waits for the Leader to call `stop_session` just as it waits for the Workers, on the same
deadline; whoever has not stopped by then is ended with its desk as it is.

**A Worker ends its turn with no text once its report is sent.** Its panel shows the message
going out, and the Leader's panel shows it arriving.

**`write_desk` names each fault.** A status asked for at 80 characters is refused only above 100,
and a title asked for at 120 only above 150. A refusal names what is wrong: empty, a newline, a `|`
in the status, or how long the line was against the length asked for.

## 0.17.0

**A door to Claude Code's own commands: `ovai claude`.** There is no screen here for connectors,
plugins or marketplaces, and there will not be one. Instead the instance opens a real Claude Code
session on itself, at your terminal, with its configuration around it — so `/mcp`, `/plugin` and
whatever Claude Code gains next work here the day they ship, and write this instance's account
rather than your own. That session is not a seat: no desk, no name in the room, no way to speak to
anybody here, and every question it has it asks you, where you are sitting. It is told what it can
reach, who reads each of those things, and what changes if it writes to one. Quit it when you are
done. A seat reads its configuration when it starts, so nothing you changed is live for the people
working here until `ovai restart` — which interrupts whatever they are mid-way through, and is
yours to ask for rather than something the door does on its own.

**A session is told how much room is left, not that it is over.** There was one size — 160,000
tokens — and a session that passed it was told once, in words that read as an order to stop there
and then, though nothing here ever stopped it. There are three sizes now, under `context` in the
instance's configuration: `warning` (200,000), `step` (20,000) and `error` (300,000). The event
arrives when the conversation as sent passes the warning size, and again at every step above it —
220,000, 240,000, and on — carrying the size reached and all three sizes, so a session can see what
it is counting toward. Below the error size it says to carry on and plan its own restart; from the
error size it says to wrap up and restart as soon as it can, and the stepping goes on above that,
with the instruction changed and nothing else. Nothing is enforced at any size: when a session
restarts stays the session's own decision. The event is `context` with `stage="warning"` or
`stage="error"`, in place of `context-full`, and `context.ceiling` is gone — an instance that set
it sets the three sizes instead. The warning asks nothing of the session, and an event that asks
nothing no longer cancels an ending the server is already waiting on: a seat told at 55 minutes to
write its desk and stop is still ended at 60, whatever else the server tells it in between.

**What a session starts ends with the session.** Every session runs with the seat it is in its
environment, and so does everything it starts — a browser it drove, a server it left serving a
preview, a shell parked on something. When the session's process is gone, whatever it started and
did not end is ended with it, and the log says which seat left what. A Worker's own instructions
say the same in a sentence: a long run is a call you wait on, not a process left behind.

**The log says what became of the sessions, not only what they did.** `runtime.log` had a seat's
stop and never its start. It now says when a Worker was hired — what it runs on, and whether the
desk was new or one it had — and when a desk was filed away, with the model that round ran on and
where the desk went. A restart says how full the session that restarted was, in tokens, so "it
filled up" is a number that can be checked rather than a story. And every time the account's usage
crosses a threshold, the log says which window, the percentage it stood at, when it resets, and the
model when the window is one model's own — until now that was told to the sessions and to nobody
else. A day can be read back from the file.

**A stop no longer waits on what is not a session.** `ovai stop` waits for the sessions and
nothing else, and `ovai update` refuses only for a session — a process that is running the code an
update replaces. Anything else a seat left running is named by the seat that left it, with what it
is and one line that ends all of them, and the update goes on.

**What you add to a persona is three files, and a session can see where each line came from.**
`customization/` takes a third file beside `leader.md` and `worker.md`: `common.md`, what every
session here is given. Each one that is there arrives after the instructions in a frame naming the
file it came from — `<customization source="customization/common.md">` — with the content between
the tags exactly as you left it: nothing trimmed, nothing re-wrapped, and a file that is there and
empty is an empty frame rather than no frame at all. A file that is not there is no frame and no
error, so an instance with none of them reads exactly as it did. The common file comes first and
the role's own under it. A Leader is given the Worker's file as well as its own, marked
`for="worker"`, so that it knows what every Worker already holds and briefs the task rather than
the method; a Worker is never given the Leader's. Both templates now say what a frame is, what
shape a line has — numbered, one thing per line, a mark such as `(User, 2026-09-22)` on the ones
you set — and the one test for where a line belongs: a line that can be obeyed or broken is
customization, a line that is true or false is not. A change to any of these files reaches
sessions started after it and no others. And a fresh instance is born asking about that change:
`Edit(/customization/**)` goes in the settings' `ask` list, so a session that would rewrite one of
these files stops for your press — every seat, the Leader with the rest, since one settings file
serves them all. An instance made before this version is told the rule it has not got, the way it
is told about any other, and nothing is added to its settings for it.

**What the workspace knows is a directory you can read.** `knowledge/` sits at the root of a fresh
instance, empty, and fills with Markdown notes — one topic per file, facts only, written and edited
by every session with the ordinary file tools. A note opens with four fields and nothing else: a
`summary` line, at least three `tags`, the `sources` it came from, and the date it was `updated`.
There is no id, no status and no expiry, because a wrong note is edited and a dead one deleted.
Two tools read it, and neither keeps anything of its own — both are built from the files every time
they are called, so a note changed a moment ago is the note the next call sees. `index()` gives the
header: how many notes there are, when the directory last changed, every tag with its count, and
any file it could not read. `index(tags)` lists the notes carrying a tag, the ones carrying more of
what was asked first; it matches on tags and never on filenames or summaries, so a search means
what somebody decided when they wrote the note, and words are what grep is for. `validate` checks
the whole directory against those rules and answers with one line per problem, each saying the rule
it breaks, so a session can fix what it wrote without going to find the contract. Every seat may
write here — `Edit(/knowledge/**)` is in the settings a fresh instance is born with, and an
instance made before this version is told the rule the way it is told about any other. One note is
the framework's business: `knowledge/common.md` is handed to every session at its start, after your
customization files, in a frame naming it — `<knowledge source="knowledge/common.md">`. It is an
ordinary note otherwise, and it is the Leader's to gather: the team, the business, the lingo, where
things are, and which notes a newcomer reads first. Because it is handed to every session, the
settings a fresh instance is born with ask before it changes: `Edit(/knowledge/common.md)` is in
the `ask` list beside the customization rule, so a session that would rewrite that one file stops
for your press while the rest of `knowledge/` stays open to write. An instance made before this
version is told the rule the way it is told about any other. No file, no frame, no error — a
workspace that has learnt nothing yet reads exactly as it did.

**The store is gone, and what it held is `knowledge/` and your own instructions.** `recall` and
`remember` are no longer served, `store/` is no longer made, and no session is given a numbered set
of hard rules at the end of its instructions. What the workspace knows is the directory above, read
and written with the file tools every session already has; what the team is held to is
`customization/`, in your words, where you can read it. Nothing on disk is touched: an instance
that has a `store/` keeps it, every file in it, and the toolkit simply stops looking — delete it
yourself once you are satisfied, or leave it where it is. Two things follow that are worth knowing
before you take this version. A desk header no longer carries the rule set its session was started
under; a desk that has one is read and rewritten without it, and not a line of the body moves. And
a session already running can no longer be handed a change to its standing instructions — the
hard-rules update was the one frame that did that. A change to `customization/` or to
`knowledge/common.md` reaches the sessions started after it and no others, so when something has to
reach a session that is running, tell it in words, or stop the seat and hire it again.

**A session that restarts picks its own work back up.** A session is moved by a frame and by
nothing else, and a restart was the one start with nobody to write one: a hired Worker turns
because the Leader speaks to it, the Leader turns because something was addressed to it, and a
successor had neither — so it sat on its desk, its work written down in front of it, until
somebody happened to say something to it. The server now writes that first turn itself.
`<server-event type="restarted">` is the successor's first frame, behind whatever was waiting for
the seat and in the same turn as it: you are the session after a restart, your desk is the whole
of what the one before you left, go on from what it says to do next and never redo what it says
is done. Nothing is announced, nothing is asked of anybody, and a successor with nothing left in
flight says nothing at all. Both roles restart this way. Nothing the predecessor left is lost,
reordered or rewritten: what was queued for the seat still goes in first, in the order it
arrived. And a Worker about to restart no longer sends its Leader a line to say so: that message
cost the Leader a turn at full context and bought nothing, now that the successor picks the work
up by itself and the restart is in the log with the context it carried. A fact about a seat
belongs in the log; a message is for something somebody has to act on. What a session says on
its own panel before it goes — "back in a moment" — stays: that is for the person watching the
window.

**The Leader is told that admin mode ran.** `ovai claude` opens a Claude Code session on this
instance's own configuration, and it used to close with nobody the wiser. It now leaves a record at
the instance root, beside `runtime.json`: when the session ended, and which of the four
configuration files it watches changed — the account's settings and the account's own record of
servers, the permission rules every seat in this instance obeys, and the project's MCP file — by
name, and nothing of what is in them. At its next start the server hands that to the Leader as
`<server-event type="admin-closed">` and removes the record; a Worker is never told, and nothing is
asked of anybody. The telling is the server's and never the admin session's, which has no connector
and is not given one. Not a route on the running server, because a route fails exactly when nothing
is running, which is when admin work is likeliest — and the wait costs nothing, since a seat reads
its configuration when it starts: what was changed reaches the seats at the same start that carries
the notice.

**A newer Claude Code.** This version pins Claude Code 2.1.280, where the last pinned 2.1.278; the
node it brings is the one it brought before. An instance takes the new one the way it takes any
other change to the toolkit — `ovai update`, and the sessions started after it run on it.

## 0.16.0

The toolkit brings its own Node.js and Claude Code, one `openovai` command installs an instance from
any release and asks for what it was not told, `permission` settles every rule Claude Code reads, a
desk is edited in place, and a turn is one queue in arrival order. The page keeps its cards, its
tool line, its columns and its scroll where they belong.

**Nothing of the machine's own is needed but a shell.** Each release pins the exact Node.js and
Claude Code it runs on, in lib/RUNTIME, and fetches them itself: the node archive from nodejs.org,
verified against the checksums published beside it, and Claude Code installed with that node's own
npm, both under `~/.local/share/openovai` (`$XDG_DATA_HOME/openovai` when set), shared by every
instance of the user's, about half a gigabyte, once. Nothing is taken from the PATH, nothing needs
sudo, and no instance runs on a node or a claude the machine happens to have. Claude Code's own
background updater is off for every session: a newer Claude Code reaches an instance with the next
release, not on its own. `ovai` and the installer are POSIX sh and need sh, curl or wget, tar,
sha256sum and uname, on Linux x86_64 or arm64. An update fetches the new release's runtimes after
the swap, so the first start after it waits for nothing; a fetch that fails leaves the release in
place and says what fetches it again. `ovai configuration` has a `runtime` row: the pinned versions
and the data directory. When the chat cannot start a Leader, the refusal says what is missing,
where it was looked for and the two commands that fetch it.

**One `openovai` command, once per user.** `curl -fsSL …/main/openovai | sh` installs the command
under `~/.local/share/openovai` and links it at `~/.local/bin/openovai`, printing the line to add to
the shell profile when that directory is not on the PATH and never editing one. Run, it says which
release it resolved — the newest on GitHub, or the one named as `openovai 0.16.0` — downloads that
release once, and hands over to that release's own installer with every other option unchanged.
With nothing said and a terminal to ask on, it asks the one question that is its own: the newest,
or a version already fetched.

**The installer asks for what it was not told.** On a terminal, each option the command line left
off — where the instance lives, who it works for, the Leader's name, the models, the port, how it
signs in — is asked for, one line each, Enter taking the default where there is one; an option
typed on the command line is never asked again, and an instance installed over is asked nothing it
already knows. Off a terminal nothing is asked, and what is missing is refused as before.

**`permission` settles every rule Claude Code reads.** The Leader's `permission` tool accepts every
rule shape Claude Code itself reads from a settings file, and refuses the shapes Claude Code skips:
an exact Bash command or a `Bash(word:*)` prefix; `Edit` and `Read` on a `/dir/**` under the
instance root, and Read on an absolute path outside it as `//abs/**`; `WebFetch` bare or
`domain:host`; `WebSearch`; an MCP server, one of its tools, or a prefix of them; `Agent(Name)` and
any bare tool name. The card carries the rule Claude Code suggests for the call — for a Bash call
the exact command, for a fetch the domain — so the Leader settles a rule with what is already on
the card.

**A desk is edited in place.** `desks/<Name>/STATE.md` is a file like any other: its body is edited
with the file tools, line by line, and the server owns the header line alone. `write_desk` takes
the title and the status, rewrites that line and leaves everything below it as it stands. The gate
at the end of a session is unchanged: `restart_session` and `stop_session` refuse until
`write_desk` was called since the event that asked. A fresh instance is no longer born with a rule
denying Edit on the desks; an instance updated from an earlier version still has that rule, and
the update lists it — withdraw it by hand, the update removes nothing.

**A turn is one queue, in arrival order.** Everything a seat is handed for one turn is one
`<queue>` element: the frames as they arrived, each with the time it arrived, the envelope there
also for one item. The User's line no longer goes ahead of what arrived before it. The persona says
it in one sentence, with the example.

**A card stays up while another is pressed.** A press on a rule card starts a turn of the Leader's,
and every rule card used to hide while a turn ran: pressing one with others standing took them all
down until that turn ended, then drew the rest again. A rule card now knows the turn that raised
it, and the panel keeps every card raised earlier while a later turn runs.

**The Leader's tool line can be read.** Every word on the line above the Leader's pill —
"Thinking…", the call it has out — stays up half a second before the next replaces it; a word that
repeats the one showing is not queued, and the line trails the seat by at most a second and a half.
And a Leader call that stopped on a card no longer leaves a row on the panel: the tool line says it
while the card stands, and the wait row names it once answered.

**A Worker back after a while goes to its own column.** A Worker whose panel had gone — its process
stopped for thirty seconds, or its seat gone from the room — and came back was placed on both sides
at once and drawn on the right; three such Workers all went right and the left column stood empty.
A panel that goes takes its place in the order with it, and the sides alternate over the panels
that are there.

**A panel follows its newest row until a hand moves it away.** A panel that followed its rows used
to stop following when a tall row landed. Now only a hand — a wheel up, an up key, a finger moving
down the screen, the bar dragged up — lets a panel go, and at the newest row again, however it got
there, a panel follows. And one long unbreakable token — a URL, a path — no longer scrolls the
whole page sideways: a plain row's body wraps anywhere, as the markdown body did already.

**The README is what is read before cloning.** The documentation is at openov.ai; the README keeps
the first paragraph, the status, the quick start through `openovai`, the idea, the requirements and
the instance root. This file says what each release changed.

## 0.15.0

The browser tells you when a page you are not looking at needs you, the desktop pop is gone, the
log is one writer in fixed columns, the Leader files a stopped Worker's desk away, and an update
no longer pulls bin/ out from under the shell that ran it.

**The browser notifies you while the page is not visible.** A card appearing on any panel and the
Leader's reply arriving each reach you through the browser's own notifications — never while the
page is visible, never without the browser's permission. Two icon buttons on the Leader's head
beside the theme toggle switch them: an exclamation mark in a circle for `<name> requires your
action`, a bell for `<name> finished their turn`, lit while on and slashed while off, each with a
tooltip saying which way it is and what a click does. Both start off; a click that turns one on
asks the browser from the click and lights the switch only once the browser granted — refused or
dismissed leaves it off, so a switch never claims what the browser will not do. The notification's
tag is the seat, so a burst on one panel replaces its own rather than stacking; a click brings the
page to the front and the panel into view. No sound of the page's own.

**The desktop pop is gone.** The server no longer pops a notification of its own on the machine,
and the `quietHours` setting in openovai.json goes with it. The browser notification above is
what reaches you away from the page.

**The tab says what is asking with its icon, not its title.** The tab title is the product and the
instance, whatever is asking; the mark in front of it is gone. While any panel asks, the tab's
icon is the same mark with a ring in the page's warn colour, and the plain one otherwise. The
icons' ground is brighter, and an installed app's icon does not blink: the manifest lists the
plain icons alone.

**The Leader's panel says what it is at.** While the Leader's turn runs, one line above the pill
reads "Thinking…", then the call it has out, worded as a Worker's line would be, then "Thinking…"
again once the result is back; it is gone when the turn ends. One element changed in place, held
to one line, so the rows never jump for it. A page opened mid-turn draws it too.

**The Leader files a stopped Worker's desk away.** A `retire` tool beside `hire`, the Leader's
alone: desks/<Name>/ goes whole under archive/<day>-<Name>-<slug of the final title>/, the rules
that made the directory the Worker's are withdrawn, and the name is free to hire again. Refused: a
name that is not one, the Leader's own, a name with no desk, a Worker still running (stop it
first), the server stopping. The seat leaves the room and the page by itself, no reload.

**runtime.log has fixed columns and one writer.** Every row is the local time with milliseconds
and offset, the event, the seat or `-`, the tool call id or `-`, and the text; a text of several
lines is that many rows with the same columns. The pid, host, user and version are on the started
row, once; no row carries a level. The called, tool and failed rows of one call share its full
tool name and id, and a failure is on the log before the call is closed. A seat's process closing
is one row, `stopped <seat> - <why>` — stop, restart, idle, park, idle-forced, park-deadline, or
the exit it ended on (`exit 1`, `SIGKILL`) — and the last row of a run parked by signal is
`stopped - - SIGTERM`. Nothing is written through the console any more.

**A message that opens with a block folds.** A message between sessions whose markdown opens with
a table, a list, a code block, a heading, a quote or a rule used to draw whole and would not fold;
it now folds behind `(double-click to see the whole message)`, and a double click opens the whole
rendered markdown and folds it back. A folded message carries the pointer and answers a double
click only where there is more than its one line. What one Worker says to another is drawn and
folded like any message to or from a session.

**A following panel stays pinned on a tool line.** A panel that follows its newest row is pinned on
any row that lands — a bubble, a pill, a tool line, a counter that grew. A draw that brought tool
lines alone used to leave a following panel short of its end and drop the head's mark.

**An update copies bin/ in place.** An update used to remove bin/ and put a new one in its place,
which left a shell standing inside it in a directory that no longer existed, and `./ovai start`
failing with the file right there. The files of bin/ are now copied over the old ones; the
directory itself is never touched.

**A refusal over a running session says what the session is.** Each `kill <pid>` line of an
update or stop that refuses carries the command line of the process as a comment after it, so a
session of yours can be told from a process that merely carried the instance's home; the line
still pastes. And a server started from inside a session of another instance is a session of its
own instance now: `ovai start` sets the instance's home on the server it spawns, so the other
instance's update and stop no longer refuse over it, and a stop lists the server once.

## 0.14.0

The store replaces nothing on its own judgement, a write says when it is new, and a record replaced
by mistake comes back. Nothing is configured.

**Nothing silent: a resemblance refuses, it does not replace.** A `remember` that named no
`replaces` used to be matched by a model against the records of its kind, and the one the model
judged restated, widened, narrowed or reversed was replaced there and then — the writer learned
of it from the answer, or not at all, and a whole backlog record went that way once. The match
still happens; what changed is what follows it. A text that reads as a record already held is
refused, nothing written, and the refusal names the record — its id, its text, the model's reason
— so the writer answers: `replaces: <that id>` if it agrees, `replaces: none` if the record is
new. `none` is the word for "I have read the store and this replaces nothing": the model is not
asked, and nothing is refused on a resemblance. A `reason` goes with `replaces` naming a record and
is refused without one. What a recall shows is the same as before, minus one thing: no line says
the store chose, because it never does.

**A replaced record comes back.** `remember` with `restore: <id>`, alone with the store, brings a
replaced record back live under its own id, as it was — the text, the source, the `until`, the
provenance. The record that replaced it stands: a restore is not a swap, and a text somebody wrote
over the lost one is theirs to replace or leave. The restored record's line says who restored it,
when, and what had replaced it. On disk the restore is one more file, a marker naming the record,
so the history stays what it was: nothing edited in place, nothing deleted. A hard rule is not
restored this way — two live rules with one number would be a broken set — it is written again
over the rule that holds its number; and the User's record is the Leader's to restore.

**One write at a time.** Writes to one store run in the order they arrive, each one reading the
files after the one before it has written — as they have since the store was made; said here
because the two changes above lean on it. Nothing is merged and no two writers' records are
reconciled: the second of two writes that both replace a record is refused, and its writer reads
what stands and writes again.

**The Worker panels keep their width.** A narrower window — DevTools docked at the side is enough
— takes from the Leader's panel now; the columns either side never go under 406px.

**The server signs as `Server`.** The rows the server itself writes on a panel — a wait for
permission, a stopped turn, a process gone — and the refusal a session gets from a card with no
reason on it used to be signed "the chat"; they read `Server` now.

**No tooltip on a panel.** The desk title no longer pops up over a panel under the pointer; the
desk file still has it.

**Copy a code block.** Every fenced code block on a panel has a copy button in its corner, shown
when the pointer is over the block; a click puts the block's text on the clipboard and the button
says so for a moment.

**The Leader hears what one Worker says to another.** A message from one Worker to another used to
reach the two of them and nobody else — the Leader's panel showed nothing, and the User could not
see what was said. It now lands on the Leader's panel as `<sender> → <addressee>` with the words, on
the ground a line typed on a Worker's panel has, and the Leader's next turn carries it as
`<server-event type="overheard" from="…" to="…">` — heard, not asked; nothing waits on the Leader,
and the addressee gets the message as before.

**Every panel follows its newest row, or not, on its own.** A panel scrolled to its end follows
what lands there — rows, tool lines, cards; scrolling away from the end, by wheel, bar or key,
stops that panel and no other, and it stays exactly where it was put; scrolling back to the end
makes it follow again, with nothing pressed. Typing in a panel's box, or sending, moves nothing on
a panel that is not following, and makes no panel follow: only being at the end does. The page
opens with every panel at its end. A panel used to measure itself at every draw, and a box that
had grown by a line hid the end and made it stop following. **The head shows when a panel
follows:** while a panel follows its newest row its head carries, at its left edge, the border a
clickable tool line carries, and is plain again the moment it does not.

**The bottom of a panel is one area: the cards, then the box.** A permission card used to be a row
among the rows — it scrolled with them, and one that landed while the reader was at the end
scrolled the panel to it. It now sits right above the box, on the Leader's panel and a Worker's
alike, always in sight, and its coming scrolls nothing: a panel that follows its newest row keeps
that row in view above the card, one that does not stays exactly where it was. A stack of cards
scrolls inside that area and never pushes the box out of the panel. The same holds for a box that
grows as a long line is typed: the rows give it its room, and a following panel keeps its newest
row above the box whatever the box's height. A card still leaves on a press, and the User is still
told on the Leader's panel once a Worker has waited ten minutes on one. The wait itself —
`waited 40 s for permission: …` — is said on every panel, the Leader's included. And the Leader's
panel, which draws none of its own calls as lines, draws the one that stopped on a card — `git
push`, say — where the card came, so the card is never about a call the panel does not show.

**The stop glyph never narrows the box.** The square at the right edge of the box, there while a
turn can be stopped, used to take its room from the text: a long line wrapped differently the
moment a turn began, and the empty box's sentence could switch to its short form. The glyph now
lies over the box on the box's own ground, with a thin ring of it, so the letters under it stay
readable and nothing in the box moves.

**A message between the Leader and a Worker is one line on the Leader's panel.** A `To <name>`
or `From <name>` row used to show three lines of itself, faded at the edge, with `show all` under
it, and a short one stood whole. Every one is now one line, cut with an ellipsis; a double click
on the row opens it whole, and the next folds it again — nothing folds by itself, nothing is
remembered, and a page opened again shows every one folded. The click on a Worker's line —
`Sent a message to <leader>`, `Received a message from <leader>` — still finds the row on the
Leader's panel, and now opens it and brings it to the top of the rows, its label first, so a long
message reads from its start. What the User typed, on any panel or to a Worker, and what one
Worker said to another are shown whole, as before.

**A Worker's report is read once.** A Worker that had sent its report to the Leader used to say
nearly the same thing again on its own panel, so the User read it twice. The Worker persona now
says what its panel gets once a report is sent: one line — `Reported to <leader>.` — and never the
report again; what a Worker says on its own panel is for what the User typed there.

## 0.13.0

What the User types goes in ahead of a seat's backlog, a stop says what the seat goes on to, a
wait on a card is written down, a slow call of the instance's own tools is timed and said, a frame
held at the write is said on the panel, a call whose arguments do not fit what the tool declared is
refused before the tool sees it, a turn that fails in its own words lands once, and the log
survives a restart and says what the queue did. Nothing is configured: every one of these is on
from the moment the instance takes this version.

**The User steers, on any panel.** A seat with a backlog — messages from colleagues, events from
the chat — used to work through every one of them before reading a word the User typed after
them; a Leader with several Workers reporting in could be minutes behind the panel, and a stop
only made it pick up the next old frame. A line the User types now goes ahead of everything
waiting on that seat, behind the turn under way, on whichever panel they type on — the Leader's
or a Worker's, one mechanism for both — and two lines typed keep their order. The trade-off is
plain: a message a seat was sent earlier is answered after a line the User typed later, so a
Worker's report can wait behind the User's word. The alternative, a stop that leaves the queue
untouched until the User presses again, would keep that order at the price of making the User
drive every frame; the seat's own order stays first-come for everything the User did not type.

**A stop says what happens next.** Stopping a seat with a queue makes it busy again at once — with
the next frame, which may be older than the press. The panel now says so under the stop: how many
wait and which goes in next, with when it was told (`stopped; 2 waiting, next: line from the User
(14:02)`). A stop on a seat with no turn under way says `no turn to stop` instead of pretending.

**A wait on a card is written down.** A card that was answered leaves no row of its own, so a turn
that stood still on one read, afterwards, as a run that took that long. The log now has both
ends — what was asked, what the answer was and how long it took — and the panel says `waited 40 s
for permission: Bash: git push` once the wait was ten seconds or more; a card answered at once
draws no row, since there is no gap to explain. Every seat's tool calls reach the log the same way,
the Leader's included, with a failed call and its reason.

**A slow call of the instance's own tools is told apart from a stuck seat.** Every call of the
tools the instance serves — `message`, `room`, `hire`, `write_desk`, `recall`, `remember`,
`permission`, `park`, the plugins — is timed where it is dispatched: the log says `tool: <seat>
<name> in N ms` (`failed in N ms: <why>` when it threw), and the panel says `<name> took N ms` once
a call was ten seconds or more, on the same threshold as the wait on a card, and in the
milliseconds the log counts in.
`recall` and `remember` go through a model when a judgement is needed, and that round-trip is what
makes them slow: the log times it (`store: <seat> remember model in N ms`), and says `no model`
for a call that needed none — a recall by id, a remember that named what it replaces.

**A frame held at the write is said, once.** A message or a line the quota gate holds until a
window resets is said on the panel where it was typed or sent, with when the window resets, in one
place whichever door it came through.

**The log survives a restart.** Each run of the server appends under a header naming its process
and when it started, so the run before is still there to read. The queue and the interrupt say what
they did: what was queued and where it went, what was written and how many still wait, why a frame
was not written, and whether a stop was answered and how long that took.

**A call that does not fit what the tool declared is refused before the tool sees it.** Every tool
served — the chat's own and the instance's own alike — declares its arguments, and a call is now
held to that declaration where it arrives: an argument the schema requires and the call left out,
one of another type than declared, one outside the values listed, or one the tool does not take at
all is answered in one line naming it (`write_desk: name is not an argument it takes`, `message:
text is required`, `park: deadline is not a whole number`, `recall: store is not one of memory,
knowledge`) and the tool is never called. One level and no deeper. What an argument means — a name
nobody has, a status too long, a moment that cannot be placed — stays the tool's own refusal,
after the shape. A plugin can drop the checks it wrote for a missing or mistyped argument.

**A turn that fails in its own words lands once.** A run that cannot go on — not logged in, a
window spent — says why as text and then ends in the same words as an error. The panel holds one
row for that: the words, marked failed, in the place they landed; a second row appears only when
the failed words are not the last thing the seat said.

**`remember` says the way back from a wrong replacement.** A write that names nothing it replaces
leaves the choice to the store, and a corrected record written over the one that chose wrong does
not bring the wrongly replaced record back: it stays reachable by its id and by nothing else. The
tool's description says so, beside the sentence that says only the write's answer tells you what
happened, and says the repair — write the lost record again.

Every line of the notes, the README, the code's comments and the check names says what is there
now, not what a thing had been; no check changes what it checks. And a tool of the instance's own
is checked the whole way round, from its file under `plugins/` to the list a seat sees and the
call it answers, against the real server.

## 0.12.0

A seat's ordinary shell commands are allowed from install, three are refused when spelled plain,
a compound of allowed commands runs without a stop, the store says when it chose a replacement,
and an instance whose trust cannot be recorded does not start. A fresh instance's
`.claude/settings.json` grants `git`, `mkdir`, `cd`, `node`, `bash`, `sh`, `cp`, `mv`, `rm`, `ls`,
`cat`, `tar`, `diff`, `cmp`, `sha256sum`, `grep`, `find`, `sed`, `awk`, `head`, `tail`, `wc`,
`echo`, `chmod`, `touch`, `curl` and `npm`, and refuses `git push`, `sudo` and `ssh`; every path
rule is anchored at the instance root and is an `Edit` rule alone; and `Always` on a dialog offers
one rule per side of a compound command, none for a side that only reads, and nothing at all for a
command with a side that starts with a shell reserved word.

**The ordinary day raises no stop.** A repository cloned, branched, staged and committed, files
copied, moved, removed and compared, a script run, an archive made, a page fetched — each of these
is a command on the list above, and the list is in the settings from the moment the instance is
made, for every seat. Three commands are refused when spelled plain rather than asked: `git push`
is the User's, `sudo` and `ssh` are nobody's here, and a refusal wins over the `git` rule that
would let a push through. A refusal reads a command the way an allowance does, from its first
character and never by a directory, so it holds the plain spelling and no other: `bash -c 'git
push'` is the `bash` rule's, and a push stays the User's by the rules of the room, not by the file
alone. The same reading is why `git -C` asks, and why a compound — `cd projects/x && git status` —
was asked for as a whole whatever its halves were, until the hook below. A workspace already
installed keeps the rules it has: `ovai update` wires the hook into a `.claude/settings.json` that
lacks it, adds no rule, and says which of the rules a fresh instance is born with the file has not
got.

**`Always` offers what is worth keeping.** A dialog for a compound command offers one rule per side —
`git` by its subcommand, `git push` rather than `git`, the way the instance is born granting it —
and none for a side that only reads: `ls`, `cat`, `echo`, `pwd`, `head`, `tail`, `grep`, `find`,
`wc`, `which`, `diff`, `stat`, `du`, `cd` and the read-only forms of `git` are run by the harness
without asking, so a rule for one of them settles nothing at a stop. The nine of those a rule can
name — `ls`, `cat`, `diff`, `grep`, `find`, `head`, `tail`, `wc` and `echo` — are seeded all the
same, so the list the hook reads is one list and a compound of them goes through like any other. A
command with a side that starts with a shell reserved word — `for`, `do`, `done`, `if`, `while` and
the rest — gets no `Always` at all: `for f in a b; do cmp x/$f $f; done` would offer `Bash(for:*)`,
`Bash(do:*)`, `Bash(done:*)`, three rules that name no program and would let anything in inside a
loop. What is offered is what a rule can say; what a rule cannot say is not offered.

**Every path rule is anchored at the root.** The rules the installer seeds and the rules a desk
brings with it — `Edit(/desks/<Name>/**)`, `Edit(/projects/**)`, `Edit(/reference/**)`,
`Edit(/temp/**)` and the refusal `Edit(/desks/*/STATE.md)` — begin at the instance root, so they
hold from wherever the session is standing, and each is an `Edit` rule alone: the harness reads an
`Edit` rule for `Write` too, and a twin that said the same was one more line to keep in step.

**A compound of allowed commands runs without a stop.** A Bash rule is matched from the command's
first character, so a seat whose settings held `cd`, `git` and `npm` was still stopped on
`cd projects/x && npm test`: no one rule held the whole. Now a hook the instance is born with —
`lib/hooks/compound.mjs`, wired in `.claude/settings.json` to run before every shell command — cuts
the command into its sides the way the dialog does, and when every side is a command the file's own
`allow` holds and none is one its `deny` refuses, the command runs and nobody is asked. Anything
else it answers nothing about, and the harness asks as it always did. It never refuses: refusing is
the rules' job, and the harness reads a deny rule whatever a hook says. What it lets through is
never wider than the rules — what a rule already lets through on its own, one side at a time — and
it reads the settings at every call, so a rule the User settles later counts at the next command
and one taken out stops counting. A command it cannot read as plain text — a substitution, a
here-document, a quote left open, a `find` that runs what it finds — gets no answer, which is the
stop the harness would have raised anyway.

**The store is judged by a model.** A write's answer says what it replaced, and whether the writer
named the record it supersedes or the store chose it: a replacement the writer named reads as
before, and one the store chose says so, with the reason, to the writer — and says "the writer
named nothing" to whoever recalls it later. The descriptions of `remember` and `recall` say what the
store is — managed by a model, not a file, never a lookup over a memory file known from elsewhere —
and both personas say the same, so nobody writes a record expecting it to be matched by its words.

**The harness's own directories are not gone round.** `.claude`, `.git`, `.idea`, `.vscode` and the
like are the harness's wherever they sit, `projects/` included: a write there asks the User whatever
the rules say, and the Worker's persona says a script, a copy or a rename is not the way round it —
ask, or leave it. The Worker is also told that a compound whose every side is allowed runs without a
stop, and that one with a side nothing holds asks: spell it plain, or ask for the rule.

**An instance whose trust cannot be recorded does not start.** Every session's rules hang on one
record in the instance's own home, the trust the harness reads before it honours
`.claude/settings.json`; a home that could not take it used to start every seat asking for
everything it does, with a line on stderr nobody reads. Now `ovai start` records the trust once,
before anything is served, reads it back, and refuses with one sentence naming the file and the
error when it is not there, so no session runs with its rules off; a new CI job, `start`, watches
exactly that.

A fresh instance turns Claude Code's commit and pull request attribution off (`attribution`: empty `commit` and `pr`, `sessionUrl` false), and `ovai update` turns it off in settings that say nothing about it; a file that says something is the person's.

## 0.11.0

The command is a daemon's and the instance root is laid out for what each thing is. `ovai start`
starts the server in the background and returns, `ovai stop` parks the room and stops it, `ovai
status` says whether it runs and where; `ovai chat` and `ovai hire` are gone, and a Worker joins
through the Leader's `hire` tool, named from a roster of thirty. The root holds `bin/`, `lib/` and
the instance's own files — `openovai.json`, `desks/`, `plugins/`, `store/`, `projects/` — and every
seat works under its own desk and under `projects/` without a prompt. On the page, a panel's head
says the model, the context, the state and the account's usage, a message between two sessions is
one thing on two panels, and nobody's turn waits for anybody else's. A workspace on 0.10.0 is
installed again into an empty directory, not updated: this release has no `tools/`, no
`templates/` and no `VERSION` at the root for `ovai update` to take.

**The head of a panel says what you asked of it.** The tab is titled `OpenOv AI ~/the/instance`. A
head reads `<name> · opus · 22k · listening` — the dot, the name, the model, the context, the state
word — and on the Leader's head after that `connected · 8% (3h) · all 86% (6d) · fable 20% (6d)`:
the session window and the time to its reset, the weekly window over all models, the weekly window
of the one model that has its own, read from the account's usage endpoint with the instance's own
credential while a page is open. That third window is the quota gate's too, on a fresh instance with
nothing set: it is held at the same `7d` thresholds as the window over all models — one pair for
every weekly window, no key of fable's own in `openovai.json` — and when it reaches the second stage
nothing more runs on fable until it resets, while every other model goes on. The weekly pair itself
is higher now: the first stage at 97 per cent and the second at 99, where it was 95 and 97. The
theme toggle sits at the right edge. The version, the path and the port
are no longer on the head, and the context is never hidden. `STOP` is gone from the heads: while a
turn runs, a stop glyph sits at the right edge of that panel's text box, and only then. When the
server is gone the page says so — every dot red, no state words, `disconnected` on the Leader's
head — and comes back on its own when the server does.

**The command is a daemon's.** `ovai start` starts the server in the background, prints the
address and returns; `ovai stop` stops it, parking every session first; `ovai restart`
is the two in a row. `ovai status` says `not running` (exit 3) or `running at <url> (pid, since)`,
found out by trying the address rather than by trusting `runtime.json`. What `status` used to
print — who works here, the models, the port, how the instance signs in, the desks, the store — is
`ovai configuration`. Bare `ovai` prints the help. `ovai chat` and `ovai hire` are gone: the
server is started with `start`, and a Worker joins through the Leader's `hire` tool, which opens
the desk and starts the process in one call. The server's own lines — a plugin it could not serve,
a session held or released, a park at the deadline — go to `runtime.log` at the root, one file per
run, written over at the next start; no request is logged anywhere any more, and the start says
nothing about instruction files above the instance or about the quota windows.

**The instance root is laid out for what each thing is.** `bin/ovai` is the one command and `lib/`
is everything else the release ships, replaced whole on update — what `tools/` and `templates/` held
is in there now, and so is the version: `lib/VERSION`, no longer a file at the root. `openovai.json`
is the instance's description of itself, `instructions.json` beside it the settings document every
session is started with — the instruction files above the instance it is not to read, written by the
installer and again at every start — and `runtime.json` the running chat: url, pid, since. `plugins/`
holds the tools the instance serves itself, one file each, the User's and kept across updates;
`store/` is what the workspace knows and `customization/` what the User adds to the personas, both
at the root, and `customization/` is made by the installer like the rest. `desks/<Name>/` is one directory per person — the desk file, the
persona the session was last started with, the conversation the chat kept for it, the model when one
was named, and whatever that person keeps there — and the listing of `desks/` is the roster;
`archive/` is where a retired desk goes, moved whole, as `<day>-<Name>-<slug of the final title>/`.
`reference/`, `projects/` and `temp/` are the User's material: `reference/` is kept to look at and
never worked on, `projects/` is worked on — every seat may write there with the file tools and work a
repository from inside it with plain git (clone, checkout, add, commit, status, diff, log), mkdir and
cd, never push — `temp/` is scratch anyone may delete at any time.
`.claude/` is Claude Code's project settings for the instance, a name that is Claude Code's, and
`.local/` is Claude Code's config dir for it — account, transcripts, memory, and nothing of the
instance's own. A fresh instance's root is exactly `.claude/`, `.local/`, `bin/`, `customization/`,
`desks/`, `instructions.json`, `lib/`, `openovai.json`, `plugins/`, `projects/`, `reference/`,
`store/` and `temp/`; `runtime.json` and `runtime.log` appear at the first start, `archive/` at the
first retire.

**A desk is a working directory; the desk file stays the tool's.** Every seat may edit and write
under its own `desks/<Name>/` without a prompt: the pair of rules is granted when the desk is opened
and withdrawn when it is retired. The one exception is `STATE.md`, written through `write_desk` and
no other way — an edit or a write of it with a file tool is refused by the harness on the spot, in
both spellings. `reference/`, `projects/` and `temp/` are granted to every seat for edits and writes
from install. Scratch goes under `temp/` and nowhere else — not the root, not the home directory —
and no session puts a file in the root itself. Which of `reference/` and `projects/` a clone goes to is your
question to the User on every clone, analysis or modification; a reference that later needs edits
is cloned fresh into `projects/`, never moved. Both personas say the desk is the working directory
and where scratch goes, and yours says a Worker is "it". `hire` refuses a name whose directory is
still under `desks/`.

**A 0.10.0 instance is installed again, not updated.** Nothing here reads the places the previous
version used — `work/`, `personas/`, `chat/`, `tools/`, `templates/`, `.claude-home/` — and nothing
moves what is in them. `ovai update` on a 0.10.0 instance refuses this release, since the release
has no `tools/`, no `templates/` and no `VERSION` at the root for it to take. Install into an empty
directory with
`./install.sh --root <instance> --source <release> --user <name> …` and copy over by hand what
should survive.

**A message between two sessions is one thing on two panels.** What the Leader sends a Worker is
`To <Worker>` on the Leader's panel, red, with the whole text, and `Received a message from
<Leader>` on the Worker's — a line marked as a click: it brings that message into view on the
Leader's panel and lights it for a moment. What a Worker sends the Leader is `From <Worker>` on
the Leader's panel, blue, and `Sent a message to <Leader>` on the Worker's, the same click. What
the User types on a Worker's panel is the User's prompt there, green, under the User's name, and on the
Leader's panel `<User> → <Worker>`, orange, with the whole text — three cases and no others. A
red line says why on hover: the exit code or the missing file the call's result named, the reason
a message was refused. A `To` or `From` row longer than three lines shows three, faded at the
edge, with `show all` under it.

**Nobody's turn is held for anybody else's.** A message comes back the moment the other session
has it, and the sender's turn goes on: the Leader asked to hire somebody for a task answers you
now — who it hired, for what — instead of going quiet for as long as the Worker takes, and the
Worker's report arrives later, as a `From <Worker>` row of its own, when the Worker sends it.
What a session says at the end of a turn is its own, on its own panel, and reaches nobody else;
a reply to a message is a message the other way, made with the same tool. And what a session says
is on its panel as it says it — every sentence the moment it is said, not the last one once the
turn is over — so a Leader that says "hiring somebody for this" before a long call is read while
the call runs. A message that would have waited for its sender's own turn used to be refused;
nothing waits now, so nothing is.

**A Leader that has left says so on its panel.** When the Leader's process is gone for good —
it stopped itself after "go offline", the server was stopped, or it died — one row sits on its
panel where the session ended, drawn like the day between two rows: `<Leader> has left — the next
message starts a fresh session`. What is typed there next starts a new process with nothing of
the context it had; its desk is what it knows. A stopping server is a gone one on the page from the
moment it says so: every dot red, no state words, `disconnected` on the Leader's head — never
`stopping` — and it comes back on its own when the server does.

**A row says what became of it, and its stamp is a click.** What you type reads `sending…` on a
dashed ground until the process has it, `queued — <name> gets it after the current turn` while a
turn is under way, and `delivered ✓` the moment its frame went in — on the panel you typed it on,
and again the same way after a reload; on a narrow panel the word gives way to its glyph alone, as the
stamp gives way to its clock. A click on any row's stamp puts `(ref:2026.09.14-14:39:14)`
into that panel's box; what is sent carries it spelled out, `(ref: 14:39:14 Paul — "the first line
of that row…")`, so the session can find what you point at. The pill between two days carries the
whole stamp of the first row of the new day, `2026.09.14 Monday 00:00:49`, and sits only between
a row of one day and a row of the next: never above the first row on a panel, never under the last.
A code block is set at .85rem, 1.4 lines high, and the code inside it inherits that size.

**A new Worker is called by the roster.** The Leader hires somebody new with no name, and the
name comes from a fixed list of thirty first names — Paul, Jane, Jack, Pete, Anna, Mark, Lucy, Tom,
Eva, Sam, Nora, Ben, Mia, Leo, Zoe, Max, Ivy, Finn, Ada, Noah, Ella, Owen, Ruby, Hugo, Iris, Otto,
Lena, Axel, Nina, Theo — the least recently used free one: a name never used first, in that order,
then the one whose holder left longest ago. The answer says who (`Jane started on the desk
desks/Jane`), and a name given to `hire` is for bringing somebody who stopped back on their own
desk. With nobody in the list free, the name is Dev and three digits.

**A question is a row on the panel.** A permission card — a call the session is stopped on, a rule
the Leader asks you to settle — sits among the rows, where the newest row goes, and scrolls with
them: seven at once are seven rows, the text box stays where it is, and the head reads `waiting
for you · 7 prompts`. A card that lands while you are at the newest row comes into view like a
row; away from it, the `↓ new messages` pill says something landed below.

## 0.10.0

The page is a room you read at a glance. Three columns of panels, each a bare slot with a head
that says who sits there and what they are doing, rows drawn as bubbles under it, and one box
that grows with what you type; a Worker's panel shows the calls it makes as it makes them, and a
message between two sessions is on both panels with what became of it. Every colour, the radius
and the type come from one table, light and dark, so the two themes are one page. The server
changed only in what it writes to a panel; a workspace taking this version gets the new page with
the update and keeps everything else.

**One token table, light and dark.** Every colour the page uses, its radius and its two font
stacks are declared once per theme and nowhere else; a dark-mode OS gets a dark page, and the
installed app's colour is the light panel head. The suite reads the stylesheet as rules, so a
colour outside the table, a token nobody declared or a class nobody styles fails a check.

**The type is set once.** The page sets its type in rem on the sans stack and hides its scrollbars
while everything still scrolls; a panel with no rows yet says "Waiting for the transcript…"
instead of standing blank.

**A panel is a bare slot with a head bubble.** The border and ground a panel had are gone. Its
head is a bubble: a state dot before the name, the model and the context after it, the state
word, and a small STOP; the rows scroll under it.

**A row is a bubble.** Every row carries the speaker and the time on top and its body under them,
the time in the reader's own zone. What you typed, a reply, a line the chat writes, an
interrupted turn and a failed one each have their ground; a reply's markdown has its stylesheet,
and a pill between two rows names the day when it changes.

**A question is a card.** A call stop or a rule to settle is a card in the slot under the rows,
drawn as the bubbles are: the words of the request in a raw block, the reason on a line of its
own, and a button per decision.

**The composer is one row.** It grows with what is typed and drops back to one row when a message
is sent; there is no send button — Enter sends, Shift+Enter breaks a line — and while empty the
box says whom a message reaches and which key sends it. A box that takes no input is dimmed.

**The Leader's head carries the instance facts.** The line above the columns is gone: the
version, the instance, the port, whether the page is connected and the quota standing sit in the
Leader's head after the state word, with a toggle between light and dark; a pill on that panel
says when rows land below where the reader is.

**An icon for a mask.** The installed app has a third icon for a platform that cuts icons to its
own shape, so the mark shows whole rather than cut or letterboxed.

**A Worker's tool calls are lines in its panel.** Each call the Worker makes is one line the
moment it is made — what it reads, what it searches, what it runs — and turns red once the call
failed; never the input, never the result, and a subagent's calls are not read.

**The dot and the empty box follow the turn.** The dot before a name is green between turns,
amber while a turn runs and red once the process is gone; the state word reads listening, working
or waiting for you; while a Worker works, its empty box says so and that Enter still sends. In a
narrow column a row's stamp gives way to the label, the time alone staying, since the day pill
above says the day.

**A message between two sessions is a record on both panels.** A message one session sends
another through the tool is a row on the sender's panel the moment its outcome is known — sent,
not sent, or refused with why — and a row on the addressee's, as a message from the sender rather
than the addressee's own words. The Leader's panel carries every message it is party to with its
whole text, coloured by direction, so the whole exchange reads there; a Worker's panel stays slim,
one line for a message received and one for a message written.

## 0.9.0

The server frames every turn, owns every seat's lifecycle and gates every turn on the account's
windows; the page draws it all from one stream, in three columns. A workspace taking this version
starts every session afresh: the personas, the tools and the page are new, and nothing a session
did on the version before carries over except the desks.

**What the workspace knows is one store, reached through two tools.** `recall` and `remember`
replace the memory file each session grew for itself. `memory` is about us — hard rules, facts,
traps — and `knowledge` is about the project; each record is a markdown file under `store/`,
numbered, never rewritten: a later record replaces an earlier one and says so, with who wrote it and
when. Hard rules are rendered into every persona byte for byte, the User's first, numbered, with a
set version; a running session is told the change in front of its next turn. A Worker cannot write
one and is told to propose it; a write over the cap, a duplicate or a team write over the User's
record is refused in words. Where the store needs understanding rather than a grep — which records
answer a query, whether a new one replaces an old one, when "for today" ends — it asks a helper:
one Claude Code run in print mode and safe mode, with no tools, from an empty directory outside the
instance, on the smaller model. Claude Code's own memory is off for every session, and `ovai
status` names the store.

**Only the server writes to a session, and a process is who it says it is.** Every turn is one line
on a seat's stdin carrying a frame the server sets: `<user>` for what you typed, `<message
from="Name">` for what another session said, `<server-event type="…">` for the server. The body is
neutralised before it is framed, so nothing inside a message can pose as a frame. What you type on
a Worker's panel is that Worker's own turn, and the Leader is woken the same moment with what was
typed. When a seat starts, the server mints a secret for that process, hands it over in the
environment and keys the tool route by it; the map lives in memory only and dies with the process,
so nothing about identity is read from a name a session could claim. The actors are the User, the
Leader and the Workers, in the config, the flags, the templates and the page alike: the option is
`--user`, the key is `user`. Nothing rewrites a 0.8.0 workspace's `openovai.json`: it
carries the User's name under the former key, `ovai status` prints `user undefined` until the
instance is installed again with `./install.sh --root <instance> --source <release> --user <name>
--force`, and the former key stays.

**Every seat has a lifecycle the server runs, and one gate on the account.** Three tools for every
seat — `write_desk`, `restart_session`, `stop_session` — and two for the Leader, `hire` and
`park`. A restart is a new process on the same desk with the queue carried; a stop keeps the desk
and the panel; both refuse until the desk was written since the event that asked. The server owns
the desk header and writes it. What the server has to say is a fixed set of events: context-full,
quota-low, idle, park, hard-rules, stopped, and each asks one thing of the seat. The quota gate
reads the windows Claude Code reports — 5h and 7d, two thresholds each, 90/95 and 97/99 by default
— and fires a stage once per crossing: the first holds hires and tells every seat, the second holds
every write and interrupts the Workers, the Leader told once. A frame that would not pass waits in
the server's queue and is released at the reset, the Leader's first. `park` waits for the Workers'
stops or the deadline; `ovai stop` parks the whole room, the Leader included, then exits. A
per-model 7d window is wired and gates nothing until an instance names it: the frame this server
reads has never carried one.

**The personas say what the server serves, and a stop is shown in the session's own words.** Both
templates are written around the tools by name, the frames by type and what each event asks; the
first-turn audit, the `allowed` skill and every mention of a file under `.claude/` are gone, and
an update removes that skill from an instance an earlier version installed. A call stop shows the
command and the reason the session gave for it, or the path it was going to write, with Allow,
Deny and — where a rule can be composed — Always allow with the rule on the button. The Leader
has a tenth tool, `permission`: a rule the instance should settle, in one of the two shapes the
server accepts, and why, in words you read beside it. It lands on the Leader's panel with Allow,
Deny and Ask every time; the press writes the rule to that list, takes it off the other two and
tells the Leader in an event. A call stop that has waited ten minutes is reported to the Leader
once. The seed allows the tool server and the reads and denies an edit of any desk file, so a
stray write on a desk is refused without a prompt; `ovai hire` grants nothing of its own any
more.

**The page draws from one stream, in three columns, with markdown and STOP.** It opens one
`EventSource` and draws everything from it: a snapshot, the rows of every seat, then each row, seat
change, question and quota stage as it happens; the server keeps nothing for a page that is not
there, and a page that reconnects asks for what it missed. The Leader's panel is in the middle and
always there; the Workers alternate left and right in the order they appeared, a panel dims when its
process is gone and is removed thirty seconds later unless the process is back. Replies are rendered
as markdown, raw HTML escaped, links kept only on `http(s)` and `mailto`, images shown as links.
STOP interrupts the running turn of that seat and is the only button besides the permission
buttons: nothing on the page starts or ends a seat. The room list is gone; the panels are the room.
The status line carries the version, the instance, the port, the Leader, the quota standing and
whether the page is connected, and the page installs as a web app, with a manifest and two icons.

## 0.8.0

The chat says what it can see but not settle — a room that has not been read, a desk that has
stopped moving, a run that will not end — and nothing said across an ending is lost.

**The room says when it was last read.** A pass that finds nothing writes nothing, so a room watch
that had died looked exactly like one with nothing to do — and the watch is what parks a conversation
now, so its death was the one thing nobody would notice. One line above the room says it, on the
page, in `ovai room` and to your Leader: when the room was last read and how often it is read, or
that it has not been read yet and when the watch was armed. Two numbers and no verdict; whether
twelve minutes against every five means the watch is gone is yours to read off them.

**A desk that has stopped moving is asked for.** A conversation is parked with its desk written first,
and one handover turn cannot write three hours of work. So the chat now counts a session's own
answers since its desk file last changed and, once five have gone by, asks for the desk in the turn:
what is true now and what to do next. It stops the moment the desk moves, and it asks nothing of a
desk that has not yet said what it is on — that one is still asked for its title first.

**A run that will not end is named, with what is under it.** A run wedged on something that is not
the model — a clone the harness starts before its first request, say — holds its session's queue,
and every message to that seat waits behind it while the row says only `began 43m ago`. Past half
an hour, longer than anything in the toolkit waits for an answer, the room watch now names it to
your Leader once: how long it has been running, whether the service has spoken to it at all, and what
is running underneath it, by name — `ssh` under a run is a different reading from `mvn`. Nothing is
ended. The chat cannot tell a long build from a hang and does not guess; ending a run is still the
End button on that panel, and the line puts the diagnosis beside it.

**An answer that comes back after the run that asked was ended reaches its next turn.** A session
that says something to a colleague is held for the whole of the colleague's turn, and the End button
on its panel ends that run while it waits. The answer used to come back to nobody: it landed on the
colleague's panel, and the session that asked was never told. The chat now notices that the run
which asked is not the run there is, writes what came of it on the asker's panel under its own name,
and puts it in front of the asker's next message — the way anything else said while a session was
not running to hear it already is. A refusal is carried the same way, in the sentence `say` would
have answered with.

**A conversation begun after any ending reads its desk first, and whoever spoke to it is told.** Only
a conversation that had gone cold was told, on its first turn, that it was a new one and should read
its desk; one begun after a handover — the button, the Leader's tool, the room watch under a hold —
was left to the persona's standing instruction, and a session that spoke to it through `say` heard
nothing about who answered. The line that ends a thread is flagged on the panel now, and the first
turn on a desk that has no thread and such a line opens with the pick-up instruction whichever way
the thread ended; `say` says in its answer that a new conversation answered, as it already did for a
cold one.

## 0.7.0

The chat keeps its own room now, and a persona is rendered when a conversation starts rather than
when the toolkit was installed.

**A room taken off stays off after the chat restarts.** The switch used to live in the running chat
and go with it, which was right when the only thing that could start a run was a message; the room
watch can start one now, on its own clock, and a chat restarted for an update came back on and its
first pass parked and ended whatever it found in a room you had stopped. The word is a file beside
the hold now, `chat/offline`, and a restarted chat reads it: the room says it is off, a message is
turned away, and the first pass ends nobody. Bringing the room back removes it.

**The personas now say what the chat does by itself.** A Leader hired on the version before was
told that handing a conversation over was yours to press, that the room watch did three things and
that a crossing into a strong band was said once and left alone — while the chat had begun parking
a conversation on that crossing, and before its hour, desk written first. Both templates say so
now: the Leader's names all four things the watch does and what its two readings are for, and
carries what to tell you about a conversation the chat ended; a worker's says a handover may be the
chat asking, and where in it to read why. A conversation already going keeps the persona it began
on, as always — and its Leader is now told, in the block about who has grown big, that its
instructions predate this. That is read off the persona itself against what the instance would
render for it now, so a template you edited by hand, or something you added under
`customization/`, is told the same way an update is.

**Your Leader is no longer told who has stopped.** A block at the top of the Leader's turns used to name
every session that had run nothing for half an hour, and how long each had been doing nothing. It
was a reading and never a rule, and what it warned of — a conversation ended at the hour with its
desk unwritten — is what the chat now prevents itself: the room watch parks a conversation before
its hour, its desk written first. What is left is who is idle, and the room says that whenever the
Leader asks, on the row, as `idle, last ran 35m ago`. The two blocks the Leader is still handed on a
turn, who has grown big and where the account stands, are unchanged and read in the same order.

**An update is now a clean install with your material in it, and so is installing over an
instance.** Both put the payload in place whole and then seed, once, whatever file of yours a fresh
install would have given you and this instance has not got — the memory index, either settings file,
the Leader's desk — and name what they seeded. A file you have is yours whatever is in it and is never
written over; `install --force` over an instance used to rewrite `openovai.json`, the memory index,
the home settings and the Leader's desk, and merged the payload instead of replacing it. Over an
instance the installer's options are no longer all required: `openovai.json` answers for whatever
is left off, and whatever is given is written into it, the rest of the file untouched. The
instance's own settings are written once, whole, when there is none; the rule a hire adds still goes
into whatever you have made of the file by then.

**An update refuses while any session of this instance is running, and says which.** It used to ask
only whether the chat was up; a run that outlived a chat killed with `-9`, or a session started by
hand with the instance's Claude Code home, went on running the superseded version from memory under an
instance that said the new one was installed. Now every process carrying this instance's home in its
environment is named — `kill <pid>  <seat>`, or `(no seat name)` for a sign-in — and nothing of
another instance's is. Nothing is written down to find them by, so there is nothing to go stale.

**The `allowed` skill is payload, and `.claude/settings.json` is yours.** The skill a Leader reads to
say what the workspace allows now ships at `.claude/skills/allowed` — placed by the install,
replaced by an update, the one directory and never `.claude/skills`, so a skill of your own beside
it stays. The chat no longer rewrites it at every start, and no longer rewrites `claudeMdExcludes`
into your settings at every start either: the list of instructions above the instance that a
session is not to read is written to `chat/instructions.json` for each run and handed over with
`--settings`, which was measured to be honoured on a resumed run as it is on a fresh one. A
`claudeMdExcludes` an older toolkit left in your settings is yours now: neither read for this nor
removed, and harmless.

**A persona is rendered when a conversation starts, and what you add to one is yours.** Nothing
writes `personas/` any more. Who a session is gets rendered from the toolkit's templates the moment
it starts a conversation — a hire's first turn, the turn after a handover — and kept beside that
conversation at `chat/<Name>/persona.md` for as long as it lasts, so a conversation already going
keeps what it was told and the next one gets the templates the instance has by then. So taking a
newer version no longer leaves everybody on the instructions they started with until they are hired again: a
handover is enough. The `personas/` directory an older toolkit left is read by nothing now and can
go — but before it does, look for anything you wrote into one of those files yourself, because that
was the only way to add to a persona and it never survived a hire. It has a place now:
`customization/leader.md` and `customization/worker.md` at the instance root, appended as they are
to every persona of that kind the instance renders, after everything the toolkit puts in, and never
touched by an update.

**The chat now keeps its own room, and it spends none of your account doing it.** The room watch
used to read the room every five minutes and, when something had crossed into a band, buy the Leader a
turn to hear about it. It reads the same room at the same cadence, and acts instead: a conversation
nobody has carried on for an hour is ended by the pass, there and then, rather than by the next
message that happens to reach it; and when the account has reached the stop line of its five-hour
window and that window lifts later than a conversation can be carried across, the chat holds — it
hands each conversation over to its desk itself, fullest first and the Leader last, and says each park
as it lands. Nothing in this buys a turn. What the pass did is one line on the Leader's panel, and the
same line waits in a block at the top of the Leader's next turn, whenever you give it one; the Leader is
no longer woken to be told what the chat has already done.

The hold does one of three things, and says which above the room — on the page, in `ovai room`, and
to the Leader. If the window lifts inside the hour, nobody is handed over: everybody is still here
when it does. If the service did not say when it lifts, nobody is handed over either, because a park
is not something to do on an unknown; the next completed turn is read again. Only when it lifts later
than the hour does the chat park, and then a seat sitting on a permission prompt is left alone, no
seat is parked twice under one hold, and a seat whose park the account turns away is asked again
while it is still warm — as often as you allow. `parkAttemptsPerSeat` in `openovai.json` bounds
that, a whole number of one or more; left out, a refused seat is asked on every pass until it goes
cold, at which point it is ended as a cold conversation with the refusals counted in the line that
says so. When the window lifts, the hold is over and the line says who was handed over under it and
who never was.

**A conversation about to go cold is handed over before it does.** A conversation's cache lives an
hour past its last turn, and a seat idle for fifty minutes of it usually goes on to lose it. So in
those last minutes the pass asks the seat itself to hand over — one turn on that session, to write
its desk while it can still be asked to — and tells the Leader as it lands. Only a seat with nothing
running on it and not sitting on a permission prompt, the Leader last when it is among them, and never
in a workspace that wrote `watchEverySeconds: 0`. It saves no tokens; what it saves is whatever
that session had not yet written down.

A crossing — a conversation reaching nine tenths of its window, or ninety-five per cent — is now
acted on as well as said: on the crossing, once per band, the pass asks the seat itself to hand over
when the workspace buys a turn and nothing is running on it, and tells you the crossing with the
reason when it cannot. Handing a conversation over for its size is then yours to press, on its panel,
and the line says so.

**Where the stop line is drawn is yours to say.** The hold enters at ninety-five per cent of the
five-hour window unless `holdAbove` in `openovai.json` says otherwise: a fraction from `0.9` up to
but not including `1`, and the same line decides when the block about the account says to stop and
which other window is named beside it. A workspace whose account is also spent outside the instance
can draw it at `0.9` and have everybody put down before ninety-five arrives unannounced.

**Your Leader cannot take anybody new on while the account is nearly spent.** Past nine tenths of the
five-hour window the Leader's own block already said to start no new front and take nobody new on;
that is a mechanism now. A `hire` from the Leader is refused before the name is looked at, and so is a
colleague's message to a seat with no conversation, or with one that has gone cold, because each of
those would start a conversation from nothing at the moment the account can least afford one. The
refusal is the answer the caller gets — the window, the reading and the moment it lifts, so it knows
when to ask again — and nothing is said on any panel. A conversation that is warm is carried on
whatever the account reads, a run in flight is never touched, and what you start yourself goes
through whatever the reading: the Hire button and a typed message are yours, and a chat that turned
its owner's own button away would have stopped being an assistant. Under a hold the line above the
room now ends by saying so — in the room, in `ovai room`, on the page and to the Leader — and it says
it only because it is true.

**`watchEverySeconds: 0` means something different now, and if your instance wrote it, read this.**
It used to switch the watch off: no timer, no reading, nothing. It now means *spend nothing on me*.
The room is read at the default cadence regardless; a cold conversation is still ended and a crossing
is still said, because neither costs a turn; and nobody is handed over by the chat — under a hold the
line above the room says so, and whatever a conversation has not written to its desk by the lift goes
with it. A workspace that wants a room nothing acts on takes it offline, which is a button.

**Every row says where the account stands while a run is still going.** A row used to carry the
reading its last finished turn came back with. A session mid-turn now says what the account read
*now*, on which model, and since when the run began, so on a room where one long turn is what is
spending, the number is not as old as the last turn that ended. Whether the room is being read at all
shows on `/health` as `watch`: how often, when it was armed, when the last pass was, and how many
sessions it read, decided on and acted on — a watch that died and one that was never armed look the
same from a quiet room, and this is how they are told apart.

**Your Leader was told about the former watch, and an update does not tell it otherwise.** A Leader in a
conversation started before this version was told that the watch gives it a turn and that nothing
stops running because of it; both are now false, and the Leader will act on them until it is told
otherwise. A handover is what tells it: the next conversation is rendered from the templates this
version ships, the paragraph beginning *The third is the room watch* and the one after it.

**Every persona now carries a budget for the work it hands to others.** When a session delegates —
an agent sent to search or to read — what that costs is not how much the agent reads but how many
times it goes round, because every turn re-reads the whole conversation so far. The agent cannot see
this. So every persona this workspace writes ends with four sentences to copy into every brief, word
for word: answer in at most 15 tool calls or report what is missing; split the files between agents
and never let two read the same one; search first, then read the part that matched; and treat what
has been filed away as history, not a place to look things up. Here too a conversation started
before this version was not told; the next one is.

**A session the service refused comes back by itself, and a new instance says so in writing.** Left
to the default, the limit can arrive as a dialog on the session's own terminal offering the wait as
a choice, and the session sits on it until somebody answers at a keyboard nobody is at — it has left
the room, and it cannot be asked, told or parked. A new instance is installed with
`autoContinueAtUsageLimit` set to true in its own Claude Code home, spelled out rather than left to
the harness. What keeps a reopened window from being spent by a whole room coming back at once is
the hold above, not this key. An instance installed before this keeps what it was given.

**Ask your Leader what this workspace allows, and it reads the files rather than remembering.** The
answer used to be whatever the Leader had picked up: a first-turn paragraph written months before your
instance existed said that nothing had been granted here, and every answer after that came out of a
conversation. Inside a chat you have no permission dialog in front of you and no command line to
point at the session, so a Leader that remembers instead of reading is the whole of what you have to
go on — and it is wrong the moment anything changes.

There is now a skill for it, `allowed`, and the Leader is told to run it whenever the question comes
up. It opens the files in that turn — a managed policy if the machine has one, the settings beside
yours, the instance's own, the ones its Claude Code home keeps, and the ledger that says who asked
for each rule — and reports what it read with the path and line of every claim. Seven blocks, in
one order: how this instance decides, what is denied, what is allowed and who accounted for it,
what stops and waits on your panel, what the working directory refuses whatever the rules say,
**what is written and is not in force**, and when a change takes effect.

The sixth is the one you cannot get anywhere else. A settings file can hold rules the runtime is
ignoring — a workspace installed inside somebody's checkout that nobody has trusted has its
`allow` list dropped and keeps its `deny` and `ask`; a settings file that fails to parse grants
nothing and says so to nobody, because every session here runs with `--print`; and in auto mode the
frame quietly drops allow rules it considers dangerous. The report separates what is written from
what is honoured and never merges the two, and where it is inferring rather than reading it says so
in those words.

And it says when a change lands, which is better news than you would expect: every turn is a fresh
process, so an edit to `.claude/settings.json` is in force from each session's next turn, with
nothing to restart and nobody to hire again. The exception is a persona — a resumed conversation
still carries what it has already read, so tightening a persona is additive in effect until a
handover replaces the conversation. A Leader now tells you that rather than leaving you to work it
out from a session that seems to be ignoring you.

**A new instance now refuses three paths outright, and they are the ones it keeps its own account
in.** No tool that writes a file may reach `.claude/**` — the settings that say what is allowed and
the ledger that says who asked for each rule — or the two files its Claude Code home keeps, its
settings and the record of whether this workspace has been trusted. They hold whether or not the
workspace has been trusted, which is the case they matter most in.

What they are worth is narrower than it looks, and your Leader will tell you so rather than
reassuring you: a rule binds the tools its matcher names, and `Edit(...)` names the tools that
write files. A shell command is not one of them, so if you grant something like `Bash(sed:*)` a
session can edit those files anyway — and the `allowed` report crosses the two lists and says so in
one line when it applies. What the refusals buy you is that no file-writing tool reaches them by
accident, in every instance, trusted or not.

They are three lines in a file you own: delete them with an editor and restart the chat, and the
workspace goes back to what it was. And they are written for new instances only — an instance
already installed keeps whatever it holds, because changing how a workspace somebody is working in
behaves is not an installer's to do. Add them by hand if you want them.

## 0.6.0

Two refusals: one that was not there, and one that was not saying enough.

**`ovai update` no longer takes you backwards without being asked.** It used to ask what the latest
release was, compare that with the version you are on for sameness alone, and replace the payload
whichever way the difference ran — so an instance ahead of what is published was quietly put back
onto the older one, and told about the fall in the same words as a rise: `Was on 0.5.0, now on
0.4.0`. Being ahead is ordinary rather than exotic — an instance installed from a local head, or
from a directory release — so this was live on the plainest command there is, a bare `ovai update`
with nothing after it. It now stops, names both versions and says what to do about it. Going back
is a thing somebody does on purpose, so it is refused rather than forbidden: `--downgrade` says so
and the update goes ahead as it always did. The same version is still nothing to do, and a newer
one is still taken without being asked twice.

The two are placed by comparing the numbers as numbers, because compared as words `0.10.0` comes
before `0.5.0` — and the release where that starts being true is the release where a wrong answer
here is a downgrade. Where a version cannot be placed at all — a prerelease, a `dev`, a workspace
from before the toolkit carried a version — nothing is refused and the update goes on as it did
before there was anything here to ask. A refusal has to be certain of what it is refusing.

**A port that is taken names the process, wherever your workspace sits on disk.** When the chat
cannot have its port it tells you what is holding it, with the pid and that process's command
line, because the usual culprit is a chat somebody forgot to stop and its command line says which
workspace it belongs to: one `kill` rather than a search. That line was cut to a readable length
from the front, and the part of it that grows is the directories — so the deeper your workspace
sat, the sooner the cut landed in front of the only word worth reading, and far enough down you
were handed a hundred and twenty characters of path that named nothing at all. A line too long to
print now loses its directories instead: every word keeps what follows its last `/`, so the holder
reads `node ovai.mjs --root my-workspace chat`. A line that already fits is printed exactly as it
is, paths and all. And where the machine will not say — a process belonging to somebody else is the
usual reason — you get the pid on its own, or the advice on its own, as you did before.

How full each conversation here is, said where you already look — and your Leader told when one of
them fills up, whether or not anybody is talking to it.

**The lines are shares of the window and not sizes in tokens: four fifths, then 85, 90 and 95 per
cent.** They are four numbers somebody decided. What is measured is the denominator, and the frame
that carries the answer already says what the model it answered on can hold — so there is no table
of models for anybody to keep true, and no name of ours is compared against a name of theirs. A run
says which model it is having its turn on as it opens, and the frame keys that model's own entry
under those same words. Every row and every panel now says the share beside the size it always said.

A size in tokens could not do this, which is why the line 0.5.0 drew at 300,000 is gone. It has to
be a judgment about one window and is then wrong on every other, and the way it is wrong is silent:
a line drawn for a long window cannot be crossed inside a short one, so on a workspace sending
200,000 the block would never appear anywhere and nothing would say so — and on the 1,000,000 the
same service reports for its larger models, that line calls a conversation big with seven tenths of
its room still free. A reading that is dead everywhere it is installed is not conservative, it is
absent. Where the frame names no window — or names no model this run said it was on, which happens
when a turn is answered only beside, by a helper the service called on its own account — there is
no share, the row says the tokens alone as it always did, and the block does not name that session.

**Every five minutes the chat reads its own room, and on a crossing worth a turn it gives the Leader
one.** It is the first timer in the toolkit and there is one case that earns it: the Leader nobody has
typed to for an hour is the one that most needs to act, and it is precisely the one with no turn to
ride on. It speaks on a crossing and never on a condition — the band each session was last in is
held in memory, and a conversation sitting at ninety per cent for two hours is said once. Only two
things buy a turn: 90 or 95 per cent newly reached, and a conversation newly gone cold. It hands
nobody over, refuses nothing and ends no conversation of its own; a Leader already answering is left
alone. `watchEverySeconds` in `openovai.json` sets the cadence, and `0` turns it off entirely.

You are asked once what may be done here, instead of one interruption at a time.

**A write can now be settled for good.** A session stopped to write a file used to get **Allow** and
**Deny** and never a third button — the very first thing this README asks you to try, and it asked
you again every time. It now offers a rule for the directory the write was in, with the rule on the
button: **Always allow `Edit(work/Wren/**)`**. That is the width the harness honours — a directory
rule covers the whole subtree, and matches by path segment, so a rule for one desk cannot reach a
desk whose name it begins. A write that lands outside the workspace still offers nothing, because
there is no rule the workspace could hold for it.

A write at the root of the workspace offers the widest rule there is, and you are shown it rather
than protected from it: it is reachable only because a session asked to write there, the button
carries the rule word for word, and the press leaves the usual line in `.claude/allowed.md` saying
who asked and what for. That line now says which write it was for, where it used to say the grant
was for a call it could not describe.

**A version you take has been checked.** Cutting a release here was a button, and the checks were
started by the push before it — two things running side by side, neither waiting for the other. A
release took eleven seconds and the checks took two and a half minutes, so the tag and the page
people download from existed before anything had said the tree was good, and a failing check would
simply have turned up after them. From this version the release runs the checks first and tags
nothing until they are green. Nothing changes on your side: the version you take has just been
through them.

## 0.5.0

The chat can reach you when you are not looking at the page.

Two things that happen here can only be ended by you, and until now both of them said so on a
panel you may not have had open. From this version the chat also pops on your desktop when either
of them happens.

**Your Leader breaking in.** It has always had one line it can send you without being asked: it
breaks in, and what you were half way through writing arrives with it. That worked as long as you
were looking, and did nothing at all when you were not — the line went onto the panel and waited
there, and the Leader had no way of knowing you had never seen it.

**A session stopping to ask you something.** A run that reaches for a tool your workspace has not
already allowed stops where it stands and waits for your answer, for as long as that takes: nothing
on that path times out, because the answer is yours and you are not a deadline. One was measured
sitting parked for six and a half minutes, and it would have sat there for good, because the
request was drawn on a page nobody had open. Your desktop now says which session has stopped and
which tool it is waiting on, whether it stopped on something you said to it, on a handover or on
its way out.
What is counted is the request and not the turn it came out of, so a session that stops twice over
in one turn reaches you twice: each of those would have waited on its own.

**How your desktop is made to pop is yours to write, because it is your machine.** It is
`notify-send` on one desktop, `osascript` on another and something else again on a third, so it
cannot ship in a toolkit that installs on machines it knows nothing about. Put a file called
`pop.mjs` at the root of your workspace, beside `openovai.json`, exporting one function:

```js
import { execFile } from "node:child_process";

export function pop({ on, why }, { config }) {
  execFile("notify-send", ["--", config.user, `${on}: ${why}`]);
}
```

`on` is whose panel it is about, so you know where to look, and `why` is the sentence to read. The
file is read when the chat starts, so start it again after writing one. Nothing pops in a workspace
that has not got one, which costs nothing and says nothing — and a file that will not load is named
in the terminal you started the chat in, rather than being passed over in silence.

**Nothing else pops.** Not an ordinary answer, not a turn ending, not a desk being opened or put
away, not somebody speaking to somebody else, and not a request the run that asked it is no longer
waiting for. All of those are a record, and a record is read when
you read it. A workspace that popped for every one of them would be a workspace whose popups you
learned to ignore, which is the same as having none.

**And your Leader does not pop you itself.** It still has the one line it can send you without being
asked, and it is now told plainly that this is the whole of what it has: no notification tool of
its own, no command that raises one on your desktop. A second way in is what teaches somebody to
stop trusting the first. An update leaves the personas it finds where they are, as it always does,
so this is what a workspace installed from this version tells its Leader.

**When you are not to be woken**, say so in `openovai.json`:

```json
"quietHours": "22:00-08:00"
```

Nothing pops inside that window and nothing is saved up to arrive when it ends — a popup at eight
about something that happened at three is a lie about now, and the panel is still the record. It is
your machine's own clock, it may wrap midnight or not, and leaving it out means nothing is quiet.
A window the chat cannot read stops it starting, with a line saying which field to look at: being
told at the start beats finding out at three in the morning.

**Somebody can be hired onto a model that is not the usual one.** Until now everybody you hired ran
on the one model your workspace was installed with for its workers, and the only way to move one of
them was to move all of them. `ovai hire <name> [model]` takes a model beside the name, the Hire
box on the page does not, and your Leader can name one when it opens a desk itself.

Leaving it out is still the answer nearly every time, and it is the answer that keeps moving with
you: nothing is written down for somebody hired the usual way, so the model in `openovai.json` stays
a setting rather than a seed — change it, and everybody who was never named one is on the new one
from their next message. Somebody who was named one stays where they are, through a handover as
well, and what they were hired onto goes away with their desk when they leave.

**`ovai status` says what each desk runs on.** The row that read `worker model` now reads `default
worker model`, because that is what it is, and the row listing the desks names each of them with
the model it resolves to. That is the reading to reach for when the chat is not running; the room
on the page already says it for everybody in it.

**Your Leader is told the shape of the choice and no model names.** The instructions it is given say
that leaving the model out is right nearly every time, that a stronger one is drawn from the same
account window everybody there shares, and that when it chooses one it should say on its own panel
why — the room already shows what each session is on, and the reason is the part missing from it.
Which models your workspace actually uses stays in `openovai.json` and in whatever you tell your
Leader yourself. An update leaves the personas it finds where they are, so this is what a workspace
installed from this version tells its Leader.

**Your Leader is told which conversations here have grown big.** The room already says how much of
itself every session is carrying, and the panel says it again beside the name — a number with no
opinion attached, for a person to judge. From this version the one reader who would otherwise go on
loading a conversation is handed a block of its own, unasked, naming every session here whose
conversation has grown past the size where what is left in it has to be planned rather than simply
carried on, and what each was carrying at the end of its last turn. Its own conversation is in that
list like anybody else's: it is usually the largest one in the workspace, and it is the only one
that cannot press its own button.

**Pressing it is still yours.** Nothing is ended, refused, queued or delayed because a conversation
is big — the whole of this is one block of text on one session's turn, and **Hand over** is where it
always was, beside the composer. So the Leader is told to say which panel and why, its own included.
The block says nothing at all while every conversation here is under the line, and it stops by being
acted on: handing a session over takes the reading with the thread, so there is nothing to clear and
nothing here remembers having said it. Your Leader is told that much in its own instructions, and told
plainly that it cannot press the button itself. An update leaves the personas it finds where they
are, so this is what a workspace installed from this version tells its Leader.

**The line is 300,000 tokens, and it is a judgment about a long context window.** It is the size at
which answers measurably degrade on the windows the workspaces this was built for run on. On a
workspace whose model sends a shorter one — one has been measured at 200,000 — a conversation runs
out of room before it ever reaches the line, so the block never appears. That is the right answer
and not a gap: there the window itself is the line, the row and the panel go on printing the size as
they always did, and advice that is always early is worse than advice that stays quiet where it has
nothing to add.

**A directory in `work/` that nobody could have been hired under is not somebody who works here.**
The desks under `work/` are the roster: hiring opens one, leaving takes it away, and there is no
second list anybody has to keep true. But `work/` is a directory on your machine as well: an
editor opening the workspace leaves its own in there, a copy of a desk gets made beside the desks,
something of your own writes where it seemed sensible. Until now every one of those arrived as a
person — a panel, a row in the room, a name your Leader could say something to — and **Leave** on such
a panel would have put away whatever that directory was holding. From this version the roster is the
directories somebody could have been hired under, and nothing else in `work/` is a person anywhere:
not on the page, not in the room, not in `ovai status`, and not on a route. Everybody you did hire
is untouched, and there is nothing to do after taking this version.


## 0.4.0

Your Leader can open a desk and put one away now. It has two tools it did not have before:
`hire`, which opens a desk for somebody new the way the **Hire** box does, and `retire`, which asks
somebody to write their desk one last time and then files that desk and their whole conversation
away together, exactly as **Leave** does. Both are the Leader's alone; nobody else here is offered
either.

Nothing about the buttons changes and neither does anything you have to do. What changes is that a
Leader which has just decided somebody is needed can act on it in the same turn instead of asking you
to press something, and you will see it happen: every desk it opens or puts away is written on the
Leader's own panel, in a line saying which it was and for whom. What the Leader still cannot do is
anything else about who works here — handing a session over is yours, so is a conversation somebody
left behind, and so is everything in `archive/`.

Answering a session that has stopped is worth more than it was. Refusing one takes the sentence you
type beside **Deny**, and that sentence is what the session is told — it has always been what the
run hears, and until now the page had no way to send you one, so every refusal from the panel
arrived in the chat's own words. A session refused with a reason takes it as an instruction; one
refused by a word it has never seen goes looking for another way round.

And allowing one no longer has to be done again tomorrow. Where the request says plainly what the
whole class of calls is, a third button appears with the rule written on it — **Always allow
`Bash(node:*)`** — and pressing it lets that call through and leaves the workspace allowing that
shape, so the next session reaching for the same thing is not stopped at all. It is offered
narrowly: a command's first word and only when it is a bare name, never a path, never a variable,
and never for writing a file or for a tool the chat already serves. Where no rule can be composed
there is no button, rather than one that cannot be pressed.

Every rule granted that way is written down in `.claude/allowed.md` beside the settings, one line
saying who was asked, when, and what they were doing at the time. A permission granted by a press
is otherwise unanswerable a month later, and a workspace run for a few months this way collects a
couple of dozen of them that nobody dares remove. A rule in the settings with no line in that file
is a grant nobody can account for, and the toolkit says so.

Your workers are told where the boundary runs, too. The persona now says that the desk is theirs
and that who works here is the Leader's, and that the files under a stop are never the way round — a
session refused something used to have your desk files sitting right there, and writing one by hand
is easier than asking and looks, from the outside, exactly like the tool having worked.

## 0.3.0

Tools a workspace serves itself, for the things only that workspace wants.

The chat serves a session a handful of tools, and until now what they were was decided in this
repository. That is right for the ones every workspace wants and wrong for the ones only yours
wants: a workspace whose person is not at the page needs something that pops on their desktop, and
how a desktop is made to pop is one command here and another one there, none of which can ship in a
toolkit that installs on machines it knows nothing about. So it is written where the machine is
known. One file in `plugins/` at the root of your workspace is one tool, and the name of the file
is the name of the tool — nothing is registered, nothing is listed and nothing has to be kept in
step with anything, because the directory IS the list, the same way a directory under `work/` is a
person. Renaming a tool is renaming its file, which is the honest way round: a name that lived in a
field could disagree with the file holding it and nothing could say which of the two was right.

`plugins/` is yours and not the toolkit's. It sits beside `work/` and `personas/`, and deliberately
not under `tools/`, because taking a newer version removes every directory the toolkit ships before
it copies the new one in — a tool kept in there would be gone the first time anybody took an
update, and gone quietly, since an update reports what it replaced and not what it took away.
Taking this version or any after it leaves `plugins/` exactly as it was, and there is a check that
says so.

A file exports three things — a `description`, an `inputSchema` and a `run` — and that is the whole
of the shape. The handler is given the arguments of the call and a context: who called it, whether
they lead, where the workspace is (the one thing the file cannot work out for itself, since a
workspace records no absolute path anywhere) and the workspace's own description of itself. It
answers with words or with a refusal, and the three ways it can do neither now arrive as a sentence
rather than as silence. A refusal is passed on as a refusal, in words that can be acted on, because
the call arrived and was understood and was answered with a no. A handler that throws is answered
in the words of the failure, naming the tool it happened in. And a handler that answers with
nothing usable is refused in words naming the file, saying what the two shapes are and what it
answered instead — the first mistake anybody writing one of these makes, and left alone it comes
back as a call that came back empty, which is the one answer nothing can be done with. There is no
way to hide one, either: a tool that is only the Leader's is offered to everybody and says so itself
in one line, because a hidden tool costs more turns than a visible one that refuses, and a session
never reads the refusal of a tool it was not offered anyway.

They are read when the chat starts, and only then. A file written or changed while the chat is up
is served from the next start, which is already the ordinary act here and one no session notices.
Reading the directory on every call would be worse than either extreme, because a module is
imported once for as long as the chat runs: a new file would appear and a changed one would go on
serving its old code, and nobody could tell which of the two they were looking at.

A file can fail to become a tool in four ways — it will not load, it is missing one of the three
exports, it is called something a tool cannot be called, or it is called something the chat already
serves — and all four end the same way. The file is not served, the chat starts with everything
else, and the reason is printed where the chat was started, naming the file. Starting anyway is the
point: a workspace where nobody can talk to anybody is a worse answer to a typo in one file than a
workspace missing one tool, and it is the choice already made a level up, where a session that
could not be named still runs. The printing is the other point, and it is the shape that makes it
necessary — the directory IS the list, so a file sitting in it looks served, and nothing a session
can ever see would say otherwise. A file that was never going to be a tool, a `notes.txt` left
beside them, is passed over in silence.

**`ovai plugin <name>`** writes `plugins/<name>.mjs` from a scaffold, prints what it wrote, and then
says the one thing you would otherwise sit and wonder about: the chat has to be started again. What
it writes carries the whole of what a handler is given, written out rather than pointed at, because
whoever opens that file has nowhere else to read it. It refuses three things, in two different
ways. A name a tool cannot have is something wrong with what was typed, so it is answered with the
usage under it, the way every other command line is — a name is a letter and then letters, digits
and hyphens, and never an underscore, because a permission rule for a single tool of a server is
spelled with two of them and a name carrying a pair would make a rule naming a different tool. A
name whose file is already there is something true of the workspace, so it is answered on its own
and the file is left exactly as it was: what is in it is somebody's work, and a command that
quietly writes over it to get its own job done is worse than the surprise it saves you. And a name
the chat already serves is refused there too, before anything is written. `say` is a name a tool
could have, so what is in the way is not what was typed but that this chat serves one — asked
before the file, because a file can be moved out of the way and one of those four names cannot.

Nothing was added to what your workspace allows, and that is the answer rather than an omission.
One rule grants every tool the chat serves, so a tool of your own is granted the moment it appears
in the list, and the list is exactly where a check can see it. What stands where a permission rule
cannot is that a session holds one write grant, its own desk and nothing else — so no session can
give itself a tool, and writing that file stops to be approved by a person. It is a mistake net
rather than a wall, and the standing limit in the README now says what it is a limit ON: what this
toolkit ships. A tool of your own runs inside the chat rather than in a session, so no rule there
decides what it may do, and writing the file is the deciding.

Three sentences that described how things used to be are gone. This file is no longer rewritten for
each release: it keeps a section per version and a release publishes the one it is about, so what a
person cutting one does is add a section rather than replace the file. And there are five test
suites now rather than four, which the line telling you to run them all had not caught up with, nor
the sentence counting which of them never reach for Claude Code.

## 0.2.0

A room that says more about itself, and a way out of every state a session can get into.

A run can now be ended from the panel it is on. *End this run* ends the run and everything it
started underneath, and leaves the session: the thread is intact, the panel is still there, and the
transcript says the run was ended rather than reporting a session that went quiet. It is offered
whatever the session is doing, because it is wanted the moment a panel looks stuck, and it is the
one thing here that does not queue — everything else typed at a panel waits behind the turn in
front of it, which is exactly the turn that is not finishing. A run somebody ended is not asked
again: a run that fell over is retried without its thread, which is the repair for a conversation
that cannot be resumed, and an ended run used to look like one from there.

You can ask the chat what it has not finished. Four kinds of thing are held in memory while it
works — a run, a turn, a request waiting to be allowed, and a call one session is making on another
— and each kind is named beside the sentence that says what ends it. One entry per thing rather
than per session, which is the point: a session answering one message with another queued behind it
is holding two, and being told that it is busy is true and useless. It is a reading and never a
gate. Behind it, the states the room can say are one ordered list now, held against rows off real
scenarios, so a state written down that nobody can reach goes red — because a state nobody reaches
is a state nobody has had to write an exit for. Five of the six have one; the sixth is rest, and
needs none.

The room can be taken off. Beside the room heading there is one button — **Go offline**, and once
pressed, **Go online** — and while the room is off, nothing new is run for anybody. It is a switch
and not an agreement: throwing it either way runs nothing, asks nobody and cannot be turned away,
which is what makes it impossible to leave the room half off. The gate is on *starting* a run and
on nothing else, so what is refused is a message, a hand over and a leave, each in its own words
saying what was not done — the conversation untouched, the desk still open, nothing filed and
nothing lost. What stays open is everything that ends something rather than starting it: a run can
still be ended, a session stopped waiting to be allowed a tool can still be answered, and somebody
can still be hired. A turn already going runs to its end. The room says it is off above the rows
and never on one — on the page, in `ovai room`, and to the Leader. There is no `ovai offline`: taking the
room off is a person's decision about the whole instance, and it stays on the page beside the
button that brings it back.

The rows carry what the model service last told a run about the account it runs on. **refused until
14:30** and **five-hour window 96% full, read 2m ago** come off frames the chat already receives
while a session is running — no poll and no extra request — and they are facts for a person to
judge rather than anything acted on: a message to a session whose row says refused is still
attempted. The reading always carries its age, because a usage window belongs to the account and
not to a session, so a low number on a row that has not run for hours is not the account's current
state. Windows are named as the service names them, one it said nothing about is left unsaid rather
than shown as 0%, and there is no threshold, no colour and no warning level on a row.

**idle** now says how long: `idle, last ran 40m ago`, and a bare `idle` for a session that has
never run. It is part of the idle phrase and never a fact of its own beside the state, because it
is only true there — every state above idle is a run in flight, and the clock is rewritten when a
run ends, so a duration printed beside *answering* would tell you a session had been doing nothing
for exactly as long as it had been working. It is the conversation's clock and not the panel's: a
Leader's panel moves every time it overhears something said elsewhere, and what matters when you are
deciding whether to check on somebody is when they last ran.

Two things are handed to the Leader unasked, which the room deliberately never is, and both are
absent while they do not apply. The first is who has gone quiet: any session stopped for more than
half the hour after which a conversation is ended is named where the Leader's turn begins, with the
moment it was read. It is never about the Leader itself or about anybody mid-turn, and acting on it
is the whole of what stops it — saying anything to that session starts a run and moves its clock.

The second is where the account stands, and it is the only thing this toolkit holds an opinion
about. Once the five-hour window is past nine tenths the Leader is told to finish what is in flight,
start no new front and take nobody new on until it lifts. Past ninety-five per cent it is told to
stop, and which way to put people down — which is the whole reason the block exists, because
pausing a session leaves its conversation where it stands and costs nothing to undo, while parking
one ends the conversation and is paid for in whatever it worked out and never wrote to its desk. So
it reads the moment the window lifts against the hour after which a conversation here is ended
anyway. Lifting inside that hour: pause everybody where they are. Later: park everybody, the Leader
included, and start fresh on the desks afterwards. A service that did not say when it lifts: stop,
and go and find that out before choosing. The window is matched by name, which is the one place a
service's name for a window is written into the code, and if it is ever renamed the block says
nothing rather than something wrong. A second window is named only as a fact with nothing to do
about it attached, the reading picked is the freshest rather than the fullest, and one whose lift
has already passed is dropped. It is advice and never a gate: nothing stops running because of it,
and when the window lifts the block is gone.

Two smaller things about being talked to. What a Leader says at the end of a turn goes back to
whoever spoke to it in that turn and to nobody else, so a closing line addressed to the person at
the page at the end of a worker's turn lands on the worker's panel, about somebody who never reads
it; the Leader's instructions now say so, and say to break in when the person has to know before they
are next asked. And on the page, a line that broke in drags the reader down to it — the one redraw
allowed to move somebody who had scrolled up to re-read, because a break-in drawn off-screen is the
one case no wording could have saved.

Cutting a release is a click. **Actions → Release → Run workflow → `main`** reads `VERSION`, forms
the tag, takes the section of this file under that version's heading and publishes the release with
it, refusing before anything is tagged when the version is not three numbers, when the tag is
already out, or when the notes say nothing about it. It is machinery of the repository rather than
of a workspace and nothing installed into an instance moved for it, with one visible consequence:
this file keeps every version's notes now instead of only the newest, because the release page
shows one section of it. Nothing a workspace runs changed for the test work here either, though ten
checks that a value came from somewhere are proved against a second source of it now — a check with
one fixture behind it is green whether the code reads the value or hard-codes it.

**One thing is yours to do after taking this version.** Both readings above arrive from the chat
whatever instructions the Leader is running, so they will turn up for a Leader hired before this update
that has been told nothing about them. Personas are not re-rendered, so either say what those two
blocks are yourself, or hand the Leader over once and let the session that replaces it read the new
instructions.

## 0.1.0

The first release. Nothing changed, because there is nothing before it.

An instance now knows which version it is on: `bin/ovai status` says so, and the version travels in
the payload with the code it names.

`bin/ovai update` takes a newer version from a release: it replaces what the toolkit ships — `bin/`,
`tools/`, `templates/` and `VERSION` — and touches nothing a workspace has accumulated. Desks,
personas, threads, panels, settings and everything the workspace has learned are left exactly as
they were. It refuses to run while the chat is answering, so stop the chat first.

An update does not re-render anybody's persona. A session hired before it goes on running the
instructions it was hired under; a session hired afterwards gets the new ones. That is why you are
reading this: nobody else here has been told, and working out what it means for them is yours.

The three commands a session used to be told to type are tools now. Saying something to another
session, asking who works here, and — if you lead — asking for the room are done with a tool and
proper arguments rather than a shell line. What that buys the people here is that a message
survives being sent: an apostrophe, a backtick or a line break in what somebody wrote used to end
the quoting or stop the run to be approved, and now the words arrive exactly as they were written.

A session that says something to another is held while that one answers, for up to half an hour.
Beyond that it is told the call timed out — while the session it asked carries on working, and its
answer stays in its own transcript where nobody is waiting for it.

The workspace grants less than it did: one rule per person for their own desk, and one for the
tools, where the three commands needed six between them. The commands themselves are unchanged and
are still there for you at a terminal.

A conversation nobody carries on for an hour is not carried on at all. The next message to a
session that has been quiet that long is answered by a new one at the same desk, which reads the
desk before it answers. This is not a setting and there is nothing to turn on: it happens because
resuming a conversation the model service has stopped holding costs the whole of it again, at
fourteen to twenty times an ordinary turn depending on how big the conversation has grown, and
nobody was choosing to pay that. The bigger the conversation, the worse it gets, which is why the
session that leads is the one this saves most on.

What it costs is what that session had worked out and never wrote down. The desk survives, the
panel survives, and everything else in that conversation is gone. Say so to the people here: the
personas now do, but only for sessions hired after this version, and a desk kept current as the
work moves is the whole of the protection. Nothing is asked of the session before its thread ends,
because asking would be exactly the expensive turn being avoided.

Nobody is exempt, including whoever leads. It holds the largest conversation in the workspace and
is the one this saves most on — and it is the one you would otherwise be most likely to catch out,
because a Leader's panel keeps moving while it overhears what is said elsewhere, and the conversation
behind that panel goes cold all the same.

You will see it three ways: the room says `cold` where it said `idle` for a session whose next
message starts a new conversation; the panel carries a line, before the question, saying where the
memory stops; and a session asking another through the `say` tool is told in the answer that it
came from a fresh head.

**Two things are yours to do after taking this version, because an update leaves a workspace as it
found it.** The permission rules are the workspace's own, so add `mcp__openovai` to
`.claude/settings.json`: without it the first tool a session reaches for stops and asks you to
allow it, on every message. And personas are not re-rendered, so everybody hired before the update
goes on typing the commands it knows — which still work, and whose rules you can drop once nobody is
running those instructions any more. Those same sessions have not been told that a conversation can
end without being asked to hand over, so tell them yourself, or hand them over once and let the
sessions that replace them read it.
