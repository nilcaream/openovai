# Voice input

The "Dictate" pill on the Leader's panel turns speech into text on this machine. The text lands in
the message box, where the person reads it, edits it and presses Enter as for anything typed, or
it is sent at once with Send (Enter while dictating). The speaker button on the Leader's head is
Speech, the Leader's answers read aloud, a feature of its own: each works with the other on or off.
See speech.md.

## Turning it on and off
- It is off until the person turns it on: the Dictation switch in the Voice group of the settings
  sheet (the gear on the Leader's head), or by asking the Leader, which sets the same setting,
  `voice.on` in `openovai.json`, with its `settings` tool. Off works the same two ways.
- While it is off, the switch's line says what turning it on means, before it is turned on: speech
  to text on this machine, the audio never leaves it, and the first click on Dictate installs it,
  about 2.1 GB on disk. When it is installed on this machine already, the line says so instead.
- While it is off the "Dictate" pill is still there, greyed, and a click on it does nothing; its
  hover says voice input is off and to ask the Leader to turn it on, or to switch Dictation on in
  the settings. Turning it off keeps the install on disk.
- The language is `voice.language`, English (`en`) unless the person asks for another. Any language
  Whisper knows works, by its code: `de`, `fr`, `pl`, `ja` and so on. The Leader sets it on request;
  while dictation is on, the switch's line names it, by its English name, and says to ask the
  Leader to change it.

## What the first click installs
- Speech is turned into text by faster-whisper with the Whisper large-v3-turbo model, running on
  the CPU. Nothing goes to a cloud service and no model is asked to rewrite the text.
- Turning the setting on installs nothing: the "Dictate" pill is no longer greyed, and the
  person's first click on it, or Tab in the Leader's box, starts the install, which the server
  does in the background. From that click until it is done the pill says which of four steps the
  install is at, and the percent of the last:
  - "Voice 1/4: runtime...": its own Python, CPython 3.13 from python-build-standalone, about
    30 MB to download, checked against the sha256 ovai ships. The machine's Python is never used,
    so none needs to be there.
  - "Voice 2/4: dependencies...": in that Python, exactly the packages
    `lib/voice/requirements.txt` pins, about 480 MB, from PyPI only, as prebuilt wheels: nothing
    is resolved and no package runs code while it installs. Every wheel is checked against the
    sha256 the file gives for it, and one that does not match stops the install.
  - "Voice 3/4: model files..." and "Voice 4/4: model 42%": the model, 1.6 GB, from one pinned
    revision on Hugging Face, its small files first. Every file is checked against the sha256 ovai
    ships before it is kept.
- Then the pill says "Dictate" again. When it is already installed on this machine, by any
  instance, there is no install step: the pill dictates at the first click.
- Where: `~/.local/share/openovai/voice/` (`$XDG_DATA_HOME/openovai/voice/` when that is set), beside
  ovai's own Node.js and Claude Code. Every instance on the machine shares it. The last install's
  log is `install.log` there.
- Its pinned packages are built for Linux on x86_64 and arm64. It needs `tar` to unpack its
  Python.
- When the install fails, the pill turns amber and says "Voice failed, click to retry", with the
  reason and the log's path in its hover. A click on the pill, or Tab in the Leader's box, tries
  again.

## Using it
- Click "Dictate", or press Tab in the Leader's box, and speak. The pill turns into "Listening...",
  and at its right four controls show while the dictation goes, each with a hover that says what
  it does and its key:
  - Abort (Esc): stops at once, whatever it is at. See the abort below.
  - Pause (Space): stops listening for a while. The pill says "Paused at 0:07", its clock held, and
    the control becomes Resume (Space), which listens again.
  - Stop (Tab): stops, and the text lands in the box for the person to read before sending it.
  - Send (Enter): stops, and the text is sent as soon as it lands. Pressed while the speech is
    still being turned into text, it marks the text to be sent as it lands, and the pill says
    "Sending...".
- These keys work on the whole page while a dictation goes, wherever the focus is: a scroll, a
  click on a control or into another box changes nothing. Space and Enter are the dictation's
  then, so a focused button never takes them as a click. A key held down acts once. Shift+Tab
  still moves the focus. Esc closes the settings sheet first when it is down. Whether Speech
  is on changes none of it: Stop never sends, Send always does.
- The four controls are there in every state of the dictation, always in the same places, so none
  moves under the mouse; one that does nothing then is greyed, never hidden. While the speech is
  turned into text only Abort and Send work; Pause and Stop are greyed, and Send too once it was
  asked for ("Sending..."), lit. Tab does nothing then, so a second Tab just after the one that stopped never moves the focus.
- With nothing dictated, Tab starts a dictation only in the Leader's box and only while voice
  input is on; anywhere else it moves the focus as always. The text appears at the cursor in a
  few seconds, however long the recording. A recording has no length limit.
- The microphone is not in the message box: the box keeps only the stop button of the
  Leader's turn.
- The speech is turned into text while the person goes on speaking: the recording is cut at a
  pause once it is 20 seconds long (at 30 seconds, without a pause, at its quietest moment), and
  each part is turned into text on its own, told the text of the parts before it so it reads as
  one. After Stop only the last part is left, and the parts' text lands in the box all at once.
- Pause cuts a part there and sends it at once, so it is turned into text during the pause.
  Nothing the microphone hears while paused is kept; the microphone stays open, so Resume needs
  no new ask. Resume starts a new part, and the 20 seconds count from there.
- While a dictation goes, the box is greyed and takes no typing; the text lands where the cursor
  was, and the cursor ends after it.
- While a dictation goes the Leader waits, as while the person types: what it says is kept off
  the panel and its next turn waits for their words. The settings are the typing ones, and they
  work differently here: the quiet after the last key, `typing.quiet` (10 seconds), never runs
  out while a dictation goes, so only `typing.cap` (30 seconds) ends the wait, and in a longer
  dictation the Leader's words show while the person still speaks. When it turns voice input on,
  the Leader offers to raise the cap; asked, it changes either at once (panels-and-team.md,
  "While you type or dictate").
- Abort (Esc) is for when the person does not want to wait, a busy CPU say: it stops at once,
  listening, paused or while the speech is turned into text. The speech process is stopped, so
  the work does not go on using the CPU; the text of the parts already done lands in the box,
  never sent, or nothing when none was; the pill says "Aborted" either way, and the box shows which;
  the audio since the last cut and the part being worked on are dropped, and the box takes
  typing again at once. The next recording loads the model again, a few seconds that pass while
  the person speaks. Stop and Tab never abort.
- The pill at the left of the Leader's pill row says "Dictate" at rest, greyed, never red, and
  says what is happening otherwise, short: "Listening... 0:07" in red
  with a running clock, its ground filling from the left as far as the voice is loud, empty in
  silence and full when loud, so the person sees the microphone hears them; the level is read in
  the page and goes nowhere, and with less motion asked for (the system's reduced motion) the fill
  steps instead of sliding. "Paused at 0:07" while paused, with no fill. Then "Transcribing..."
  ("Sending..." once Send or Enter asked for it), its ground filling from the left as the
  work left after Stop goes. The fill moves steadily at a speed guessed on the slow side, and it
  stops short of the end while work is left. When the text comes the rest is swept full in about
  a tenth of a second, and the text lands as the sweep ends. After, for a second at most, what came of it when no text did, in one
  or two words, with the reason in its hover: "Mic muted", "No speech", "Failed" (not turned into
  text), "No mic", "Aborted", "Kept" (Send asked for while the Leader's box takes no message, so
  the text waits there), "Other tab" (a dictation started in another tab took the voice). A click on the pill then starts the next
  dictation. Nothing in the pill or its controls blinks.
- While its controls show (Listening..., Paused at, Transcribing..., Sending...), the pill keeps one
  width, that of the longest it says then ("Listening... 10:00"), with the text centred in it, so
  its controls never move. Without them (at rest, voice input off, an
  install, the microphone being asked for, Speech's lines, what came of a dictation) it is as
  wide as its text.
- The pill and its controls are not in the Tab order and show no focus ring: a click on one puts
  the focus back in the Leader's box, and the keys above are the keyboard's way to them.
- A recording with no sound in it, as from a muted microphone, is not turned into text: Whisper
  makes up words for silence.
- Silence and noise inside a recording are cut out by a voice-activity filter before Whisper hears
  them.
- The browser asks once whether the page may use the microphone. Browsers allow a microphone only
  on a secure page, and the page's own address, `http://127.0.0.1:<port>` or
  `http://localhost:<port>`, is one. Through an SSH tunnel the microphone is the one at the
  browser, and the speech is turned into text on the machine ovai runs on.
- A line sent after dictating, edited or not, reaches the Leader marked as voice
  (`<user voice="true">`), so the Leader reads it as transcribed speech: it may hold sound-alike
  words.
- Whisper is given a glossary, built anew for each recording without any AI call: the team's names,
  the project directories and ovai's own words, then the unusual words (names, hyphenated or dotted
  words, words in backticks) of the last few lines on the Leader's panel, the desk titles and the
  Leader's status. It helps Whisper spell them. Whisper takes about 220 tokens of it, roughly 60
  such words; what does not fit is left out, the oldest lines first. From the second part of a
  recording on, the last words of the parts before it (up to 96 tokens) take their room first.

## What it costs
- Measured on an 8-core laptop CPU (i7-11850H): about 4 s of waiting after 15 s of speech, with
  most cores busy meanwhile, and about 2.6 GB of memory while the model is loaded.
- A longer dictation is mostly turned into text while it is spoken, so the wait after Stop stays
  about the same. On the same laptop: 3.5 s after 90 s of speech and 3.5–6.9 s after 3 minutes;
  in one piece the same recordings took 18–22 s and 45–114 s, the more the busier the machine.
  Meanwhile the speech process works on each part as it is cut, with the cores busy in bursts.
- The model is loaded at the first click, while the person speaks, and unloaded after 10 minutes
  with no recording.

## Removing it
- Turning it off stops the speech process and leaves the install where it is, so turning it on
  again is instant. To free the space, turn it off and delete `~/.local/share/openovai/voice/`.
- An update that changes what voice input installs installs it anew beside the old one. A server
  start removes the old install once no instance of the user uses it any more ("Old runtimes" in
  setup-and-update.md).

## What it does not do
- No Dictate pill on a Worker's panel: dictation is for the Leader.
- No clean-up of the text by a model: what Whisper heard is what lands in the box.
- No dictation on a page reached over plain http by another name than 127.0.0.1 or localhost,
  which the browser refuses a microphone and ovai's server does not answer anyway.
