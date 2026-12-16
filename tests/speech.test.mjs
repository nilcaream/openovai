// Voice mode's speech (lib/chat/speech.mjs): the sentences of a summary, the WAV they are played
// as, the setting's states and install, and the speech process, with stand-ins for the install
// and the Python process. The real engine is never run here.

import assert from "node:assert/strict";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, it } from "node:test";

import { subscribe } from "../lib/chat/events.mjs";
import * as speech from "../lib/chat/speech.mjs";
import { remove, scratch } from "./helpers.mjs";

const data = scratch("speech");
const env = { ...process.env, XDG_DATA_HOME: data };
const sha = (text) => crypto.createHash("sha256").update(text).digest("hex");

afterEach(() => {
  speech.reset();
  remove(data);
});

function installed() {
  fs.mkdirSync(speech.home(env), { recursive: true });
  fs.writeFileSync(path.join(speech.home(env), "installed"), "{}\n");
}

// A stand-in for tts.py: says ready, then answers each sentence with two samples of its length.
function standIn({ ready = { ready: true } } = {}) {
  const started = [];
  const asked = [];
  const voices = [];
  const spawner = (command, args) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => child.emit("exit", null, "SIGTERM");
    started.push({ command, args });
    if (ready !== null) setImmediate(() => child.stdout.write(`${JSON.stringify(ready)}\n`));
    let buffered = "";
    child.stdin.on("data", (chunk) => {
      buffered += chunk;
      let end;
      while ((end = buffered.indexOf("\n")) >= 0) {
        const { text, voice } = JSON.parse(buffered.slice(0, end));
        buffered = buffered.slice(end + 1);
        asked.push(text);
        voices.push(voice);
        const pcm = Buffer.alloc(4);
        pcm.writeInt16LE(text.length, 0);
        child.stdout.write(`${JSON.stringify({ pcm: pcm.toString("base64"), rate: 24000 })}\n`);
      }
    });
    return child;
  };
  return { spawner, started, asked, voices };
}

describe("a summary's sentences", () => {
  it("cuts at a full stop, a question or an exclamation mark, takes Markdown's marks out, and keeps none without a word", () => {
    assert.deepEqual(speech.sentences("Two **tests** fail on `main`.  Shall I fix them?\nYes! ... —"), ["Two tests fail on main.", "Shall I fix them?", "Yes!"]);
    assert.deepEqual(speech.sentences(""), []);
    assert.deepEqual(speech.sentences(null), []);
  });

  it("is played as a 16-bit mono WAV at the rate it was made at", () => {
    const made = speech.wav(Buffer.from([1, 0, 2, 0]), 24000);
    assert.equal(made.length, 48);
    assert.equal(made.toString("ascii", 0, 4), "RIFF");
    assert.equal(made.readUInt32LE(4), 40);
    assert.equal(made.toString("ascii", 8, 16), "WAVEfmt ");
    assert.deepEqual([made.readUInt16LE(20), made.readUInt16LE(22), made.readUInt32LE(24), made.readUInt32LE(28), made.readUInt16LE(32), made.readUInt16LE(34)], [1, 1, 24000, 48000, 2, 16]);
    assert.equal(made.toString("ascii", 36, 40), "data");
    assert.equal(made.readUInt32LE(40), 4);
  });
});

describe("the setting", () => {
  it("is off until turned on, and ready at once with the engine on the machine", () => {
    const told = [];
    const unsubscribe = subscribe((event) => event.name === "speech" && told.push(event.data));
    speech.sync({ on: false, env });
    assert.deepEqual(speech.state(), { on: false, state: "off", detail: "", tab: null, installed: false, voice: "af_heart" });
    installed();
    speech.sync({ on: true, env, install: async () => assert.fail("nothing to install") });
    assert.deepEqual(speech.state(), { on: true, state: "ready", detail: "", tab: null, installed: true, voice: "af_heart" });
    unsubscribe();
    assert.deepEqual(told, [{ on: true, state: "ready", detail: "", tab: null, installed: true, voice: "af_heart" }], "the page is told each change once");
  });

  // Off, the page is told whether the engine is on the machine, so the speaker button and the
  // sheet's switch say whether the first switch-on installs it, and how big.
  it("says, while off, whether the engine is on the machine", () => {
    speech.sync({ on: false, env });
    assert.equal(speech.state().installed, false);
    installed();
    speech.sync({ on: false, env });
    assert.deepEqual(speech.state(), { on: false, state: "off", detail: "", tab: null, installed: true, voice: "af_heart" });
  });

  it("installs on its first switch-on, saying each step, and waits for the User's retry after a failure", async () => {
    let installs = 0;
    let fail = true;
    const install = async ({ at }) => {
      installs += 1;
      at("Speech 3/4: voices...");
      if (fail) throw new Error("no network");
      installed();
    };
    speech.sync({ on: true, env, platform: "linux-x64", install });
    assert.deepEqual(speech.state(), { on: true, state: "installing", detail: "Speech 3/4: voices...", tab: null, installed: false, voice: "af_heart" });
    speech.sync({ on: true, env, platform: "linux-x64", install });
    await new Promise(setImmediate);
    assert.deepEqual(speech.state(), { on: true, state: "failed", detail: "no network", tab: null, installed: false, voice: "af_heart" });
    speech.sync({ on: true, env, platform: "linux-x64", install });
    assert.equal(installs, 1, "a failed install is not tried again by the tick");
    fail = false;
    speech.retry();
    speech.sync({ on: true, env, platform: "linux-x64", install });
    await new Promise(setImmediate);
    assert.equal(installs, 2);
    assert.equal(speech.state().state, "ready");
    assert.equal(speech.state().installed, true, "and says it is on the machine");
  });

  it("says it cannot run on a machine onnxruntime has no wheel for, and installs nothing", () => {
    speech.sync({ on: true, env, platform: "darwin-x64", install: async () => assert.fail("nothing to install") });
    assert.deepEqual(speech.state(), { on: true, state: "unsupported", detail: "Speech runs on linux-x64, linux-arm64, darwin-arm64, and this machine is darwin-x64", tab: null, installed: false, voice: "af_heart" });
  });

  it("plays in the tab that claimed it, none once that tab left, and forgets the tab when turned off", () => {
    installed();
    speech.sync({ on: true, env });
    speech.claim("tab-1");
    speech.left("tab-2");
    assert.equal(speech.state().tab, "tab-1");
    speech.sync({ on: true, env });
    assert.equal(speech.state().tab, "tab-1", "a tick keeps the tab");
    speech.left("tab-1");
    assert.equal(speech.state().tab, null);
    speech.claim("tab-3");
    speech.sync({ on: false, env });
    assert.equal(speech.state().tab, null);
  });
});

describe("the install", () => {
  it("is voice input's pinned install with Kokoro's wheels, model and voices, in a directory of its own, saying Speech n/4", async () => {
    const runs = [];
    const run = async (where, args) => runs.push([where, ...args]);
    const unpack = async (archive, into) => fs.mkdirSync(path.join(into, "python", "bin"), { recursive: true });
    const asked = [];
    const get = async (url) => {
      asked.push(url);
      const bytes = Buffer.from(url.endsWith(".tar.gz") ? "the python" : `the ${url.split("/").at(-1)}`);
      return new Response(bytes, { status: 200, headers: { "content-length": String(bytes.length) } });
    };
    const files = Object.fromEntries(Object.keys(speech.SPEECH_MODEL.files).map((name) => [name, sha(`the ${name}`)]));
    const python = { name: "cpython.tar.gz", sum: sha("the python"), url: "https://example.invalid/cpython.tar.gz" };
    const said = [];
    await speech.installSpeech({ env, run, unpack, get, python, files, at: (what) => said.push(what) });
    assert.equal(runs[0].at(-1), speech.SPEECH_REQUIREMENTS);
    assert.match(runs[0][0], new RegExp(`${speech.SPEECH_KEY}\\.part-${process.pid}$`));
    assert.deepEqual(asked, [python.url, `${speech.SPEECH_MODEL.release}/voices-v1.0.bin`, `${speech.SPEECH_MODEL.release}/kokoro-v1.0.onnx`]);
    assert.equal(speech.isInstalled(env), true);
    assert.equal(fs.readFileSync(path.join(speech.home(env), "model", "kokoro-v1.0.onnx"), "utf8"), "the kokoro-v1.0.onnx");
    assert.deepEqual(said.slice(0, 4), ["Speech 1/4: runtime...", "Speech 2/4: dependencies...", "Speech 3/4: voices...", "Speech 4/4: model..."]);
    assert.equal(said.at(-1), "Speech 4/4: model 100%");
    assert.ok(fs.existsSync(path.join(data, "openovai", "voice", "speech-install.log")), "its log is its own, beside voice input's");
    assert.match(speech.SPEECH_KEY, /^kokoro-[0-9a-f]{8}-cpython-3\.13\.18-v1\.0-beb0d184$/);
  });
});

describe("the speech process", () => {
  it("refuses while the engine is not on the machine, and starts nothing", async () => {
    const { spawner, started } = standIn();
    await assert.rejects(speech.sentence({ seat: "Bobby", row: 1, n: 0, text: "Hi.", env, spawner }), /^Error: Speech is not installed on this machine: turn Speech on once to install it$/);
    speech.sync({ on: true, env, platform: "linux-x64", install: () => new Promise(() => {}) });
    await assert.rejects(speech.sentence({ seat: "Bobby", row: 1, n: 0, text: "Hi.", env, spawner }), /^Error: Speech is not ready: installing$/);
    assert.equal(started.length, 0);
  });

  // The User, 2026-12-07: a row's speaker glyph plays its spoken part whatever the switch says, once
  // Speech was installed; off only stops what plays by itself. The process starts for it, and the
  // next tick, still off, leaves it be; turning Speech off again is what stops it.
  it("makes a row's spoken part with Speech off once installed, and a tick off leaves the process be", async () => {
    installed();
    speech.sync({ on: false, env });
    const { spawner, started } = standIn();
    assert.equal(speech.spokenRefusal(), null);
    const first = await speech.sentence({ seat: "Bobby", row: 3, n: 0, text: "Heard anyway.", env, spawner });
    assert.equal(first.readInt16LE(44), "Heard anyway.".length);
    speech.sync({ on: false, env });
    speech.sync({ on: false, env });
    await speech.sentence({ seat: "Bobby", row: 4, n: 0, text: "Still here.", env, spawner });
    assert.equal(started.length, 1, "one process across the ticks off");
    speech.sync({ on: true, env });
    speech.sync({ on: false, env });
    await speech.sentence({ seat: "Bobby", row: 4, n: 0, text: "Still here.", env, spawner });
    assert.equal(started.length, 2, "turning it off stopped the process; a glyph starts it again");
    await assert.rejects(speech.sample({ env, spawner }), /^Error: Speech is off$/, "the samples are the picker's, while Speech is on");
  });

  it("makes the sentence asked for and the one after it, in order, and answers null past the last", async () => {
    installed();
    speech.sync({ on: true, env });
    const { spawner, started, asked } = standIn();
    const text = "First one. Second one? Third!";
    const first = await speech.sentence({ seat: "Bobby", row: 4, n: 0, text, env, spawner });
    assert.equal(first.toString("ascii", 0, 4), "RIFF");
    assert.equal(first.readInt16LE(44), "First one.".length);
    await new Promise(setImmediate);
    assert.deepEqual(asked, ["First one.", "Second one?"], "the next sentence is made while the first plays");
    const second = await speech.sentence({ seat: "Bobby", row: 4, n: 1, text, env, spawner });
    assert.equal(second.readInt16LE(44), "Second one?".length);
    await new Promise(setImmediate);
    assert.deepEqual(asked, ["First one.", "Second one?", "Third!"], "a sentence made is not made again");
    assert.equal(await speech.sentence({ seat: "Bobby", row: 4, n: 3, text, env, spawner }), null);
    assert.equal(started.length, 1, "one process for every sentence");
    assert.deepEqual(started[0].args.slice(1), [speech.TTS, path.join(speech.home(env), "model"), speech.VOICE]);
  });

  it("says why when the process cannot load its model", async () => {
    installed();
    speech.sync({ on: true, env });
    const { spawner } = standIn({ ready: { error: "there is no voice af_heart in voices-v1.0.bin" } });
    await assert.rejects(speech.sentence({ seat: "Bobby", row: 1, n: 0, text: "Hi.", env, spawner }), /^Error: there is no voice af_heart in voices-v1\.0\.bin$/);
  });

  it("speaks in the voice set: each sentence names its voice, and another voice makes again what the old one made, in the same process", async () => {
    installed();
    speech.sync({ on: true, env });
    const { spawner, started, asked, voices } = standIn();
    await speech.sentence({ seat: "Bobby", row: 2, n: 0, text: "Only one.", env, spawner });
    speech.sync({ on: true, speaks: "bm_george", env });
    assert.equal(speech.state().voice, "bm_george", "the page is told the voice");
    await speech.sentence({ seat: "Bobby", row: 2, n: 0, text: "Only one.", env, spawner });
    assert.deepEqual(asked, ["Only one.", "Only one."], "nothing said in the old voice is played in the new");
    assert.deepEqual(voices, ["af_heart", "bm_george"]);
    assert.equal(started.length, 1, "the model stays loaded across a change of voice");
  });

  it("says the sample in the voice set, once per voice, and only while Speech is ready", async () => {
    const { spawner, asked } = standIn();
    await assert.rejects(speech.sample({ env, spawner }), /^Error: Speech is off$/);
    installed();
    speech.sync({ on: true, speaks: "bf_emma", env });
    const made = await speech.sample({ env, spawner });
    assert.equal(made.readInt16LE(44), speech.SAMPLE.length);
    await speech.sample({ env, spawner });
    assert.deepEqual(asked, [speech.SAMPLE], "made once");
    speech.sync({ on: true, speaks: "am_michael", env });
    await speech.sample({ env, spawner });
    assert.deepEqual(asked, [speech.SAMPLE, speech.SAMPLE], "and again in another voice");
    assert.equal(speech.VOICES.length, 28, "every English voice in voices-v1.0.bin");
    assert.ok(speech.VOICES.every((id) => /^[ab][fm]_[a-z]+$/.test(id)));
    assert.equal(speech.VOICE, "af_heart");
    assert.ok(speech.VOICES.includes(speech.VOICE));
  });

  // A sample is kept on disk inside the install, in a directory named by the sample's text, so a
  // new model or a new text makes new ones; after a restart it is played from there.
  it("keeps each voice's sample on disk, by the install and the text, and plays it from there after a restart", async () => {
    installed();
    speech.sync({ on: true, speaks: "bm_george", env });
    const first = standIn();
    const made = await speech.sample({ env, spawner: first.spawner });
    const file = speech.sampleFile("bm_george", env);
    assert.equal(path.dirname(path.dirname(file)), speech.home(env), "inside the install");
    assert.equal(path.basename(path.dirname(file)), `samples-${sha(speech.SAMPLE).slice(0, 8)}`, "by the sample's text");
    assert.deepEqual(fs.readFileSync(file), made);
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ["bm_george.wav"], "no part left behind");
    speech.reset();
    speech.sync({ on: true, speaks: "bm_george", env });
    const again = standIn();
    assert.deepEqual(await speech.sample({ env, spawner: again.spawner }), made);
    assert.deepEqual([again.started.length, again.asked.length], [0, 0], "from disk: no process, nothing made");
  });

  // Once Speech is on and ready the fill makes every sample not on disk yet, one at a time in
  // the one process; a voice picked meanwhile is made next, and none is made twice.
  it("fills the samples not on disk in the background, one queue in one process, a picked voice next", async () => {
    installed();
    const onDisk = speech.sampleFile("af_alloy", env);
    fs.mkdirSync(path.dirname(onDisk), { recursive: true });
    fs.writeFileSync(onDisk, "made before");
    const { spawner, started, voices } = standIn();
    speech.sync({ on: false, env });
    speech.fill({ env, spawner });
    assert.equal(voices.length + started.length, 0, "nothing while Speech is off, installed or not");
    speech.sync({ on: true, speaks: "bm_lewis", env });
    speech.fill({ env, spawner });
    speech.fill({ env, spawner });
    const picked = await speech.sample({ env, spawner });
    assert.equal(picked.readInt16LE(44), speech.SAMPLE.length);
    for (let wait = 0; wait < 200 && voices.length < 27; wait += 1) await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(voices.slice(0, 2), ["af_aoede", "bm_lewis"], "the one being made, then the voice picked");
    assert.deepEqual([...voices].sort(), speech.VOICES.filter((id) => id !== "af_alloy"), "each voice once, none already on disk");
    assert.equal(started.length, 1, "one process");
    assert.equal(fs.readFileSync(onDisk, "utf8"), "made before");
    assert.equal(fs.readdirSync(path.dirname(onDisk)).length, 28);
  });

  // A process that never says it is ready: the fill's first sample is made for ever.
  it("plays a sample on disk at once, not behind the one the fill is making", async () => {
    installed();
    const onDisk = speech.sampleFile("bf_emma", env);
    fs.mkdirSync(path.dirname(onDisk), { recursive: true });
    fs.writeFileSync(onDisk, "made before");
    const { spawner, started, voices } = standIn({ ready: null });
    speech.sync({ on: true, speaks: "bf_emma", env });
    speech.fill({ env, spawner });
    let played = null;
    speech.sample({ env, spawner }).then((wav) => { played = wav; });
    for (let wait = 0; wait < 50 && played === null; wait += 1) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(String(played), "made before");
    assert.deepEqual([started.length, voices.length], [1, 0], "the fill's process is up and has made nothing");
  });

  it("makes no more samples once Speech is turned off", async () => {
    installed();
    const { spawner, voices } = standIn();
    speech.sync({ on: true, env });
    speech.fill({ env, spawner });
    speech.sync({ on: false, env });
    for (let wait = 0; wait < 50; wait += 1) await new Promise((resolve) => setImmediate(resolve));
    assert.ok(voices.length <= 1, `only the one under way, not ${voices.length}`);
  });
});
