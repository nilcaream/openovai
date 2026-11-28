# Voice mode

Voice mode is a conversation by voice with the Leader. Each answer of the Leader's ends in a short
spoken summary that the page reads aloud, and a dictation is sent as soon as it stops. The speech
is made on this machine; nothing goes to a cloud service.

## Turning it on and off
- It needs voice input on (`voice.on`, see voice-input.md). The speaker button sits beside the
  microphone in the Leader's box. While voice input is off it is greyed, and its hover says to ask
  the Leader to turn voice input on.
- A click on the speaker button turns voice mode on, and lights it; another click turns it off. The
  setting is `voice.speak` in `openovai.json`, and the Leader can set it on request too.
- Turning it off stops what is being said, and the Leader writes no more spoken summaries.

## What the first click installs
- The voice is Kokoro-82M with its `af_heart` voice, English only, run by kokoro-onnx on the CPU.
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
- It runs on Linux (x86_64 and arm64) and on a Mac with Apple silicon. On an Intel Mac the pill
  says "No voice mode here".
- Two of its packages, phonemizer and espeak-ng (in espeakng-loader), are GPL software. They are
  installed from PyPI on this machine when voice mode is first turned on; ovai does not ship them.

## Using it
- In voice mode the Leader ends each answer meant for the person with a spoken summary: one to four
  short sentences, what happened and what it needs, any question included. The page reads it aloud
  and never shows it; the rest of the answer is on the panel as always.
- A row with a spoken summary has a small speaker glyph beside its name: a click plays it again.
- A summary is said sentence by sentence, and the pill says "Speaking…" meanwhile. Esc skips the
  summary being said; a second Esc within two seconds, or a click on the pill, stops every summary
  waiting.
- Starting a dictation stops what is being said, so the speaker never reaches the microphone.
- A dictation is sent when it stops: the text shows in the box for one second ("Sending…") and goes.
  Esc, or any key in the box, keeps it there unsent, to edit and send with Enter.
- One tab plays: the last one to start a dictation, or the first one open when voice mode came on.
  Other tabs on the same instance stay silent.

## What it costs
- Measured on an 8-core laptop CPU (i7-11850H): the first sentence 1.2–1.5 s after the answer
  arrives, while the speech process starts; each next one is made while the one before is said,
  about 0.4 s each.
- The speech process stops after 10 minutes with nothing to say, and starts again with the next
  summary.

## Removing it
- Turning it off leaves the install where it is. To free the space, turn it off and delete the
  `kokoro-…` directory under `~/.local/share/openovai/voice/`.
- An update that changes what voice mode installs installs it anew beside the old one, and a
  server start removes the old one once no instance uses it ("Old runtimes" in setup-and-update.md).

## What it does not do
- No language but English, and no voice but `af_heart`.
- No spoken summaries for Workers: voice mode is for the Leader's panel.
- No reading aloud of a whole answer: only its spoken summary.
