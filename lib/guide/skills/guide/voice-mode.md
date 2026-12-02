# Voice mode

Voice mode is a conversation by voice with the Leader. The Leader's answers carry short spoken
summaries that the page reads aloud. Voice mode only reads aloud: a dictation is sent with Send
(Enter while dictating) and kept in the box with Stop (Tab), whether voice mode is on or off
(voice-input.md). The speech is made on this machine; nothing goes to a cloud service.

## Turning it on and off
- It needs voice input on (`voice.on`, see voice-input.md). Two controls switch it, the same
  setting: the speaker button on the Leader's head, before the gear, and the Voice mode switch in
  the Voice group of the settings sheet the gear opens. While voice input is off the speaker button
  is not on the head, and the sheet's switch is greyed, its line saying it needs dictation.
- A click on either turns voice mode on; another turns it off. The speaker button shows a speaker
  while it is on and a crossed-out speaker while it is off. The setting is `voice.speak` in
  `openovai.json`, and the Leader can set it on request too. Turning voice input off takes voice
  mode with it; on again, voice mode is as it was.
- Turning it off stops what is being said, and the Leader writes no more spoken summaries.

## The voice
- Under the Voice mode switch, while it is on, the voice it speaks in is picked from Kokoro's 28
  English voices: two toggles, US or UK and female or male, and under them the voice's name between
  a step back and a step on through the voices of that pair. A toggle goes to its pair's first
  voice. Each change says a short sample in the new voice at once, once voice mode is ready, and a
  click on the name says it again.
- The voice is set for every tab and kept as `voice.speakVoice` in `openovai.json`, `af_heart`
  unless picked. The next sentence said is in the new voice; no new install is needed.
- The samples are kept on disk, inside the install in a `samples-…` directory named for the sample's
  words, shared by every instance on the machine: all 28 are about 3 MB. Once voice mode is on and
  ready, the server makes the ones not there yet in the background, one at a time through the same
  speech process, about 15 seconds for all 28. A sentence of the Leader's waits at most for the one
  sample being made. A voice picked meanwhile is made next, in about half a second, and a voice
  already on disk plays at once. After a restart it goes on with the ones still missing. A new model
  or new sample words make new ones.

## What the first click installs
- The voice is Kokoro-82M, English only, run by kokoro-onnx on the CPU; all 28 of its English
  voices come in one install.
- The first time it is turned on the server installs it in the background, in about a minute: about
  440 MB to download and 620 MB on disk. That is its own Python (the same CPython 3.13 as voice
  input, about 30 MB to download), about 55 MB of packages that
  `lib/voice/speech-requirements.txt` pins, each wheel checked against its sha256, and the model and
  its voices, about 350 MB from one release of kokoro-onnx, each file checked against the sha256
  ovai ships.
- Meanwhile the voice pill says which of four steps it is at, "Speech 1/4: runtime..." to "Speech
  4/4: model 42%". When it fails the pill says "Speech failed, click to retry", with the reason in
  its hover; a click on it tries again.
- Where: `~/.local/share/openovai/voice/kokoro-…/` (`$XDG_DATA_HOME/openovai/voice/` when that is
  set), beside voice input's install, shared by every instance on the machine. The last install's
  log is `speech-install.log` there. A second instance turning it on installs nothing.
- Its pinned packages are built for Linux (x86_64 and arm64) and for a Mac with Apple silicon.
  There is no build for an Intel Mac, where the pill says "No voice mode here".
- Two of its packages, phonemizer and espeak-ng (in espeakng-loader), are GPL software. They are
  installed from PyPI on this machine when voice mode is first turned on; ovai does not ship them.

## Using it
- In voice mode the Leader's answer meant for the person carries a spoken summary: one to four
  short sentences, what happened and what it needs, any question included. The Leader sends it with
  `tell_user`, beside the text: the page reads it aloud and never shows it, and the text is on the
  panel as always. A message the Leader sends on its way carries one only for a question or a
  result, so one turn can bring several, each played after the one before; where the work stands
  is only read, never said.
- A spoken summary never comes alone: every row that has one has words to read. A turn in voice
  mode that put words on the panel and said none of them aloud is told so by the server, and the
  Leader then sends what the person should hear of it.
- A row with a spoken summary has a speaker button beside its name, a toggle: a click plays the
  summary again, cutting off whatever is being said and dropping the summaries waiting. While a
  row's summary is said, its button shows a stop square, and a click on it stops it.
- A summary is said sentence by sentence, and the pill says "Speaking..." meanwhile. Esc skips the
  summary being said; a second Esc within two seconds, or a click on the pill, stops every summary
  waiting.
- A browser lets a page make a sound only once the person has clicked it or pressed a key in it.
  A page that opened or reloaded by itself, as it does after an update, holds its sound back
  until then: the person's first click or key anywhere on the page lets it. A summary that comes
  meanwhile waits, and the pill says "Click to hear", never "Speaking..."; the summary is said at
  that first click or key.
- A summary said after a quiet spell is played through a fresh audio output, so a sound output
  that went dead while the machine slept or the screen switched to another login is not reused.
  If the pill says "Speaking..." and nothing is heard, reload the page, click once and replay the
  row; if it is still silent and other tabs are silent too, restart the browser.
- Starting a dictation stops what is being said, so the speaker never reaches the microphone.
- The Leader never talks over the person: while they dictate, a pause included, and while the
  words are turned into text, a summary that arrives is not played. Its speaker glyph stays lit ("Not
  played: you were speaking"), and a click plays it. A summary cut off by starting a dictation,
  and any waiting behind it, are unheard too.
- The person's next line to the Leader says how many summaries went unheard (`unheard="2"` on
  the line), and the Leader's next answer covers them and the new words in one, as things stand
  now. A replay of the newest unheard summary hears them all; of an older one, only that one.
  Voice mode off forgets them.
- While a dictation goes, a turn about to begin waits for the person's words, as it does while
  they type (`typing.quiet`, `typing.cap`).
- One tab plays: the last one to start a dictation, or the first one open when voice mode came on.
  Other tabs on the same instance stay silent.

## What it costs
- Measured on an 8-core laptop CPU (i7-11850H): the first sentence 1.2–1.5 s after the answer
  arrives, while the speech process starts; each next one is made while the one before is said,
  about 0.4 s each.
- The speech process stops after 10 minutes with nothing to say, and starts again with the next
  summary.

## Removing it
- Turning it off leaves the install, and the samples in it, where they are. To free the space, turn
  it off and delete the `kokoro-…` directory under `~/.local/share/openovai/voice/`.
- An update that changes what voice mode installs installs it anew beside the old one, and a
  server start removes the old one once no instance uses it ("Old runtimes" in setup-and-update.md).

## What it does not do
- No language but English, and no voice but Kokoro's 28 English ones.
- No spoken summaries for Workers: voice mode is for the Leader's panel.
- No reading aloud of a whole answer: only its spoken summaries.
