// Speech on the Leader's panel, the Leader speaking to the User: each answer the Leader gives the
// User carries a short spoken part, which is turned into speech on this machine and played by the
// page. It is independent of Dictation, the User speaking to the Leader (voice.mjs).
//
// The User turns it on and off with the speaker button on the Leader's head, which writes
// `voice.speak` in openovai.json (a page POST), so every tab and a restart agree. While it is on,
// every frame the Leader is written carries `speak="true"`, the Leader's `tell_user` carries a
// `spoken` part, which is the row's `spoken` field (session.mjs), and the page plays it as the row
// lands. The first time it is on and the engine is not on the machine, the server's tick installs
// it, once, into the XDG data directory beside voice input's install, the same way
// (voice.installPinned): the pinned Python, exactly the wheels lib/voice/speech-requirements.txt
// pins with their sha256, and Kokoro-82M's model and voices from one GitHub release, each kept only
// when its sha256 is the one below.
//
// Once installed, a row's spoken part is made whenever the page asks for it, whether Speech is on
// or off: a row's speaker glyph plays it on a click. Off only stops what plays by itself.
//
// Speech is made by one Python process, lib/voice/tts.py, started on the first sentence asked for
// and stopped after IDLE_STOP of none, or when Speech is turned off. The page asks for a summary
// one sentence at a time (`GET /speech/<seat>/<row>/<n>`): the sentence asked for is made, and the next one after it, so
// the next is ready when the first ends and a summary skipped costs one sentence more at most. The
// samples are held in memory as WAV and nowhere else, for the last HELD summaries.
//
// One tab plays what lands: the one that last turned Speech on, dictated or claimed it when none
// had it. A glyph plays in the tab it was clicked in.

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataDirectory } from "../runtime.mjs";
import { publish } from "./events.mjs";
import { log } from "./log.mjs";
import { PYTHON, installPinned, pythonArchive, pythonCommand, untar } from "./voice.mjs";

const PAYLOAD = path.join(import.meta.dirname, "..", "voice");
export const SPEECH_REQUIREMENTS = path.join(PAYLOAD, "speech-requirements.txt");
export const TTS = path.join(PAYLOAD, "tts.py");

// The model: Kokoro-82M v1.0 as ONNX, full precision (the int8 one is three times slower on a CPU),
// and its voices, from one release of kokoro-onnx, every file with its sha256.
export const SPEECH_MODEL = Object.freeze({
  release: "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1",
  files: Object.freeze({
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
    "kokoro-v1.0.onnx": "beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a",
  }),
  weights: "kokoro-v1.0.onnx",
  size: "350 MB",
});

// The voices the summaries may be said in: every English voice in the voices file above, as the
// page's settings sheet steps through them (the setting `voice.speakVoice`). The name says the
// voice: a American, b British (said with British English phonemes, tts.py); f female, m male.
// The default is af_heart, American English, female.
export const VOICES = Object.freeze([
  "af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river", "af_sarah", "af_sky",
  "am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "am_santa",
  "bf_alice", "bf_emma", "bf_isabella", "bf_lily",
  "bm_daniel", "bm_fable", "bm_george", "bm_lewis",
]);
export const VOICE = "af_heart";

// What a voice says when it is picked, so the User hears it at once.
export const SAMPLE = "Hello, this is how I will sound.";

// The platforms it runs on: those voice input's Python has a build for, less an Intel Mac, which
// onnxruntime has no wheel for.
export const PLATFORMS = Object.freeze(["linux-x64", "linux-arm64", "darwin-arm64"]);

export const SPEECH_PINS = crypto.createHash("sha256").update(fs.readFileSync(SPEECH_REQUIREMENTS)).digest("hex").slice(0, 8);
export const SPEECH_KEY = `kokoro-${SPEECH_PINS}-cpython-${PYTHON.version}-v1.0-${SPEECH_MODEL.files[SPEECH_MODEL.weights].slice(0, 8)}`;

// How long the speech process is kept after its last sentence, in milliseconds.
export const IDLE_STOP = 10 * 60_000;

// How many summaries' sentences are held, the newest kept.
export const HELD = 8;

export function home(env = process.env) {
  return path.join(dataDirectory(env), "voice", SPEECH_KEY);
}

export function isInstalled(env = process.env) {
  return fs.existsSync(path.join(home(env), "installed"));
}

// Each voice's SAMPLE, kept as a WAV inside the install, so a new model is a new install with
// samples of its own, and a directory per text, so a new sample text makes them anew. Every
// instance on the machine shares them, as it shares the install.
export function sampleFile(id, env = process.env) {
  return path.join(home(env), `samples-${crypto.createHash("sha256").update(SAMPLE).digest("hex").slice(0, 8)}`, `${id}.wav`);
}

// ----------------------------------------------------------------------------------------- words

// The sentences of a summary, as said: the marks of Markdown taken out, a sentence cut where a
// full stop, a question or an exclamation mark ends it, and none empty.
export function sentences(text) {
  const plain = String(text ?? "")
    .replace(/[`*_#>|~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain === "" ? [] : plain.split(/(?<=[.!?…])\s+/).filter((one) => /[\p{L}\p{N}]/u.test(one));
}

// 16-bit mono samples at `rate`, as a WAV file.
export function wav(pcm, rate) {
  const head = Buffer.alloc(44);
  head.write("RIFF", 0, "ascii");
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write("WAVE", 8, "ascii");
  head.write("fmt ", 12, "ascii");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36, "ascii");
  head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}

// ------------------------------------------------------------------------------------------ state

// What the page is told: whether it is on, then uninstalled, installing (with what it is at),
// ready, failed (with why), or unsupported on this machine; which tab plays; the voice; and whether
// the engine is on the machine (`installed`), on or off, so a glyph knows it can play.
let shown = { on: false, state: "off", detail: "", tab: null, installed: false, voice: VOICE };
let installing = null;
let failed = null;
let worker = null;
let wanted = false;
let present = false;
let voice = VOICE;
// The samples to make, one queue: the voices waiting, in order, and each one's promise of its WAV.
// `going` is true while one is being made; `started` once Speech, on and ready, has queued every
// voice for the background fill, until it is turned off.
const samples = { queue: [], jobs: new Map(), going: false, started: false };
// The summaries asked for, by `<seat>/<row>`, oldest first: each its sentences and what is made
// of them.
const held = new Map();

export function reset() {
  stopWorker();
  held.clear();
  shown = { on: false, state: "off", detail: "", tab: null, installed: false, voice: VOICE };
  installing = null;
  failed = null;
  wanted = false;
  present = false;
  voice = VOICE;
  dropSamples("Speech is off");
  samples.started = false;
}

export function state() {
  return shown;
}

function show(said) {
  const next = { ...said, installed: present, voice };
  if (JSON.stringify(next) !== JSON.stringify(shown)) {
    shown = next;
    publish("speech", next);
  }
}

// Called on every tick with the settings. Turned on with no engine on the machine, it installs
// one, once: the switch is the User's click. One that failed waits for the User's retry (retry).
// Another voice drops what was made in the old one; the process keeps its model, and each
// sentence names its voice. Turning it off stops the process and what it holds, once: a glyph
// clicked while it is off starts it again, and a tick after that leaves it be.
export function sync({ on, speaks = VOICE, env = process.env, platform = `${process.platform}-${process.arch}`, install = installSpeech }) {
  const was = wanted;
  wanted = on;
  present = isInstalled(env);
  if (speaks !== voice) {
    held.clear();
    voice = speaks;
  }
  const tab = shown.tab;
  if (!on) {
    if (was) {
      stopWorker();
      held.clear();
      dropSamples("Speech is off");
      samples.started = false;
    }
    show({ on: false, state: "off", detail: "", tab: null });
    return;
  }
  if (installing !== null) {
    show({ on: true, state: "installing", detail: installing, tab });
    return;
  }
  if (present) {
    failed = null;
    show({ on: true, state: "ready", detail: "", tab });
    return;
  }
  if (!PLATFORMS.includes(platform)) {
    show({ on: true, state: "unsupported", detail: `Speech runs on ${PLATFORMS.join(", ")}, and this machine is ${platform}`, tab });
    return;
  }
  if (failed !== null) {
    show({ on: true, state: "failed", detail: failed, tab });
    return;
  }
  installing = step(1);
  show({ on: true, state: "installing", detail: installing, tab });
  install({
    env,
    at: (what) => {
      installing = what;
      if (wanted) show({ ...shown, detail: what });
    },
  })
    .then(() => {
      installing = null;
      present = true;
      log("voice", null, null, `speech installed in ${home(env)}`);
      show(wanted ? { on: true, state: "ready", detail: "", tab: shown.tab } : shown);
    })
    .catch((error) => {
      installing = null;
      failed = error.message;
      log("voice", null, null, `speech install failed: ${error.message}`);
      if (wanted) show({ on: true, state: "failed", detail: failed, tab: shown.tab });
    });
}

// The User's retry of an install that failed: the next sync starts it again.
export function retry() {
  failed = null;
}

// The tab that plays: `tab` is a page's own id, or null when the tab that had it left.
export function claim(tab) {
  show({ ...shown, tab });
}

export function left(tab) {
  if (shown.tab === tab) show({ ...shown, tab: null });
}

// ---------------------------------------------------------------------------------------- install

export const STEPS = Object.freeze(["runtime", "dependencies", "voices", "model"]);

export function step(number, percent = -1) {
  return `Speech ${number}/${STEPS.length}: ${STEPS[number - 1]}${percent >= 0 ? ` ${percent}%` : "..."}`;
}

export function installSpeech({ env = process.env, at = () => {}, platform = `${process.platform}-${process.arch}`, run, unpack = untar, get, python = pythonArchive(platform), files = SPEECH_MODEL.files } = {}) {
  return installPinned({
    what: "Speech",
    env,
    at,
    platform,
    run,
    unpack,
    get,
    python,
    key: SPEECH_KEY,
    target: home(env),
    requirements: SPEECH_REQUIREMENTS,
    files: Object.entries(files).map(([name, sum]) => ({ name, sum, url: `${SPEECH_MODEL.release}/${name}`, weights: name === SPEECH_MODEL.weights })),
    step,
    logName: "speech-install.log",
  });
}

// ------------------------------------------------------------------------------------ the process

function startWorker(env, spawner) {
  const where = home(env);
  const child = spawner(pythonCommand(where), ["-I", TTS, path.join(where, "model"), voice], { stdio: ["pipe", "pipe", "pipe"] });
  const own = { child, waiting: [], ready: null, timer: null, said: "", chain: Promise.resolve() };
  own.ready = new Promise((resolve, reject) => {
    own.waiting.push({ resolve, reject });
  });
  let buffered = "";
  child.stdout.on("data", (chunk) => {
    buffered += chunk;
    let end;
    while ((end = buffered.indexOf("\n")) >= 0) {
      const line = buffered.slice(0, end);
      buffered = buffered.slice(end + 1);
      let said;
      try {
        said = JSON.parse(line);
      } catch {
        own.waiting.shift()?.reject(new Error(`the speech process said something that is not JSON: ${line.slice(0, 200)}`));
        continue;
      }
      own.waiting.shift()?.resolve(said);
    }
  });
  child.stderr.on("data", (chunk) => {
    own.said = `${own.said}${chunk}`.slice(-2000);
  });
  const gone = (why) => {
    for (const next of own.waiting.splice(0)) next.reject(new Error(why));
    if (worker === own) {
      clearTimeout(own.timer);
      worker = null;
    }
  };
  child.on("error", (error) => gone(`the speech process could not start: ${error.message}`));
  child.on("exit", (code, signal) => {
    const last = own.said.trim().split("\n").slice(-1)[0] ?? "";
    gone(`the speech process ended (${signal ?? code})${last === "" ? "" : `: ${last}`}`);
  });
  child.stdin.on("error", () => {});
  own.ready.catch(() => {});
  return own;
}

function stopWorker() {
  if (worker !== null) {
    clearTimeout(worker.timer);
    worker.child.kill();
    worker = null;
  }
}

export function stop() {
  stopWorker();
}

function idleLater(own) {
  clearTimeout(own.timer);
  own.timer = setTimeout(() => {
    if (worker === own) stopWorker();
  }, IDLE_STOP);
  own.timer.unref?.();
}

// One sentence as a WAV in the voice set when it is asked for, made by the process, one sentence
// at a time in the order asked.
function made(text, env, spawner, said = voice) {
  if (worker === null) worker = startWorker(env, spawner);
  const own = worker;
  idleLater(own);
  const turn = own.chain.then(async () => {
    const ready = await own.ready;
    if (ready.ready !== true) {
      if (worker === own) stopWorker();
      throw new Error(ready.error ?? "the speech process did not load its model");
    }
    const answer = await new Promise((resolve, reject) => {
      own.waiting.push({ resolve, reject });
      own.child.stdin.write(`${JSON.stringify({ text, voice: said })}\n`);
    });
    idleLater(own);
    if (typeof answer.pcm !== "string") throw new Error(answer.error ?? "the speech process gave no samples");
    return wav(Buffer.from(answer.pcm, "base64"), answer.rate);
  });
  own.chain = turn.catch(() => {});
  return turn;
}

// ------------------------------------------------------------------------------------- summaries

// Why the samples, the voice picker's, are refused now, null when they are not: they are Speech's
// while it is on and ready.
export function refusal() {
  if (shown.state === "ready") return null;
  return shown.on ? `Speech is not ready: ${shown.state}` : "Speech is off";
}

// Why a row's spoken part is refused now, null when it is not: only while the engine is not on the
// machine. Whether Speech is on does not matter, so a row's speaker glyph plays whenever it is
// clicked, once Speech was installed.
export function spokenRefusal() {
  if (present) return null;
  return shown.on ? `Speech is not ready: ${shown.state}` : "Speech is not installed on this machine: turn Speech on once to install it";
}

// Sentence `n`, from 0, of the summary `text` said in row `row` of `seat`, as a WAV; null past its
// last sentence. The sentence after it is started too.
export async function sentence({ seat, row, n, text, env = process.env, spawner = spawn }) {
  if (spokenRefusal() !== null) throw new Error(spokenRefusal());
  const key = `${seat}/${row}`;
  let summary = held.get(key);
  if (summary === undefined || summary.text !== text) {
    summary = { text, parts: sentences(text).map((said) => ({ said, wav: null })) };
    held.delete(key);
    held.set(key, summary);
    while (held.size > HELD) held.delete(held.keys().next().value);
  }
  if (!Number.isInteger(n) || n < 0 || n >= summary.parts.length) return null;
  for (const at of [n, n + 1]) {
    const part = summary.parts[at];
    if (part !== undefined && part.wav === null) {
      part.wav = made(part.said, env, spawner);
      part.wav.catch(() => {
        if (summary.parts[at] === part) part.wav = null;
      });
    }
  }
  return summary.parts[n].wav;
}

// --------------------------------------------------------------------------------------- samples

// SAMPLE in the voice now set, as a WAV: what the page plays when a voice is picked. From disk at
// once when it is there, never behind the sample being made; otherwise it goes to the front of the
// samples' queue and comes when it is made.
export async function sample({ env = process.env, spawner = spawn } = {}) {
  if (refusal() !== null) throw new Error(refusal());
  try {
    return fs.readFileSync(sampleFile(voice, env));
  } catch {
    return sampleOf(voice, { first: true, env, spawner });
  }
}

// Once Speech is on and ready, every voice's sample not on disk yet is queued, to be made in
// the background through the same process, one at a time: a sentence asked for meanwhile waits at
// most for the one sample being made. A restart starts it again, and it skips what is on disk.
export function fill({ env = process.env, spawner = spawn } = {}) {
  if (samples.started || refusal() !== null) return;
  samples.started = true;
  for (const id of VOICES) {
    if (!fs.existsSync(sampleFile(id, env))) sampleOf(id, { first: false, env, spawner }).catch(() => {});
  }
}

// One voice's sample: a new job at the front of the queue when `first` and at its back otherwise,
// or the job there is for it already, moved to the front when `first`; the one being made is
// waited for.
function sampleOf(id, { first, env, spawner }) {
  let job = samples.jobs.get(id);
  if (job === undefined) {
    job = { id, env, spawner };
    job.wav = new Promise((resolve, reject) => Object.assign(job, { resolve, reject }));
    samples.jobs.set(id, job);
    if (first) samples.queue.unshift(job);
    else samples.queue.push(job);
  } else if (first && samples.queue.indexOf(job) > 0) {
    samples.queue.splice(samples.queue.indexOf(job), 1);
    samples.queue.unshift(job);
  }
  makeSamples();
  return job.wav;
}

// The queue, worked through one job at a time: each looks on disk first and makes only a sample
// that is not there, written whole under another name and then renamed, so a reader in another
// instance never sees half of one.
async function makeSamples() {
  if (samples.going) return;
  samples.going = true;
  try {
    while (samples.queue.length > 0) {
      const job = samples.queue.shift();
      try {
        const file = sampleFile(job.id, job.env);
        let wav;
        try {
          wav = fs.readFileSync(file);
        } catch {
          if (refusal() !== null) throw new Error(refusal());
          wav = await made(SAMPLE, job.env, job.spawner, job.id);
          fs.mkdirSync(path.dirname(file), { recursive: true });
          const part = `${file}.${process.pid}.part`;
          fs.writeFileSync(part, wav);
          fs.renameSync(part, file);
        }
        job.resolve(wav);
      } catch (error) {
        job.reject(error);
      }
      if (samples.jobs.get(job.id) === job) samples.jobs.delete(job.id);
    }
  } finally {
    samples.going = false;
  }
}

// Speech off: the samples waiting are not made.
function dropSamples(why) {
  for (const job of samples.queue.splice(0)) {
    samples.jobs.delete(job.id);
    job.reject(new Error(why));
  }
}
