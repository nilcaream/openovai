# Text to speech for voice mode: one process, started by the ovai server with the Python of the
# speech environment (lib/chat/speech.mjs), that loads Kokoro-82M once and then answers one request
# per line on stdin with one answer per line on stdout, in order, until stdin closes.
#
#   python tts.py <model directory> <voice>
#   in:  {"text": "One sentence.", "voice": "bf_emma"}   (voice optional: the one it was started with)
#   out: {"ready": true} once, when the model is loaded; then per request
#        {"pcm": "<base64 of 16-bit little-endian mono samples>", "rate": 24000} or {"error": "..."}
#
# It opens no port and reads no file but the model and its voices: the text comes in on the pipe and
# the samples go out on it, and nothing is written to disk.

import base64
import json
import os
import sys

import numpy
from kokoro_onnx import Kokoro

MODEL = "kokoro-v1.0.onnx"
VOICES = "voices-v1.0.bin"


def say(answer):
    sys.stdout.write(json.dumps(answer) + "\n")
    sys.stdout.flush()


def main():
    if len(sys.argv) != 3:
        say({"error": "tts.py takes the model directory and the voice"})
        return 2
    where, voice = sys.argv[1], sys.argv[2]
    model = Kokoro(os.path.join(where, MODEL), os.path.join(where, VOICES))
    if voice not in model.get_voices():
        say({"error": f"there is no voice {voice} in {VOICES}"})
        return 2
    voices = set(model.get_voices())
    say({"ready": True})
    for line in sys.stdin:
        try:
            asked = json.loads(line)
            text, speaker = asked["text"], asked.get("voice", voice)
            if speaker not in voices:
                raise ValueError(f"there is no voice {speaker} in {VOICES}")
            # A British voice (its name starts with b) is said with British English phonemes.
            lang = "en-gb" if speaker.startswith("b") else "en-us"
            samples, rate = model.create(text, voice=speaker, speed=1.0, lang=lang)
            pcm = (numpy.clip(numpy.asarray(samples, dtype=numpy.float32), -1.0, 1.0) * 32767).astype("<i2")
            say({"pcm": base64.b64encode(pcm.tobytes()).decode("ascii"), "rate": int(rate)})
        except Exception as error:  # one bad request is answered, and the next one is read
            say({"error": f"{type(error).__name__}: {error}"})
    return 0


if __name__ == "__main__":
    sys.exit(main())
