// What the page shows, decided without a document: where the panels go, when one appears, dims
// and goes, what takes input, what the heads, the title and the quota line carry.
// Every mutation in tests/mutations-panels.json names the check it was written to redden.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { VOICES } from "../lib/chat/speech.mjs";

import { AMBER, CARD, CONNECTED, STOPPED, STOPPING, pillTone, streamLost, autoLabel, autoTitle, DELIVERED, DELIVERED_GLYPH, DISCONNECTED, GONE_AFTER, GREEN, GREY, LATE_AFTER, RED, REPLY, SENDING, SHOWN_FOR, LINE_DISCONNECTED, LINE_LEFT, LINE_WAITING, LINE_WORKING, WINDOW, advance, anyAsking, applyEvent, composersEnabled, delivery, dot, following, fresh, head, HISTORY, historyKey, keyAction, lasted, loadsOlder, noticed, pillLine, pillTitle, place, prompts, timeSaid, prune, quotaLine, quotaTitle, replaced, insertRef, keptFirst, quoteLines, statusQuote, statusRef, stopEnabled, title, typingBeat, updateAsk, versionTitle, dictateLine, DICTATE, DICTATE_OFF_TITLE, voiceControls, voiceKey, voiceLine, speakerButton, speechLine, pillPress, dictationSwitch, DICTATION_SIZE, SPEAK_VOICES, voiceOf, voicesOf, stepVoice, escapeAction, foldsInto, SPEECH_SIZE, speechSwitch, listening, heardOf, replayAction, replayTitle, unlockAction, ESC_AGAIN, CUT_BY, CUT_FROM, FILL_SHORT, METER_FALL, METER_FLOOR, METER_TOP, PAUSE_FRAMES, QUIET_DB, fillOf, meterOf, pauseCut, windowStart, withPaths, unlooked, withQuotes, TYPING_BEAT, CHECKING, LEADER_STOPPED, STATUS_TITLE, STATUS_WHO, UP_TO_DATE, statusLabel } from "../lib/chat/panels.mjs";
import { localAt, refTo, references } from "../lib/chat/refs.mjs";

const LEADER = "Leader";

describe("following the newest row", () => {
  it("a hand that moved the rows away lets the panel go, wherever the rows stand now", () => {
    assert.equal(following(true, false, true), false);
    assert.equal(following(true, true, true), false, "the wheel turned up, the rows have not moved yet: let go, the rows are on their way");
    assert.equal(following(false, true, true), false);
    assert.equal(following(false, false, true), false);
  });
  it("a scroll of the page's own never lets a following panel go: a tall row that moves the bottom away is no word from the reader", () => {
    assert.equal(following(true, false, false), true);
    assert.equal(following(true, true, false), true);
  });
  it("at the newest again, however the rows got there, a panel follows; away from it, with no hand, it stays as it was", () => {
    assert.equal(following(false, true, false), true);
    assert.equal(following(false, false, false), false);
  });
});

describe("the Leader's window of rows", () => {
  it("is fifty rows", () => {
    assert.equal(WINDOW, 50);
  });
  it("waits for the paths of the rows it draws, and only of those", () => {
    const rows = [{ text: "old /r/a.md" }, { tool: "Bash" }, { text: "drawn /r/a.md" }, { text: "live", viewable: [] }];
    assert.equal(unlooked(rows, 2, 4), true, "a row with words and no paths yet waits");
    assert.equal(unlooked(rows, 1, 2), false, "a row with no words has no paths to wait for");
    assert.equal(unlooked(rows, 3, 4), false, "a row sent live came with its paths");
    withPaths(rows, [{ index: 2, viewable: ["a.md"], root: "/r" }], 2, 4);
    assert.deepEqual(rows[2], { text: "drawn /r/a.md", viewable: ["a.md"], root: "/r" });
    assert.equal(rows[0].viewable, undefined, "a row outside the range is not looked up");
    assert.equal(unlooked(rows, 2, 4), false);
    withPaths(rows, [], 0, 1);
    assert.deepEqual(rows[0].viewable, [], "a row the server gave nothing for links nothing rather than waiting");
  });
  it("starts at the oldest of the newest rows counted back from the end", () => {
    const all = () => true;
    assert.equal(windowStart(1000, 100, all), 900);
    assert.equal(windowStart(100, 100, all), 0);
    assert.equal(windowStart(50, 100, all), 0, "fewer than a window: from the first row");
    assert.equal(windowStart(0, 100, all), 0);
    assert.equal(windowStart(300, 100, all), 200, "the window before the first row drawn ends where that row begins");
  });
  it("counts only the rows the reader sees, whichever way the comms switch is", () => {
    const rows = Array.from({ length: 400 }, (_, index) => ({ index, talks: index % 2 === 0 }));
    assert.equal(windowStart(400, 100, () => true), 300, "the switch on: every row counts");
    assert.equal(windowStart(400, 100, (index) => !rows[index].talks), 201, "the switch off: the hundred newest rows that are not messages, with those between them drawn too");
    assert.equal(windowStart(400, 100, (index) => index % 10 === 0), 0, "fewer rows seen than a window: everything");
  });
  it("keeps, when trimmed to a start, the row at that index itself and the first one still on the page after it", () => {
    const on = (name) => ({ name, isConnected: true });
    const off = (name) => ({ name, isConnected: false });
    const bubbles = new Map([[3, on("three")], [5, on("five")], [7, on("seven")]]);
    const lines = new Map([[4, on("four")], [6, off("six")]]);
    assert.equal(keptFirst([bubbles, lines], 5).name, "five", "the row at the start is kept, not the one after it");
    assert.equal(keptFirst([bubbles, lines], 4).name, "four", "from either map");
    assert.equal(keptFirst([bubbles, lines], 6).name, "seven", "one no longer on the page is passed over");
    assert.equal(keptFirst([bubbles, lines], 8), null, "nothing left to keep");
    assert.equal(keptFirst([new Map(), new Map()], 0), null);
  });
  it("loads older rows for a reader who let go near the top, and for no other", () => {
    assert.equal(loadsOlder(false, 100, 800, 500), true);
    assert.equal(loadsOlder(false, 799, 800, 500), true, "within a screen of the top");
    assert.equal(loadsOlder(false, 800, 800, 500), false, "a screen away is not near");
    assert.equal(loadsOlder(true, 0, 800, 500), false, "a panel that follows never loads: it shows its newest");
    assert.equal(loadsOlder(false, 0, 800, 0), false, "nothing older exists");
  });
});

function about(name, extra = {}) {
  return { name, role: name === LEADER ? "Leader" : "Worker", model: "opus", running: true, busy: false, title: "", status: "", rules: "", ...extra };
}

function snapshot(sessions, extra = {}) {
  return { name: "snapshot", data: { user: "Mike", leader: LEADER, chat: "Server", sessions, standing: {}, ...extra } };
}

function seat(name, extra = {}) {
  return { name: "seat", data: about(name, extra) };
}

function names(state) {
  return Object.keys(state.panels);
}

// The Leader's status row: the confirmation the server last told, kept through a dropped stream,
// and its label read off the count since, the check asked and the Leader's state — whole words,
// and a glyph for the two that have one, as the User's row has.
describe("the Leader's status", () => {
  const confirmed = (extra = {}) => ({ at: "2026-10-15T12:00:00.000Z", text: "All quiet.", since: 0, checking: false, ...extra });
  const stateWith = (status, leader = {}) => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, leader)], { status }));
    return state;
  };

  it("holds nothing before the first confirmation, and the confirmation the server tells after it", () => {
    const state = stateWith(undefined);
    assert.equal(state.status, null);
    applyEvent(state, { name: "status", data: confirmed({ since: 2 }) });
    assert.deepEqual(state.status, confirmed({ since: 2 }));
  });

  it("keeps the status when the stream drops, and says the Leader stopped", () => {
    const state = stateWith(confirmed());
    applyEvent(state, { name: "stopping", data: {} });
    assert.deepEqual(state.status, confirmed(), "the row stays when the server stops");
    assert.deepEqual(statusLabel(state), { text: LEADER_STOPPED, tone: "muted" });
  });

  it("says up to date with nothing since, checking while the Leader is on something new, so many new since once it is idle, stopped with no process", () => {
    assert.deepEqual(statusLabel(stateWith(confirmed())), { text: UP_TO_DATE, glyph: "✓", tone: "ok" });
    assert.deepEqual(statusLabel(stateWith(confirmed({ since: 1 }), { busy: true })), { text: CHECKING, tone: "muted" });
    assert.deepEqual(statusLabel(stateWith(confirmed({ since: 3 }))), { text: "3 new since", glyph: "+3", tone: "warn" });
    assert.deepEqual(statusLabel(stateWith(confirmed({ since: 3 }), { running: false })), { text: LEADER_STOPPED, tone: "muted" });
    assert.deepEqual(statusLabel(stateWith(confirmed(), { running: false })), { text: LEADER_STOPPED, tone: "muted" }, "stopped wins over up to date");
  });

  it("says checking from the click until the check reaches the Leader, though nothing has yet", () => {
    assert.deepEqual(statusLabel(stateWith(confirmed({ checking: true }))), { text: CHECKING, tone: "muted" });
    assert.deepEqual(statusLabel(stateWith(confirmed({ checking: true }), { busy: true })), { text: CHECKING, tone: "muted" });
    assert.equal(STATUS_WHO, "Status");
    assert.equal(STATUS_TITLE(LEADER), `ask ${LEADER} to check the status`);
  });
});

describe("placement", () => {
  it("the Leader is the middle panel and the Workers alternate left and right in hire order", () => {
    const placed = place(["W1", "W2", LEADER, "W3", "W4"], LEADER, ["W1", "W2", LEADER, "W3", "W4"]);
    assert.deepEqual(placed, { left: ["W1", "W3"], mid: LEADER, right: ["W2", "W4"] });
    assert.deepEqual(place(["W1", "W2", LEADER, "W3", "W4", "W5"], LEADER, ["W1", "W2", LEADER, "W3", "W4", "W5"]).left, ["W1", "W3", "W5"]);
  });

  it("in a window too narrow for two columns of Workers they are all on the left, in hire order, and the right has none", () => {
    const seats = ["W1", "W2", LEADER, "W3", "W4", "W5"];
    assert.deepEqual(place(seats, LEADER, seats, true), { left: ["W1", "W2", "W3", "W4", "W5"], mid: LEADER, right: [] });
    assert.deepEqual(place(seats, LEADER, seats, false), { left: ["W1", "W3", "W5"], mid: LEADER, right: ["W2", "W4"] }, "wide again: every panel is back on the side it had, nothing was remembered");
    assert.deepEqual(place(seats, LEADER, seats), place(seats, LEADER, seats, false), "two columns unless told otherwise");
  });

  it("the order is the order the panels appeared, not the order of a later snapshot", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER), about("Paul")]), 0);
    applyEvent(state, seat("Ann"), 1);
    applyEvent(state, snapshot([about("Ann"), about(LEADER), about("Paul")]), 2);
    assert.deepEqual(state.order, [LEADER, "Paul", "Ann"]);
    assert.deepEqual(place(names(state), state.leader, state.order), { left: ["Paul"], mid: LEADER, right: ["Ann"] });
  });

  it("a panel that went and came back is placed once, as the newest: never on both sides", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER), about("Paul"), about("Ann"), about("Max")]), 0);
    for (const name of ["Paul", "Ann", "Max"]) applyEvent(state, seat(name, { running: false }), 0);
    assert.deepEqual(prune(state, 31_000), ["Paul", "Ann", "Max"]);
    // Hired back one by one after the reset: three Workers, three panels, two sides.
    for (const name of ["Paul", "Ann", "Max"]) applyEvent(state, seat(name), 40_000);
    assert.deepEqual(state.order, [LEADER, "Paul", "Ann", "Max"]);
    assert.deepEqual(place(names(state), state.leader, state.order), { left: ["Paul", "Max"], mid: LEADER, right: ["Ann"] });
    // Gone from a snapshot — retired — and back under the same name: the same, one panel, one side.
    applyEvent(state, snapshot([about(LEADER), about("Ann"), about("Max")]), 50_000);
    applyEvent(state, seat("Paul"), 60_000);
    assert.deepEqual(state.order, [LEADER, "Ann", "Max", "Paul"]);
    assert.deepEqual(place(names(state), state.leader, state.order), { left: ["Ann", "Paul"], mid: LEADER, right: ["Max"] });
  });
});

describe("the desk title", () => {
  // The seat's `about` carries the desk title for whoever asks the server; the panel never
  // showed it but as a tooltip, and a tooltip on a whole panel is in the way. So it is not
  // carried onto the panel at all: nothing on the page has it to show.
  it("is not carried onto the panel, from the snapshot or from a later seat event", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, { title: "On the release" }), about("Paul", { title: "Idle" })]), 0);
    applyEvent(state, seat("Paul", { title: "On the tests" }), 1);
    assert.equal("title" in state.panels[LEADER], false);
    assert.equal("title" in state.panels.Paul, false);
  });
});

describe("the Leader's voice pill and its controls", () => {
  const on = (state, detail = "") => ({ on: true, state, detail, language: "en" });

  it("follows the server's voice state from the snapshot and from a voice event", () => {
    const state = fresh();
    assert.equal(state.voice, null);
    applyEvent(state, snapshot([about(LEADER)], { voice: on("ready") }), 0);
    assert.deepEqual(state.voice, on("ready"));
    applyEvent(state, { name: "voice", data: { on: false, state: "off", detail: "", language: "en" } }, 1);
    assert.equal(state.voice.on, false);
  });

  it("says in the voice pill what dictation is doing, in the User's words: listening with a running clock, turning it into text, then what came of it", () => {
    const voice = on("ready");
    assert.deepEqual(voiceLine({ voice, phase: "recording", elapsed: 7_900 }), { look: "recording", text: "Listening... 0:07", title: "Listening. Esc aborts, Space pauses, Tab stops and puts the text in the box, Enter sends it" });
    assert.equal(voiceLine({ voice, phase: "recording", elapsed: 119_000 }).text, "Listening... 1:59");
    assert.deepEqual(voiceLine({ voice, phase: "working", said: { text: "an old one", why: "" } }), { look: "working", text: "Transcribing...", title: "Enter sends it as soon as the text lands. Esc aborts: what is already text lands in the box, the rest is dropped" });
    assert.deepEqual(voiceLine({ voice, said: { text: "Mic muted", why: "No sound was heard." } }), { look: "said", text: "Mic muted", title: "No sound was heard." });
    assert.equal(voiceLine({ voice, phase: "idle" }), null, "no pill");
    assert.equal(voiceLine({ voice: on("uninstalled") }), null, "no pill before the User asks for the install");
    assert.equal(voiceLine({ voice: null, said: { text: "x", why: "" } }), null, "no pill while voice is off");
    assert.deepEqual(voiceLine({ voice: { on: false, state: "off", detail: "", language: "en" }, said: { text: "x", why: "" } }), { look: "said", text: "x", title: "" }, "a notice is said whatever Dictation is");
  });

  // While paused the pill says so with the clock held where the pause began; once Send or Enter
  // asked for the text to be sent, the pill says it will be.
  it("says Paused with the clock while paused, and that the text is sent once Send was asked for", () => {
    const voice = on("ready");
    assert.deepEqual(voiceLine({ voice, phase: "paused", elapsed: 65_400 }), { look: "paused", text: "Paused at 1:05", title: "Paused: nothing is recorded. Space listens again, Esc aborts, Tab stops and puts the text in the box, Enter sends it" });
    assert.equal(voiceLine({ voice, phase: "working", sends: true }).text, "Sending...");
    assert.equal(voiceLine({ voice, phase: "recording", sends: true }).text, "Listening... 0:00", "only the work's line says it");
  });

  // The User, 2026-12-03: the pill is always there, a text label rather than an icon: "Dictate",
  // greyed, never red; with voice input off it does nothing and its hover says how to turn it on.
  it("says Dictate at rest, clickable once voice input is on, greyed with how to turn it on while it is off", () => {
    assert.equal(dictateLine(null), null, "nothing before the server says");
    assert.deepEqual(dictateLine({ on: false, state: "off", detail: "", language: "en", installed: true }), { look: "off", text: "Dictate", title: DICTATE_OFF_TITLE, disabled: true });
    assert.match(DICTATE_OFF_TITLE, /^Voice input is off: ask the Leader to turn it on/);
    assert.equal(DICTATE, "Dictate");
    const fresh = dictateLine(on("uninstalled"), { microphone: false });
    assert.deepEqual([fresh.look, fresh.disabled], ["idle", false], "the install is the server's: no microphone is needed to ask for it");
    assert.match(fresh.title, /installs voice input on this machine, about 2\.1 GB$/);
    assert.deepEqual(dictateLine(on("installing", "Voice 4/4: model 40%")), { look: "off", text: "Dictate", title: "", disabled: true });
    assert.equal(dictateLine(on("failed", "no Python")).disabled, false, "a click or Tab tries again");
    const deaf = dictateLine(on("ready"), { microphone: false });
    assert.equal(deaf.disabled, true);
    assert.match(deaf.title, /secure page.*http:\/\/127\.0\.0\.1 or http:\/\/localhost/);
    assert.deepEqual(dictateLine(on("ready")), { look: "idle", text: "Dictate", title: "Dictate (en): click, or press Tab in the box, and speak; the text lands in the box for you to read before you send it", disabled: false });
  });

  // The controls right of the pill: Abort (Esc), Pause or Resume (Space), Stop (Tab), Send (Enter),
  // each hover naming what it does and its key; none while no dictation goes.
  it("offers Abort, Pause, Stop and Send while a dictation goes, Resume while paused, and only Abort and Send while the text is made", () => {
    for (const phase of ["idle", "starting"]) assert.equal(voiceControls({ phase }), null, phase);
    const listening = voiceControls({ phase: "recording" });
    assert.deepEqual(listening.map((one) => [one.does, one.label, one.key, one.disabled]), [["abort", "Abort", "Esc", false], ["pause", "Pause", "Space", false], ["stop", "Stop", "Tab", false], ["send", "Send", "Enter", false]]);
    for (const one of listening) assert.ok(one.title.startsWith(`${one.label} (${one.key}): `), `${one.label}'s hover names it and its key`);
    assert.match(listening[0].title, /stops at once; what is already text lands in the box, the rest is dropped/);
    const paused = voiceControls({ phase: "paused" });
    assert.deepEqual([paused[1].label, paused[1].on, paused[1].title], ["Resume", true, "Resume (Space): listen again"]);
    const working = voiceControls({ phase: "working" });
    assert.deepEqual(working.map((one) => one.disabled), [false, true, true, false]);
    assert.equal(voiceControls({ phase: "working", sends: true })[3].on, true, "Send lit once asked for");
    assert.equal(working[3].on, false);
  });

  // The User, 2026-12-03 (lab feedback 2): the bar keeps its four buttons in the same places in every
  // dictation state, so none moves under the mouse; one that does nothing then is greyed, never
  // hidden. While Sending, Send is asked for already: greyed, and still lit.
  it("keeps the four controls in their places in every dictation state, greying what does nothing then", () => {
    const states = { Listening: { phase: "recording" }, Paused: { phase: "paused" }, Transcribing: { phase: "working" }, Sending: { phase: "working", sends: true } };
    const greyed = Object.fromEntries(Object.entries(states).map(([name, at]) => [name, voiceControls(at).filter((one) => one.disabled).map((one) => one.label)]));
    assert.deepEqual(greyed, { Listening: [], Paused: [], Transcribing: ["Pause", "Stop"], Sending: ["Pause", "Stop", "Send"] });
    for (const at of Object.values(states)) assert.deepEqual(voiceControls(at).map((one) => one.does), ["abort", "pause", "stop", "send"]);
    assert.equal(voiceControls({ phase: "working", sends: true })[3].on, true);
  });

  // The install's progress in the voice pill, not on the button, in the words the install gives
  // (voice.step); a failed install says so there, the why in its hover, and a click on it tries
  // again.
  it("says in the voice pill what the install is at in the install's own words, and that it failed with a click to try again", () => {
    assert.deepEqual(voiceLine({ voice: on("installing", "Voice 4/4: model 42%") }), {
      look: "installing",
      text: "Voice 4/4: model 42%",
      title: "Voice input is being installed on this machine, once; the pill says Dictate again when it is done",
    });
    assert.deepEqual(voiceLine({ voice: on("failed", "no Python") }), {
      look: "failed",
      text: "Voice failed, click to retry",
      title: "Voice input could not be installed: no Python. Click here, or press Tab in the box, to try again.",
    });
  });

  // At rest only Tab in the Leader's box is dictation's: it starts one.
  it("makes Tab start a dictation in the Leader's box, and leaves every other key and every key elsewhere alone at rest", () => {
    const key = (name, more = {}) => ({ key: name, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...more });
    assert.equal(voiceKey(key("Tab"), { usable: true, phase: "idle" }), "start");
    assert.equal(voiceKey(key("Tab"), { usable: false, phase: "idle" }), null, "voice off or not ready: Tab moves focus as ever");
    assert.equal(voiceKey(key("Tab", { shiftKey: true }), { usable: true, phase: "idle" }), null);
    assert.equal(voiceKey(key("Tab", { ctrlKey: true }), { usable: true, phase: "idle" }), null);
    for (const name of ["Enter", " ", "a", "Escape"]) assert.equal(voiceKey(key(name), { usable: true, phase: "idle" }), null, name);
    assert.equal(voiceKey(key("Tab"), { usable: true, phase: "idle", inBox: false }), null, "nothing dictated: Tab moves the focus as ever");
  });

  // The User, 2026-11-30 and 2026-12-03: while listening, on the whole page and whatever Speech
  // is, Tab stops and puts the text in the box, Enter stops and sends it, Space pauses and resumes,
  // Esc aborts (the page's escapeAction).
  it("makes Tab stop, Enter send and Space pause while listening or paused, in the box and anywhere on the page", () => {
    const key = (name, more = {}) => ({ key: name, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...more });
    for (const phase of ["recording", "paused"]) {
      for (const inBox of [true, false]) {
        const read = (name, more) => voiceKey(key(name, more), { usable: true, phase, inBox });
        assert.equal(read("Tab"), "stop", `${phase}, inBox ${inBox}`);
        assert.equal(read("Enter"), "send", `${phase}, inBox ${inBox}`);
        assert.equal(read(" "), "pause", `${phase}, inBox ${inBox}`);
        assert.equal(read("Escape"), null, "Esc is the page's: it aborts");
        assert.equal(read("Tab", { shiftKey: true }), null, "Shift+Tab still moves the focus");
        for (const name of ["Tab", "Enter", " "]) assert.equal(read(name, { repeat: true }), "hold", `${name} held down does it once`);
      }
    }
    assert.equal(voiceKey(key("Tab"), { usable: false, phase: "recording" }), "stop", "a dictation going stops whatever the pill would do at rest");
    assert.equal(voiceKey(key("Enter", { shiftKey: true }), { usable: true, phase: "recording" }), "hold", "the box takes no newline meanwhile");
    for (const name of ["a", "ArrowUp", "Backspace"]) assert.equal(voiceKey(key(name), { usable: true, phase: "recording" }), "hold", `${name} in the box`);
    for (const name of ["a", "ArrowUp", "PageUp", "Escape"]) assert.equal(voiceKey(key(name), { usable: true, phase: "recording", inBox: false }), null, `${name} elsewhere`);
  });

  // While the text is made Enter sends it once it lands; Tab does nothing, so a second Tab just
  // after the one that stopped never moves the focus; Space is no longer the dictation's.
  it("makes Enter send once the text lands while it is made, and holds Tab meanwhile", () => {
    const key = (name, more = {}) => ({ key: name, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...more });
    for (const inBox of [true, false]) {
      assert.equal(voiceKey(key("Enter"), { usable: true, phase: "working", inBox }), "send");
      assert.equal(voiceKey(key("Tab"), { usable: true, phase: "working", inBox }), "hold");
      assert.equal(voiceKey(key("Escape"), { usable: true, phase: "working", inBox }), null);
    }
    assert.equal(voiceKey(key(" "), { usable: true, phase: "working", inBox: false }), null);
    assert.equal(voiceKey(key(" "), { usable: true, phase: "working" }), "hold", "the box takes nothing meanwhile");
    for (const name of ["Tab", "Enter", " "]) assert.equal(voiceKey(key(name), { usable: true, phase: "starting" }), "hold", `${name} while the microphone is asked for`);
  });
});

describe("the keys", () => {
  it("Enter sends, Shift+Enter is a newline, anything else is nothing", () => {
    assert.equal(keyAction({ key: "Enter", shiftKey: false, isComposing: false }), "send");
    assert.equal(keyAction({ key: "Enter", shiftKey: true, isComposing: false }), "newline");
    assert.equal(keyAction({ key: "a", shiftKey: false, isComposing: false }), null);
    assert.equal(keyAction({ key: "Enter", shiftKey: false, isComposing: true }), null);
  });

  it("Up at the very start of a box goes back to the prompts typed before, and browsing takes only Up, Down, Enter and Escape", () => {
    assert.equal(historyKey({ key: "ArrowUp" }, false, true), "back");
    assert.equal(historyKey({ key: "ArrowUp" }, false, false), null, "the caret is not at the start yet: Up moves it");
    assert.equal(historyKey({ key: "ArrowUp", shiftKey: true }, false, true), null, "Shift+Up selects");
    assert.equal(historyKey({ key: "ArrowUp", isComposing: true }, false, true), null);
    assert.equal(historyKey({ key: "ArrowDown" }, false, true), null);
    assert.equal(historyKey({ key: "Enter" }, false, true), null, "Enter is the box's own: it sends");
    assert.deepEqual(
      ["ArrowUp", "ArrowDown", "Enter", "Escape", "a", "Backspace"].map((key) => historyKey({ key }, true, false)),
      ["back", "forward", "take", "leave", null, null],
    );
  });

  it("the prompts are the last 10 lines the User typed on the panel, newest first, one sent twice in a row counted once", () => {
    const typed = (text) => ({ from: "user", text });
    const rows = [typed("first"), { from: "Paul", text: "reply" }, ...Array.from({ length: 10 }, (_, at) => typed(`line ${at}`)), typed("line 9"), { from: "user", typedTo: "Ann", text: "to Ann" }, { from: "Server", text: "notice" }];
    assert.deepEqual(prompts(rows), ["line 9", "line 8", "line 7", "line 6", "line 5", "line 4", "line 3", "line 2", "line 1", "line 0"]);
    assert.equal(HISTORY, 10);
    assert.deepEqual(prompts([typed("a"), typed("b"), typed("a")]), ["a", "b", "a"], "only a repeat in a row is counted once");
    assert.deepEqual(prompts(null), [], "a panel whose rows have not come yet has none");
  });
});

describe("a Worker's panel lives with its process", () => {
  it("a restart of seconds keeps the panel: dimmed while the process is gone, back when it is up, rows and all", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER), about("Paul")]), 0);
    applyEvent(state, { name: "rows", data: { seat: "Paul", since: 0, rows: [{ from: "user", text: "a" }, { from: "Paul", text: "b" }, { from: "user", text: "c" }] } }, 0);
    applyEvent(state, seat("Paul", { running: false }), 0);
    assert.equal(state.panels.Paul.dimmed, true);
    assert.equal(composersEnabled(state, "Paul"), false);
    assert.equal(stopEnabled(state, "Paul"), false);
    assert.deepEqual(prune(state, 10_000), []);
    applyEvent(state, seat("Paul", { running: true }), 10_000);
    assert.equal(state.panels.Paul.dimmed, false);
    assert.equal(state.panels.Paul.rows.length, 3);
    assert.equal(composersEnabled(state, "Paul"), true);
    assert.deepEqual(prune(state, 100_000), []);
    assert.ok(names(state).includes("Paul"));
  });

  it("a process that stays gone takes its panel with it after a while", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER), about("Paul")]), 0);
    applyEvent(state, seat("Paul", { running: false }), 0);
    // 30 s is the design's number, so it is a literal here: a check that only read GONE_AFTER
    // back would hold whatever the constant became.
    assert.equal(GONE_AFTER, 30_000);
    assert.deepEqual(prune(state, 29_999), []);
    assert.deepEqual(prune(state, 31_000), ["Paul"]);
    assert.ok(!names(state).includes("Paul"));
  });

  it("a Worker not running in the snapshot gets no panel; one started later does, without rows until asked", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER), about("Paul", { running: false })]), 0);
    assert.deepEqual(names(state), [LEADER]);
    applyEvent(state, seat("Paul"), 5);
    assert.deepEqual(names(state), [LEADER, "Paul"]);
    assert.equal(state.panels.Paul.rows, null);
    applyEvent(state, { name: "rows", data: { seat: "Paul", since: 0, rows: [{ from: "user", text: "a" }] } }, 6);
    assert.equal(state.panels.Paul.rows.length, 1);
  });

  it("a row lands at its index once; a row at a past index replaces the one there", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER)]), 0);
    applyEvent(state, { name: "rows", data: { seat: LEADER, since: 0, rows: [{ from: "user", text: "a" }] } }, 0);
    applyEvent(state, { name: "row", data: { seat: LEADER, index: 1, row: { from: LEADER, text: "b" } } }, 0);
    assert.deepEqual(state.panels[LEADER].amended, []);
    applyEvent(state, { name: "row", data: { seat: LEADER, index: 1, row: { from: LEADER, text: "b" } } }, 0);
    assert.deepEqual(state.panels[LEADER].rows.map((row) => row.text), ["a", "b"]);
    // A tool line written again once its call failed: the entry at that index is the new one, and
    // the index is listed for the page to mark.
    applyEvent(state, { name: "row", data: { seat: LEADER, index: 0, row: { from: "user", text: "a", err: true } } }, 0);
    assert.deepEqual(state.panels[LEADER].rows[0], { from: "user", text: "a", err: true });
    assert.deepEqual(state.panels[LEADER].amended, [1, 0]);
    assert.equal(state.panels[LEADER].rows.length, 2);
  });
});

describe("the Leader's panel", () => {
  it("is there whether or not the Leader runs, never dimmed, never pruned, its composer open", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, { running: false })]), 0);
    assert.deepEqual(names(state), [LEADER]);
    assert.equal(state.panels[LEADER].dimmed, false);
    assert.deepEqual(prune(state, 60_000), []);
    assert.equal(composersEnabled(state, LEADER), true);
    applyEvent(state, seat(LEADER, { running: true }), 1);
    applyEvent(state, seat(LEADER, { running: false }), 2);
    assert.equal(state.panels[LEADER].dimmed, false);
    assert.deepEqual(prune(state, 200_000), []);
    assert.deepEqual(names(state), [LEADER]);
  });

  // A park is no fault: the dot is grey, the word says there is no process, the bottom line says
  // the Leader has left. The next message starts a process: amber with the turn, green after.
  it("with no process its dot is grey and its bottom line says it has left; its head has no word", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, { running: false }), about("Paul")]), 0);
    assert.equal(dot(state, LEADER), GREY);
    assert.equal(head(state, LEADER).state, "");
    assert.equal(pillLine(state, LEADER), "Leader has left");
    assert.equal(pillTitle(state, LEADER), "Leader is not running. The next message starts a fresh session.");
    assert.equal(pillLine(state, LEADER), LINE_LEFT(LEADER));
    assert.equal(dot(state, "Paul"), GREEN, "a Worker's dot is its own");
    assert.equal(head(state, "Paul").state, "listening");
    applyEvent(state, seat(LEADER, { running: true, busy: true, doing: LINE_WORKING }), 1);
    assert.equal(dot(state, LEADER), AMBER);
    assert.equal(head(state, LEADER).state, "");
    assert.equal(pillLine(state, LEADER), LINE_WORKING);
    applyEvent(state, seat(LEADER, { running: true, busy: false }), 2);
    assert.equal(dot(state, LEADER), GREEN);
    assert.equal(pillLine(state, LEADER), LINE_WAITING);
    applyEvent(state, seat(LEADER, { running: false }), 3);
    assert.equal(dot(state, LEADER), GREY);
  });

  // Off a turn the line is `state · fact · fact`, in a fixed order: when the server starts the
  // Leader next — its own wake-up or a quota reset, one slot — then the runs going, by seat. The
  // time alone today, the full weekday within the week, the date further on. The hover says each
  // in full, one line each, and nothing for a bare Waiting for instructions.
  it("the Leader's bottom line names the wake-up or the reset, then the runs, and the hover says each in full", () => {
    const now = new Date(2030, 0, 7, 17, 0);
    const reset = { at: new Date(2030, 0, 7, 18, 40).toISOString(), why: "quota reset", window: "5-hour" };
    const later = { at: new Date(2030, 0, 9, 9, 5).toISOString(), why: "check Mia's S8 run" };
    const far = { at: new Date(2030, 0, 25, 9, 0).toISOString(), why: "the review" };
    const runs = [
      { seat: "Axel", name: "deals", started: new Date(2030, 0, 7, 14, 46).toISOString() },
      { seat: "Mia", name: "s08-tags", started: new Date(2030, 0, 7, 16, 35).toISOString() },
      { seat: "Axel", name: "pages", started: new Date(2030, 0, 7, 16, 59, 30).toISOString() },
    ];
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, { running: false }), about("Paul")], { wake: reset }), 0);
    assert.equal(pillLine(state, LEADER, now), "Leader has left · Quota reset: 18:40");
    assert.equal(pillTitle(state, LEADER, now), "Leader is not running. The next message starts a fresh session.\nQuota reset at 18:40 (5-hour window). The server starts Leader then. A message starts Leader sooner.");
    applyEvent(state, seat(LEADER, { running: true, busy: false }), 1);
    assert.equal(pillLine(state, LEADER, now), "Waiting for instructions · Quota reset: 18:40");
    assert.equal(pillTitle(state, LEADER, now), "Quota reset at 18:40 (5-hour window). The server starts Leader then.");
    applyEvent(state, { name: "wake", data: later }, 2);
    applyEvent(state, { name: "runs", data: runs }, 3);
    assert.equal(pillLine(state, LEADER, now), "Waiting for instructions · Wake-up: Wednesday 09:05 · Runs: Axel, Mia");
    assert.equal(
      pillTitle(state, LEADER, now),
      ["Wake-up at Wednesday 09:05: check Mia's S8 run.", "Axel: deals, running 2 h 14 min", "Mia: s08-tags, running 25 min", "Axel: pages, running under a minute"].join("\n"),
    );
    applyEvent(state, { name: "wake", data: far }, 4);
    assert.equal(pillLine(state, LEADER, now), "Waiting for instructions · Wake-up: 2030-01-25 09:00 · Runs: Axel, Mia");
    applyEvent(state, { name: "runs", data: ["Axel", "Mia", "Zoe", "Ivy", "Ben"].map((name) => ({ seat: name, name: "r", started: now.toISOString() })) }, 5);
    assert.equal(pillLine(state, LEADER, now), "Waiting for instructions · Wake-up: 2030-01-25 09:00 · Runs: Axel, Mia, Zoe and 2 more");
    applyEvent(state, seat(LEADER, { running: true, busy: true, doing: LINE_WORKING }), 6);
    assert.equal(pillLine(state, LEADER, now), LINE_WORKING, "on a turn the line is the turn's");
    assert.equal(pillTitle(state, LEADER, now), "", "and it has no hover");
    applyEvent(state, seat(LEADER, { running: true, busy: false }), 7);
    applyEvent(state, { name: "wake", data: null }, 8);
    applyEvent(state, { name: "runs", data: [] }, 9);
    assert.equal(pillLine(state, LEADER, now), LINE_WAITING);
    assert.equal(pillTitle(state, LEADER, now), "", "a bare Waiting for instructions has no hover");
  });

  it("says a time as the time today, the weekday within the week, the date further on", () => {
    const now = new Date(2030, 0, 7, 23, 0);
    assert.equal(timeSaid(new Date(2030, 0, 7, 23, 30).toISOString(), now), "23:30");
    assert.equal(timeSaid(new Date(2030, 0, 8, 0, 10).toISOString(), now), "Tuesday 00:10");
    assert.equal(timeSaid(new Date(2030, 0, 13, 9, 0).toISOString(), now), "Sunday 09:00");
    assert.equal(timeSaid(new Date(2030, 0, 14, 9, 0).toISOString(), now), "2030-01-14 09:00");
    assert.equal(lasted(0, 30_000), "under a minute");
    assert.equal(lasted(0, 25 * 60_000), "25 min");
    assert.equal(lasted(0, (2 * 60 + 14) * 60_000), "2 h 14 min");
  });

  // The Leader's bottom line is the one place the page says it has lost the server, and says it
  // over every other word, capitalized.
  it("the Leader's bottom line says Disconnected while the page has no stream, over the other words", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, { running: false }), about("Paul")]), 0);
    state.connection = DISCONNECTED;
    assert.equal(pillLine(state, LEADER), "Disconnected");
    assert.equal(pillLine(state, LEADER), LINE_DISCONNECTED);
    state.connection = CONNECTED;
    assert.equal(pillLine(state, LEADER), LINE_LEFT(LEADER));
    applyEvent(state, seat(LEADER, { running: true, busy: true, doing: LINE_WORKING }), 1);
    state.connection = DISCONNECTED;
    assert.equal(pillLine(state, LEADER), LINE_DISCONNECTED);
  });

  // A restart or an update the page asked for: the server going is what was asked, and the line
  // says so; past the patience it says where to look and how to start one; the next snapshot is
  // the server back, and the words go.
  it("the Leader's bottom line says a restart is on its way while there is no server, then where to look", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER)], { restartable: true }), 0);
    assert.equal(state.restartable, true);
    applyEvent(state, { name: "going", data: { what: "restart", patience: 65, log: "/i/runtime.log" } }, 1000);
    assert.equal(pillLine(state, LEADER, new Date(2000)), LINE_WAITING, "a server still here says what it always says");
    state.connection = DISCONNECTED;
    assert.equal(pillLine(state, LEADER, new Date(2000)), "Restarting...");
    assert.equal(pillLine(state, LEADER, new Date(65_999)), "Restarting...");
    assert.equal(pillLine(state, LEADER, new Date(66_000)), "No server 65 s after the restart. Its log says why: /i/runtime.log. ovai start starts it again.");
    applyEvent(state, { name: "going", data: { what: "update", patience: 65, log: "/i/runtime.log" } }, 70_000);
    assert.equal(pillLine(state, LEADER, new Date(70_000)), "Updating...");
    state.connection = CONNECTED;
    applyEvent(state, snapshot([about(LEADER)]), 71_000);
    assert.equal(state.going, null);
    assert.equal(state.restartable, false, "a snapshot that does not say restartable is not");
    state.connection = DISCONNECTED;
    assert.equal(pillLine(state, LEADER, new Date(72_000)), LINE_DISCONNECTED);
  });

  it("with no process, a page without a stream still says red and nothing, and a Worker gone is still red", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, { running: false }), about("Paul")]), 0);
    state.connection = DISCONNECTED;
    assert.equal(dot(state, LEADER), RED);
    assert.equal(head(state, LEADER).state, "");
    state.connection = CONNECTED;
    applyEvent(state, seat("Paul", { running: false }), 1);
    assert.equal(dot(state, "Paul"), RED);
    assert.equal(head(state, "Paul").state, "");
  });
});

describe("the context on a head", () => {
  it("is the running session's own: gone when the session ends, and never the last one's before the new one's first request", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, { context: 46_000 })]), 0);
    assert.equal(head(state, LEADER).info, "opus 46k");
    applyEvent(state, seat(LEADER, { running: false }), 1);
    assert.equal(head(state, LEADER).info, "opus", "the old session's figure stayed after it ended");
    applyEvent(state, seat(LEADER, { running: true, context: null }), 2);
    assert.equal(head(state, LEADER).info, "opus", "the old session's figure showed between the spawn and the first request");
    applyEvent(state, seat(LEADER, { running: true, busy: true, context: 47_034 }), 3);
    assert.equal(head(state, LEADER).info, "opus 47k");
    applyEvent(state, seat(LEADER, { running: true, busy: false }), 4);
    assert.equal(head(state, LEADER).info, "opus", "a figure the server does not give is not kept");
  });

  it("is gone from a Worker's head while it is dimmed, and shows nothing for one not known", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER), about("Paul", { context: 40_400 })]), 0);
    assert.equal(head(state, "Paul").info, "opus 40k");
    applyEvent(state, seat("Paul", { running: false }), 1);
    assert.equal(state.panels.Paul.dimmed, true);
    assert.equal(head(state, "Paul").info, "opus");
    assert.equal(head(state, LEADER).info, "opus", "a figure not known is no placeholder");
  });
});

describe("marks and controls", () => {
  it("the title is the product and the instance as the snapshot names it, and never changes with asking", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER)], { instance: "~/openovai" }), 0);
    assert.equal(title(state), "OpenOv AI ~/openovai");
    applyEvent(state, { name: "asking", data: { seat: LEADER, pending: [{ id: "r1", tool: "Bash", input: { command: "ls" } }] } }, 0);
    assert.equal(title(state), "OpenOv AI ~/openovai", "the title is the same while a panel asks");
    assert.equal(title(fresh()), "OpenOv AI");
  });

  it("the version on the Leader's head is the one the snapshot names, and nothing before it", () => {
    const state = fresh();
    assert.equal(state.version, "");
    applyEvent(state, snapshot([about(LEADER)], { version: "12345678" }), 0);
    assert.equal(state.version, "12345678");
  });

  // The day is the page's own: noon UTC is the same day in every time zone a test runs in.
  it("a newer release is known from the snapshot and the release event, with how to take it and the question before an update", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER)], { version: "0.26.0" }), 0);
    assert.equal(state.release, null);
    assert.equal(versionTitle(state.release, true), "");
    applyEvent(state, { name: "release", data: { version: "0.27.0", published: "2026-11-12T12:00:00Z" } }, 1);
    assert.equal(versionTitle(state.release, false), "0.27.0 is out, released 2026-11-12. To take it: ovai stop, ovai update, ovai start. The Leader turns this notice off on your word (update.check).");
    assert.equal(versionTitle(state.release, true), "0.27.0 is out, released 2026-11-12. Click to update, or at a terminal: ovai stop, ovai update, ovai start. The Leader turns this notice off on your word (update.check).");
    assert.equal(updateAsk(state.release), "0.27.0 is out, released 2026-11-12. Update to 0.27.0? As at ovai stop, every Worker is closed, and nothing starts them again. Then the update runs and the server starts.");
    applyEvent(state, { name: "release", data: null }, 2);
    assert.equal(state.release, null);
    applyEvent(state, snapshot([about(LEADER)], { version: "0.26.0", release: { version: "0.28.0", published: null } }), 3);
    assert.equal(updateAsk(state.release), "0.28.0 is out. Update to 0.28.0? As at ovai stop, every Worker is closed, and nothing starts them again. Then the update runs and the server starts.");
  });

  it("the panel that asks carries the mark, and anyAsking says whether any panel does", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER), about("Paul")], { instance: "~/inst" }), 0);
    assert.equal(anyAsking(state), false);
    applyEvent(state, { name: "asking", data: { seat: "Paul", pending: [{ id: "r1", tool: "Bash", input: { command: "ls" } }] } }, 0);
    assert.equal(anyAsking(state), true);
    assert.equal(head(state, "Paul").state, "waiting for you");
    assert.equal(head(state, LEADER).state, "");
    applyEvent(state, { name: "asking", data: { seat: LEADER, pending: [{ id: "u1", kind: "rule", rule: "Bash(git:*)", why: "w", from: LEADER }] } }, 0);
    assert.equal(head(state, LEADER).state, "", "the Leader's head has no state word, a card on its panel or not");
    applyEvent(state, { name: "asking", data: { seat: "Paul", pending: [] } }, 0);
    assert.equal(anyAsking(state), true, "one panel still asks");
    applyEvent(state, { name: "asking", data: { seat: LEADER, pending: [] } }, 0);
    assert.equal(anyAsking(state), false);
    assert.equal(head(state, "Paul").state, "listening");
    assert.equal(anyAsking(fresh()), false);
  });

  it("the head is the name, the model and the context in k, in parts", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, { model: "opus", context: 41_200 }), about("Paul", { model: "" }), about("Ann", { model: "sonnet" })]), 0);
    assert.deepEqual(head(state, LEADER), { name: "Leader", info: "opus 41k", state: "", stateTitle: "" });
    assert.deepEqual(head(state, "Paul"), { name: "Paul", info: "", state: "listening", stateTitle: "" });
    assert.deepEqual(head(state, "Ann"), { name: "Ann", info: "sonnet", state: "listening", stateTitle: "" });
    applyEvent(state, seat("Ann", { model: "sonnet", context: 2_600 }), 1);
    assert.equal(head(state, "Ann").info, "sonnet 3k");
  });

  // Several questions at once: the word counts them, so the head says how many cards are waiting
  // below before the reader scrolls to them. One question is the word alone.
  it("the state word counts the questions waiting when there is more than one", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER), about("Paul")]), 0);
    const ask = (id) => ({ id, tool: "Bash", input: { command: "ls" } });
    applyEvent(state, { name: "asking", data: { seat: "Paul", pending: [ask("r1")] } }, 0);
    assert.equal(head(state, "Paul").state, "waiting for you");
    applyEvent(state, { name: "asking", data: { seat: "Paul", pending: [ask("r1"), ask("r2")] } }, 0);
    assert.equal(head(state, "Paul").state, "waiting for you · 2 prompts");
    applyEvent(state, { name: "asking", data: { seat: "Paul", pending: [ask("r1"), ask("r2"), ask("r3"), ask("r4"), ask("r5"), ask("r6"), ask("r7")] } }, 0);
    assert.equal(head(state, "Paul").state, "waiting for you · 7 prompts");
    assert.equal(head(state, LEADER).state, "", "the Leader's head counts nothing");
    applyEvent(state, { name: "asking", data: { seat: "Paul", pending: [] } }, 0);
    assert.equal(head(state, "Paul").state, "listening");
  });

  // While Claude Code tries a failed request again, a Worker's word says the try, the hover the
  // Leader's whole line; the turn moving again takes the try off the seat, and the word with it.
  it("the state word says the try while Claude Code tries a failed request again, the whole sentence on hover", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, { busy: true }), about("Paul", { busy: true })]), 0);
    applyEvent(state, seat("Paul", { busy: true, retry: { attempt: 3, of: 10 } }), 1);
    assert.deepEqual([head(state, "Paul").state, head(state, "Paul").stateTitle], ["retrying (3 of 10)", "Claude's service failed, trying again (3 of 10)"]);
    applyEvent(state, seat(LEADER, { busy: true, retry: { attempt: 3, of: 10 } }), 1);
    assert.deepEqual([head(state, LEADER).state, head(state, LEADER).stateTitle], ["", ""], "the Leader's bottom line says it, not its head");
    applyEvent(state, seat("Paul", { busy: true }), 2);
    assert.deepEqual([head(state, "Paul").state, head(state, "Paul").stateTitle], ["working", ""]);
  });

  // The word follows the turn: a seat event with busy flips it, an ask outranks it, and a dimmed
  // panel says nothing — the fade and the red dot are its mark.
  it("the state word is listening between turns, working while one runs, waiting for you over both, and nothing on a dimmed panel", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, { busy: true }), about("Paul")]), 0);
    assert.equal(head(state, LEADER).state, "", "the Leader's head has no state word");
    assert.equal(head(state, "Paul").state, "listening");
    applyEvent(state, seat("Paul", { busy: true }), 0);
    assert.equal(head(state, "Paul").state, "working");
    applyEvent(state, { name: "asking", data: { seat: "Paul", pending: [{ id: "r1", tool: "Bash", input: { command: "ls" } }] } }, 0);
    assert.equal(head(state, "Paul").state, "waiting for you");
    applyEvent(state, { name: "asking", data: { seat: "Paul", pending: [] } }, 0);
    applyEvent(state, seat("Paul", { busy: false }), 0);
    assert.equal(head(state, "Paul").state, "listening");
    applyEvent(state, seat("Paul", { running: false, busy: true }), 0);
    assert.equal(state.panels.Paul.dimmed, true);
    assert.equal(head(state, "Paul").state, "");
  });

  // The dot follows the turn, and a gone process outranks it: red whatever its last turn was doing.
  it("the dot is green between turns, amber while one runs, red once the process is gone", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, { busy: true }), about("Paul")]), 0);
    assert.equal(dot(state, LEADER), AMBER);
    assert.equal(dot(state, "Paul"), GREEN);
    applyEvent(state, seat("Paul", { running: false, busy: true }), 0);
    assert.equal(dot(state, "Paul"), RED);
  });

  // What a seat is at is the server's word on the seat — from the snapshot, for a page opened
  // mid-turn, and from every seat event after — and null once a seat event comes without it,
  // since the server says it only while there is one. A call, once up, has SHOWN_FOR.
  it("what a seat is at comes with the snapshot and every seat event, and is null once the word is gone", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, { busy: true, doing: LINE_WORKING }), about("Paul", { busy: true })]), 0);
    assert.equal(state.panels[LEADER].doing, LINE_WORKING);
    assert.equal(state.panels.Paul.doing, null);
    applyEvent(state, seat(LEADER, { busy: true, doing: "Reading lib/chat/page.html" }), SHOWN_FOR);
    assert.equal(state.panels[LEADER].doing, "Reading lib/chat/page.html");
    applyEvent(state, seat(LEADER, { busy: false }), 2 * SHOWN_FOR);
    assert.equal(state.panels[LEADER].doing, null);
    applyEvent(state, seat(LEADER, { busy: true, doing: 7 }), 3 * SHOWN_FOR);
    assert.equal(state.panels[LEADER].doing, null, "a word that is not a string is no word");
  });

  // The tool line, at the pace a reader can follow: a call up stays SHOWN_FOR; a word said while
  // it holds waits in the one place there is, and goes up the moment the call has had its time —
  // from the event that finds it due, or from `advance`, which says when to come back.
  describe("the tool line", () => {
    const at = (state, now, doing) => applyEvent(state, seat(LEADER, { busy: true, doing }), now);
    const shows = (state) => state.panels[LEADER].doing;
    const opened = () => {
      const state = fresh();
      applyEvent(state, snapshot([about(LEADER, { busy: true, doing: LINE_WORKING })]), 0);
      return state;
    };

    // The User's own words, so they are literals here: a check that only read the constants back
    // would hold whatever they became.
    it("says Working... on a turn with no call showing, and Waiting for instructions off one", () => {
      assert.equal(LINE_WORKING, "Working...");
      assert.equal(LINE_WAITING, "Waiting for instructions");
    });

    it("a call stays up SHOWN_FOR, and what was said meanwhile goes up when it is due", () => {
      assert.equal(SHOWN_FOR, 1000, "a call is up a second at least");
      const state = opened();
      at(state, 10, "Reading a");
      at(state, 20, "Reading b");
      assert.equal(shows(state), "Reading a", "Reading a has had 10 ms of its second");
      assert.equal(advance(state, 10 + SHOWN_FOR - 1), 10 + SHOWN_FOR, "not due yet, and the page is told when it is");
      assert.equal(shows(state), "Reading a");
      assert.equal(advance(state, 10 + SHOWN_FOR), null, "due, up, and nothing waits behind it");
      assert.equal(shows(state), "Reading b");
      at(state, 10 + 2 * SHOWN_FOR - 1, "Reading c");
      assert.equal(shows(state), "Reading b", "a call again once up: it holds its own second");
      at(state, 10 + 2 * SHOWN_FOR, "Reading c");
      assert.equal(shows(state), "Reading c", "a word said once the call showing has had its time goes up at once");
    });

    it("Working... holds nothing: the call after it goes up at once", () => {
      const state = opened();
      at(state, 1, "Reading a");
      assert.equal(shows(state), "Reading a");
      at(state, 1 + SHOWN_FOR, LINE_WORKING);
      at(state, 2 + SHOWN_FOR, "Reading b");
      assert.equal(shows(state), "Reading b", "Working... had 1 ms, and no call waits for it");
    });

    it("nothing queues: ten calls of 10 ms show the first for SHOWN_FOR, then the newest word only", () => {
      const tenCalls = () => {
        const state = opened();
        for (let call = 0; call < 10; call += 1) {
          at(state, 20 * call, `Reading ${call}`);
          at(state, 20 * call + 10, LINE_WORKING);
        }
        return state;
      };
      const done = tenCalls();
      assert.equal(shows(done), "Reading 0");
      assert.equal(done.panels[LEADER].next, LINE_WORKING, "one word waits, the newest");
      assert.equal(advance(done, SHOWN_FOR), null, "and once it is up nothing waits behind it");
      assert.equal(shows(done), LINE_WORKING, "nothing runs any more, and none of the calls in between is shown");
      const running = tenCalls();
      at(running, 200, "Reading 10");
      assert.equal(running.panels[LEADER].next, "Reading 10", "the newest word, not the first that waited");
      advance(running, SHOWN_FOR);
      assert.equal(shows(running), "Reading 10", "the call out now is the one shown");
    });

    it("a word that is the one showing leaves nothing waiting", () => {
      const state = opened();
      at(state, 10, "Reading a");
      at(state, 20, LINE_WORKING);
      assert.equal(state.panels[LEADER].next, LINE_WORKING);
      at(state, 30, "Reading a");
      assert.equal(state.panels[LEADER].next, null, "the line already says it");
      assert.equal(advance(state, 30), null);
    });

    it("the turn's end takes the line down at once, whatever holds it, and the next turn starts clean", () => {
      const state = opened();
      at(state, 10, "Reading a");
      at(state, 20, "Reading b");
      at(state, 30, null);
      assert.equal(shows(state), null, "the call had 20 ms of its second");
      assert.equal(state.panels[LEADER].next, null, "nothing stale behind it");
      assert.equal(advance(state, 10 + SHOWN_FOR), null);
      assert.equal(shows(state), null);
      at(state, 40, LINE_WORKING);
      assert.equal(shows(state), LINE_WORKING, "an empty line has nothing to read: the next turn's word goes up at once");
    });

    it("advance answers the soonest due moment over every panel", () => {
      const state = opened();
      at(state, 10, "Reading a");
      at(state, 20, LINE_WORKING);
      applyEvent(state, seat("Paul", { busy: true, doing: "Reading b" }), 200);
      applyEvent(state, seat("Paul", { busy: true, doing: LINE_WORKING }), 300);
      assert.equal(advance(state, 300), 10 + SHOWN_FOR, "Paul's is due at 1200, the Leader's at 1010");
      assert.equal(advance(state, 10 + SHOWN_FOR), 200 + SHOWN_FOR);
      assert.equal(advance(state, 200 + SHOWN_FOR), null);
    });
  });

  it("the stop glyph is there while a turn runs and nowhere else", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER), about("Paul", { busy: true })]), 0);
    assert.equal(stopEnabled(state, LEADER), false);
    assert.equal(stopEnabled(state, "Paul"), true);
    applyEvent(state, seat("Paul", { busy: false }), 0);
    assert.equal(stopEnabled(state, "Paul"), false);
    applyEvent(state, seat("Paul", { running: false, busy: true }), 0);
    assert.equal(stopEnabled(state, "Paul"), false, "a gone process has no turn to stop");
  });

  // A server that said it is stopping is shutting down, not gone: nothing is typed into it, but
  // every session shows what it does while it writes its desk, and red is kept for a page that lost
  // its server with no word of a stop.
  it("a server that is stopping takes nothing typed, and its sessions keep their dots and words while they write their desks", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER), about("Paul", { busy: true })]), 0);
    assert.equal(state.connection, CONNECTED);
    applyEvent(state, { name: "stopping", data: { seats: [LEADER, "Paul"], timeout: 20 } }, 0);
    assert.equal(state.connection, STOPPING);
    assert.equal(composersEnabled(state, LEADER), false);
    assert.equal(composersEnabled(state, "Paul"), false);
    assert.equal(stopEnabled(state, "Paul"), false);
    assert.equal(dot(state, LEADER), GREEN);
    assert.equal(dot(state, "Paul"), AMBER);
    assert.equal(head(state, "Paul").state, "working");
  });

  // Without a stream the page cannot know what any session is doing: every dot is red, no head
  // carries a state word, nothing takes input — and it all comes back with the stream.
  it("without a stream every dot is red, no head has a state word and nothing takes input", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, { busy: true }), about("Paul")]), 0);
    state.connection = DISCONNECTED;
    assert.equal(dot(state, LEADER), RED);
    assert.equal(dot(state, "Paul"), RED);
    assert.equal(head(state, LEADER).state, "");
    assert.equal(head(state, "Paul").state, "");
    assert.equal(composersEnabled(state, LEADER), false);
    assert.equal(stopEnabled(state, LEADER), false);
    state.connection = CONNECTED;
    assert.equal(dot(state, LEADER), AMBER);
    assert.equal(head(state, "Paul").state, "listening");
    assert.equal(stopEnabled(state, LEADER), true);
  });
});

// A stop from the terminal: the server says it is stopping, every session writes its desk and
// closes, the server says it has stopped and how, and then its stream drops. The Leader's line
// says each stage in words, amber while it goes and plain once it is over; red is for a server
// lost with no word of a stop, and for a restart past its patience.
describe("a server shutting down", () => {
  const room = () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER), about("Paul", { busy: true }), about("Ann")]), 0);
    return state;
  };
  const at = (hours, minutes) => new Date(2026, 11, 18, hours, minutes).getTime();

  it("says how many sessions are writing their desks, and counts them down as they close", () => {
    const state = room();
    applyEvent(state, { name: "stopping", data: { seats: [LEADER, "Paul", "Ann"], timeout: 20 } }, at(12, 40));
    assert.equal(pillLine(state, LEADER), "Shutting down. 3 sessions are writing their desks (up to 20 s).");
    assert.equal(pillTone(state, at(12, 40)), "stopping");
    applyEvent(state, seat("Ann", { running: false }), at(12, 40));
    assert.equal(pillLine(state, LEADER), "Shutting down. 2 of 3 sessions are still writing their desks.");
    assert.equal(dot(state, "Ann"), GREY, "a session that closed in a stop is not a fault");
    applyEvent(state, seat("Paul", { running: false }), at(12, 40));
    assert.equal(pillLine(state, LEADER), "Shutting down. 1 of 3 sessions is still writing its desk.");
    applyEvent(state, seat(LEADER, { running: false }), at(12, 40));
    assert.equal(pillLine(state, LEADER), "Shutting down. Every desk is written.");
  });

  it("says when it shut down and that every session wrote its desk, and how to start it once the server is gone", () => {
    const state = room();
    applyEvent(state, { name: "stopping", data: { seats: [LEADER, "Paul"], timeout: 20 } }, at(12, 40));
    applyEvent(state, { name: "stopped", data: { ended: [] } }, at(12, 41));
    assert.equal(state.connection, STOPPED);
    assert.equal(pillLine(state, LEADER), "Shut down at 12:41. Every session wrote its desk.");
    assert.equal(pillTone(state, at(12, 41)), "");
    assert.equal(dot(state, LEADER), GREY);
    assert.equal(dot(state, "Paul"), GREY);
    assert.equal(head(state, "Paul").state, "");
    assert.equal(streamLost(state, at(12, 41)), true);
    assert.equal(state.connection, STOPPED, "a drop after the stop is the server gone, as it said");
    assert.equal(pillLine(state, LEADER), "Shut down at 12:41. Every session wrote its desk. ovai start starts it again.");
    assert.equal(streamLost(state, at(12, 42)), false, "nothing more to say");
  });

  it("names a session ended at the deadline, with the desk it had", () => {
    const state = room();
    applyEvent(state, { name: "stopping", data: { seats: [LEADER, "Paul", "Ann"], timeout: 20 } }, at(12, 40));
    applyEvent(state, { name: "stopped", data: { ended: [{ seat: "Paul", desk: "desk 12:31" }] } }, at(12, 41));
    assert.equal(pillLine(state, LEADER), "Shut down at 12:41. Paul ended at the deadline (desk 12:31).");
    applyEvent(state, { name: "stopped", data: { ended: [{ seat: "Paul", desk: "desk 12:31" }, { seat: "Ann", desk: "no desk written" }] } }, at(12, 41));
    assert.equal(pillLine(state, LEADER), "Shut down at 12:41. Paul (desk 12:31) and Ann (no desk written) ended at the deadline.");
  });

  // The User, on the lab after ovai stop and ovai start: the Leader's dot grey, the
  // Worker's red. The page is back on a stream and the Worker that closed in the stop is still on
  // the page: closing in a stop is no fault, before the start or after it.
  it("keeps grey the dot of a Worker that closed in the stop once the page is back on a started server, and red one that dies after", () => {
    for (const closed of ["while it wrote its desk", "at the deadline"]) {
      const state = room();
      applyEvent(state, { name: "stopping", data: { seats: [LEADER, "Paul", "Ann"], timeout: 20 } }, at(12, 40));
      if (closed === "while it wrote its desk") applyEvent(state, seat("Paul", { running: false }), at(12, 40));
      applyEvent(state, { name: "stopped", data: { ended: closed === "at the deadline" ? [{ seat: "Paul", desk: "desk 12:31" }] : [] } }, at(12, 41));
      streamLost(state, at(12, 41));
      state.connection = CONNECTED;
      applyEvent(state, snapshot([about(LEADER, { running: false }), about("Paul", { running: false }), about("Ann")]), at(12, 41));
      assert.equal(dot(state, LEADER), GREY, closed);
      assert.equal(dot(state, "Paul"), GREY, `a Worker that closed ${closed} reads as a fault after the start`);
      assert.equal(dot(state, "Ann"), GREEN, closed);
      applyEvent(state, seat("Ann", { running: false }), at(12, 42));
      assert.equal(dot(state, "Ann"), RED, "a Worker gone after the start is a fault as before");
    }
  });

  it("says no more than it knows: a stop with no session, and a stream that dropped before the server said it had stopped", () => {
    const quiet = fresh();
    applyEvent(quiet, snapshot([about(LEADER, { running: false })]), 0);
    applyEvent(quiet, { name: "stopping", data: { seats: [], timeout: 20 } }, at(12, 40));
    assert.equal(pillLine(quiet, LEADER), "Shutting down. No session is running.");
    applyEvent(quiet, { name: "stopped", data: { ended: [] } }, at(12, 40));
    assert.equal(pillLine(quiet, LEADER), "Shut down at 12:40.");
    const cut = room();
    applyEvent(cut, { name: "stopping", data: { seats: [LEADER], timeout: 20 } }, at(12, 40));
    assert.equal(streamLost(cut, at(12, 41)), true);
    assert.equal(cut.connection, STOPPED);
    assert.equal(pillLine(cut, LEADER), "Shut down at 12:41. ovai start starts it again.");
  });

  it("says Shutting down with no count for a page that learned of the stop from a refused call, and keeps the count it has", () => {
    const state = room();
    applyEvent(state, { name: "stopping", data: {} }, at(12, 40));
    assert.equal(pillLine(state, LEADER), "Shutting down.");
    const counted = room();
    applyEvent(counted, { name: "stopping", data: { seats: [LEADER], timeout: 20 } }, at(12, 40));
    applyEvent(counted, { name: "stopping", data: {} }, at(12, 40));
    assert.equal(pillLine(counted, LEADER), "Shutting down. 1 session is writing its desk (up to 20 s).");
    applyEvent(counted, { name: "stopped", data: { ended: [] } }, at(12, 41));
    applyEvent(counted, { name: "stopping", data: {} }, at(12, 41));
    assert.equal(counted.connection, STOPPED, "a refused call after the stop does not take it back");
  });

  it("keeps red for a stream lost with no stop, and comes back connected with the next snapshot", () => {
    const state = room();
    assert.equal(streamLost(state, at(12, 40)), true);
    assert.equal(state.connection, DISCONNECTED);
    assert.equal(pillLine(state, LEADER), LINE_DISCONNECTED);
    assert.equal(pillTone(state, at(12, 40)), "off");
    assert.equal(dot(state, "Paul"), RED);
    const stopped = room();
    applyEvent(stopped, { name: "stopping", data: { seats: [LEADER], timeout: 20 } }, at(12, 40));
    applyEvent(stopped, { name: "stopped", data: { ended: [] } }, at(12, 41));
    applyEvent(stopped, snapshot([about(LEADER)]), at(12, 45));
    stopped.connection = CONNECTED;
    assert.equal(stopped.stop, null);
    assert.equal(pillLine(stopped, LEADER), LINE_WAITING);
  });

  it("keeps a restart's words through the stop, amber, and red only once the restart is past its patience", () => {
    const state = room();
    applyEvent(state, { name: "going", data: { what: "restart", patience: 65, log: "/i/runtime.log" } }, 1000);
    applyEvent(state, { name: "stopping", data: { seats: [LEADER], timeout: 20 } }, 2000);
    assert.equal(pillLine(state, LEADER, new Date(2000)), "Restarting...");
    assert.equal(pillTone(state, 2000), "stopping");
    applyEvent(state, { name: "stopped", data: { ended: [] } }, 3000);
    streamLost(state, 3000);
    assert.equal(pillLine(state, LEADER, new Date(4000)), "Restarting...");
    assert.equal(pillTone(state, 66_000), "off");
  });
});

// Neighbouring calls with the same words are one line with a counter, ×N, only when they also
// ended the same way as far as the page knows: a failed call and one that did not fail are two
// lines, and so are two failures with different reasons.
describe("a repeated call folded into one line", () => {
  const call = (text, err = false, why = "") => ({ who: "Paul", kind: "line", text, err, why });

  it("folds a call into the line before it when the words, the failure and its reason are the same", () => {
    assert.equal(foldsInto({ text: "Writing the desk", err: false, why: "" }, call("Writing the desk")), true);
    assert.equal(foldsInto({ text: "Writing the desk", err: true, why: "status is 111 characters; write it in 80" }, call("Writing the desk", true, "status is 111 characters; write it in 80")), true);
  });

  it("never folds a call that did not fail into a failed line, nor the other way", () => {
    assert.equal(foldsInto({ text: "Writing the desk", err: true, why: "status is 111 characters; write it in 80" }, call("Writing the desk")), false);
    assert.equal(foldsInto({ text: "Writing the desk", err: false, why: "" }, call("Writing the desk", true, "status is 111 characters; write it in 80")), false);
  });

  it("never folds two failures with different reasons, other words, a message's line, or after no line", () => {
    assert.equal(foldsInto({ text: "Writing the desk", err: true, why: "one" }, call("Writing the desk", true, "two")), false);
    assert.equal(foldsInto({ text: "Writing the desk", err: false, why: "" }, call("Reading the desk")), false);
    assert.equal(foldsInto({ text: "Sent a message to Ann", err: false, why: "" }, { ...call("Sent a message to Ann"), msg: "m1" }), false);
    assert.equal(foldsInto(null, call("Writing the desk")), false);
    assert.equal(foldsInto({ text: "Writing the desk", err: false, why: "" }, { who: "Paul", kind: "user", text: "Writing the desk" }), false);
  });
});

describe("the quota line", () => {
  // Moments on the local clock, as the page's own: Friday 25 September 2026, 10:00.
  const local = (day, hours, minutes) => new Date(2026, 8, day, hours, minutes).toISOString();
  const now = new Date(2026, 8, 25, 10, 0);
  const reading = { session: "8%", reset: "3h", all: "86%", allReset: "6d", fable: "20%", fableReset: "6d", resets: { "5h": local(25, 12, 12), "7d": local(28, 13, 41), "7d fable": local(26, 23, 11) }, at: local(25, 9, 41), old: false };

  it("is the session window with its reset, then all with its reset, then fable with its reset", () => {
    assert.equal(quotaLine(reading), "8% (3h) · all 86% (6d) · fable 20% (6d)");
    assert.equal(quotaLine({ ...reading, allReset: null, fableReset: null }), "8% (3h) · all 86% · fable 20%");
    assert.equal(quotaLine(null), "");
  });

  it("is the three percentages only, joined with a slash, when the window is narrow", () => {
    assert.equal(quotaLine(reading, true), "8% / 86% / 20%");
    assert.equal(quotaLine({ ...reading, allReset: null, fableReset: null }, true), "8% / 86% / 20%");
    assert.equal(quotaLine(null, true), "");
    assert.equal(quotaLine(reading, false), "8% (3h) · all 86% (6d) · fable 20% (6d)", "the whole line is the default");
  });

  it("has no fable part on an account without fable's own window", () => {
    assert.equal(quotaLine({ ...reading, fable: "-", fableReset: null }), "8% (3h) · all 86% (6d)");
    assert.equal(quotaLine({ ...reading, fable: "-", fableReset: null }, true), "8% / 86%");
  });

  it("says in the tooltip when each window resets, each at its own moment on the page's clock, and nothing else", () => {
    assert.equal(quotaTitle(reading, now), "5h resets today at 12:12, 7d on Monday at 13:41, 7d fable tomorrow at 23:11, updated at 09:41");
    assert.equal(quotaTitle({ ...reading, resets: { "5h": local(25, 9, 5), "7d": local(26, 0, 0), "7d fable": local(32, 7, 30) } }, now), "5h resets today at 09:05, 7d tomorrow at 00:00, 7d fable on Friday at 07:30, updated at 09:41");
    assert.equal(quotaTitle({ ...reading, resets: { ...reading.resets, "7d fable": null } }, now), "5h resets today at 12:12, 7d on Monday at 13:41, updated at 09:41", "a window with no reset is left out");
    assert.equal(quotaTitle({ ...reading, resets: { "5h": null, "7d": null, "7d fable": null }, at: local(25, 0, 5) }, now), "updated at 00:05", "a reading whose resets have all passed still says when it was taken");
    assert.equal(quotaTitle(null, now), "");
  });

  it("comes with the snapshot and moves with the quota event", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER)], { quota: reading }), 0);
    assert.equal(quotaLine(state.quota), "8% (3h) · all 86% (6d) · fable 20% (6d)");
    applyEvent(state, { name: "quota", data: { ...reading, reset: "2h" } }, 0);
    assert.equal(state.quota.reset, "2h");
    applyEvent(state, { name: "quota", data: null }, 0);
    assert.equal(quotaLine(state.quota), "");
    applyEvent(state, snapshot([about(LEADER)], { quota: reading }), 0);
    assert.equal(state.quota.session, "8%");
    applyEvent(state, snapshot([about(LEADER)]), 0);
    assert.equal(state.quota, null, "a snapshot without a reading is a server that has none");
  });
});

describe("the User's own row", () => {
  it("waits as sending on an idle seat, as queued behind the turn on a busy one, and reads delivered once the frame went in, with the glyph alone for a narrow row", () => {
    assert.deepEqual(delivery(false, false, "Bob"), { text: "sending...", wait: true });
    assert.deepEqual(delivery(false, true, "Bob"), { text: "queued — Bob reads it at its next step", wait: true });
    assert.deepEqual(delivery(true, false, "Bob"), { text: "delivered ✓", glyph: "✓", wait: false });
    assert.deepEqual(delivery(true, true, "Bob"), { text: "delivered ✓", glyph: "✓", wait: false }, "delivered is delivered, busy or not");
    assert.equal(SENDING, "sending...");
    assert.equal(DELIVERED, "delivered ✓");
    assert.equal(DELIVERED_GLYPH, "✓");
  });

  it("says when a row that waited went in and nothing more, and nothing of a wait under LATE_AFTER", () => {
    assert.deepEqual(delivery(true, false, "Bob", { clock: "19:22:36", seconds: 40 }), { text: "delivered 19:22:36 ✓", glyph: "✓", wait: false });
    assert.deepEqual(delivery(true, false, "Bob", { clock: "19:22:36", seconds: LATE_AFTER }), { text: "delivered 19:22:36 ✓", glyph: "✓", wait: false });
    assert.deepEqual(delivery(true, false, "Bob", { clock: "19:22:36", seconds: LATE_AFTER - 1 }), { text: "delivered ✓", glyph: "✓", wait: false });
    assert.deepEqual(delivery(false, true, "Bob", { clock: "19:22:36", seconds: 40 }), { text: "queued — Bob reads it at its next step", wait: true }, "not yet written is waiting, whatever the time");
  });
});

describe("telling the server a key went into the box", () => {
  it("tells the first key, none within a beat of the last told, and the next one after it", () => {
    assert.equal(typingBeat(null, 1000), true);
    assert.equal(typingBeat(1000, 1000 + TYPING_BEAT - 1), false);
    assert.equal(typingBeat(1000, 1000 + TYPING_BEAT), true);
  });
});

describe("a reference going into the box", () => {
  it("goes in at the cursor with a space on either side, the cursor after it", () => {
    assert.deepEqual(insertRef("", 0, 0, "(ref/15:08:11/123)"), { value: "(ref/15:08:11/123) ", caret: 19 });
    assert.deepEqual(insertRef("I agree. more", 8, 8, "(ref/15:08:11/123)"), { value: "I agree. (ref/15:08:11/123) more", caret: 28 }, "a space follows already: none added, the cursor after it");
    assert.deepEqual(insertRef("ab", 1, 1, "(ref/15:08:11/123)"), { value: "a (ref/15:08:11/123) b", caret: 21 });
    assert.deepEqual(insertRef("I agree", 7, 7, "(ref/15:08:11/123)"), { value: "I agree (ref/15:08:11/123) ", caret: 27 });
  });

  it("takes the place of what is selected", () => {
    assert.deepEqual(insertRef("see XX now", 4, 6, "(ref/15:08:11/123)"), { value: "see (ref/15:08:11/123) now", caret: 23 });
  });
});

describe("a bullet of the Leader's status quoted in the reply", () => {
  const PIXEL = "Paper Kite's level menu needs grouping in tens before it grows much past 40 levels; set aside for later.";
  const REVIEW = "Waiting for you: review the pilot, four episodes tagged in full, in temp/pilot.md; nothing scales until you have.";
  const REMOTE = "Waiting for you: remote mode stopped before questions 5–7: resume or shelve?";
  const CDP = "The cdp plugin (designed 17 Sep in knowledge/cdp-plugin-design.md) was never built; ovai ships no Chrome/CDP feature, so the corporate instance has none.";

  it("is a token of the status's clock and the bullet's number", () => {
    assert.equal(statusRef("11:50:13", 5), "(status/11:50:13/5)");
  });

  it("is quoted on one line, its text as drawn", () => {
    assert.equal(statusQuote("11:50:13", " Waiting for you: review\n  the pilot "), "> Status (11:50:13) - Waiting for you: review the pilot");
  });

  // The User's own example, character for character.
  it("spells out each token the page holds as its line, on a line of its own and no blank line", () => {
    const quotes = new Map([["(status/12:16:00/1)", `> Status (12:16:00) - ${REVIEW}`], ["(status/12:16:00/2)", `> Status (12:16:00) - ${REMOTE}`]]);
    assert.equal(
      withQuotes("I am testing UI. Just clicking stuff. No action needed. (status/12:16:00/1) hello. (status/12:16:00/2) done", quotes),
      `I am testing UI. Just clicking stuff. No action needed.\n> Status (12:16:00) - ${REVIEW}\nhello.\n> Status (12:16:00) - ${REMOTE}\ndone`,
    );
    assert.equal(withQuotes("(status/12:16:00/1) can wait.", quotes), `> Status (12:16:00) - ${REVIEW}\ncan wait.`, "at the start: no line before it");
    assert.equal(withQuotes("drop \n(status/12:16:00/2) ", quotes), `drop\n> Status (12:16:00) - ${REMOTE}`, "at the end: no line after it");
    assert.equal(withQuotes("(status/12:16:00/1) (status/12:16:00/2) both", quotes), `> Status (12:16:00) - ${REVIEW}\n> Status (12:16:00) - ${REMOTE}\nboth`);
  });

  it("leaves a token it holds nothing for, and a text with none, as typed", () => {
    const quotes = new Map([["(status/11:50:13/5)", "> Status (11:50:13) - x"]]);
    assert.equal(withQuotes("see (status/11:50:13/6)  ", quotes), "see (status/11:50:13/6)  ", "after a reload, or another bullet: as typed");
    assert.equal(withQuotes("  plain\n", new Map()), "  plain\n");
  });

  it("leaves a token in a code span or a fenced block as typed", () => {
    const quotes = new Map([["(status/12:00:00/1)", "> Status (12:00:00) - x"]]);
    assert.equal(withQuotes("x `(status/12:00:00/1)` y", quotes), "x `(status/12:00:00/1)` y");
    assert.equal(withQuotes("```\n(status/12:00:00/1)\n```\nsee (status/12:00:00/1) z", quotes), "```\n(status/12:00:00/1)\n```\nsee\n> Status (12:00:00) - x\nz");
    assert.equal(withQuotes("~~~\n(status/12:00:00/1)", quotes), "~~~\n(status/12:00:00/1)", "a fence never closed runs to the end");
  });

  it("keeps the indentation of the line after a token, and drops the blank lines before it", () => {
    const quotes = new Map([["(status/12:00:00/1)", "> Status (12:00:00) - x"]]);
    assert.equal(withQuotes("a (status/12:00:00/1)\n\n    indented", quotes), "a\n> Status (12:00:00) - x\n    indented");
    assert.equal(withQuotes("a (status/12:00:00/1)\n   ", quotes), "a\n> Status (12:00:00) - x", "blanks alone after it are no line");
  });

  it("draws a User's line that starts with the quote as a quote, and every other line as typed", () => {
    assert.deepEqual(quoteLines(`I am testing UI. Just clicking stuff. No action needed.\n> Status (12:16:00) - ${REVIEW}\nhello.\n> Status (12:16:00) - ${REMOTE}\ndone`), [
      { text: "I am testing UI. Just clicking stuff. No action needed.\n", quote: false },
      { text: `> Status (12:16:00) - ${REVIEW}`, quote: true },
      { text: "hello.\n", quote: false },
      { text: `> Status (12:16:00) - ${REMOTE}`, quote: true },
      { text: "done", quote: false },
    ]);
    assert.deepEqual(quoteLines(`> Status (11:50:13) - ${PIXEL}\n\ncan wait.\n\n> Status (11:50:13) - ${CDP}`), [
      { text: `> Status (11:50:13) - ${PIXEL}`, quote: true },
      { text: "\ncan wait.\n\n", quote: false },
      { text: `> Status (11:50:13) - ${CDP}`, quote: true },
    ], "a blank line the User typed stays");
    assert.deepEqual(quoteLines("> a quote of my own\n>Status (11:50:13) - no"), [{ text: "> a quote of my own\n>Status (11:50:13) - no", quote: false }], "any other > stays as typed");
    assert.deepEqual(quoteLines("ok > Status (11:50:13) - mid-line"), [{ text: "ok > Status (11:50:13) - mid-line", quote: false }]);
  });
});

describe("a reference to a row", () => {
  // Local times, so the checks read the same on any machine's zone.
  const at = (h, m, s, ms, day = 25) => new Date(2026, 8, day, h, m, s, ms).toISOString();

  it("is the local time to the millisecond, zero-padded to one length", () => {
    assert.equal(refTo(at(15, 8, 11, 123)), "(ref/15:08:11/123)");
    assert.equal(refTo(at(1, 2, 3, 4)), "(ref/01:02:03/004)");
    assert.equal(localAt(at(15, 8, 11, 123)), "2026-09-25T15:08:11.123");
  });

  it("names the nearest earlier row with that time, over midnight too, and nothing for a time no row has", () => {
    const rows = [
      { at: at(23, 59, 1, 500, 24), from: "Anna", text: "yesterday" },
      { at: at(15, 8, 11, 123), from: "Anna", text: "first" },
      { at: at(15, 8, 11, 123), from: "Bobby", text: "same millisecond" },
      { at: at(0, 1, 0, 0), from: "user", text: "(ref/23:59:01/500) and (ref/15:08:11/123) and (ref/09:00:00/000)" },
    ];
    const found = references(rows, 3, rows[3].text);
    assert.deepEqual(found.map(({ to, index }) => ({ to, index })), [
      { to: "23:59:01/500", index: 0 },
      { to: "15:08:11/123", index: 2 },
      { to: "09:00:00/000", index: null },
    ]);
    assert.deepEqual(found.map(({ start, end }) => rows[3].text.slice(start, end)), ["(ref/23:59:01/500)", "(ref/15:08:11/123)", "(ref/09:00:00/000)"]);
  });

  it("never names a later row, a tool line or a divider, and reads only the one form", () => {
    const rows = [
      { at: at(15, 8, 11, 123), from: "Ivy", line: "Read x" },
      { at: at(15, 8, 11, 124), divider: true, text: "started" },
      { at: at(15, 8, 11, 125), from: "Bobby", text: "later" },
    ];
    assert.deepEqual(references(rows, 2, "(ref/15:08:11/123) (ref/15:08:11/124) (ref/15:08:11/125)").map(({ index }) => index), [null, null, null]);
    assert.deepEqual(references(rows, 3, "(ref/15:08:11/12) (ref:15:08:11/125) (ref/5:08:11/125)"), []);
  });
});

// What is worth telling a reader who is not at the page, read off an event against the state as
// it stands before the event is applied: a card that was not on its panel, and the end of the
// Leader's turn. Nothing else — a Worker's turn, a row, a seat coming or going is a record.
describe("what the page notifies about", () => {
  function pending(seat, ids) {
    return { name: "asking", data: { seat, pending: ids.map((id) => ({ id, tool: "Bash", input: { command: "ls" } })) } };
  }

  it("a card that was not on its panel, on any panel, once", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER), about("Paul")]), 0);
    assert.deepEqual(noticed(state, pending("Paul", ["r1"])), { seat: "Paul", kind: CARD });
    applyEvent(state, pending("Paul", ["r1"]), 0);
    assert.equal(noticed(state, pending("Paul", ["r1"])), null, "the same card listed again");
    assert.deepEqual(noticed(state, pending("Paul", ["r1", "r2"])), { seat: "Paul", kind: CARD }, "a second card beside the first");
    assert.equal(noticed(state, pending("Paul", [])), null, "a card taken down");
    assert.deepEqual(noticed(state, { name: "asking", data: { seat: LEADER, pending: [{ id: "u1", kind: "rule", rule: "Bash(git:*)", why: "w", from: LEADER }] } }), { seat: LEADER, kind: CARD }, "a rule dialog is a card");
    assert.equal(noticed(state, pending("Nobody", ["r9"])), null, "a panel the page has not got");
  });

  it("the end of the Leader's turn, however it ended, and no Worker's", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER, { busy: true }), about("Paul", { busy: true })]), 0);
    assert.equal(noticed(state, seat(LEADER, { busy: true })), null, "a turn still running");
    assert.deepEqual(noticed(state, seat(LEADER, { busy: false })), { seat: LEADER, kind: REPLY });
    assert.deepEqual(noticed(state, seat(LEADER, { running: false, busy: false })), { seat: LEADER, kind: REPLY }, "a turn ended by the process going");
    applyEvent(state, seat(LEADER, { busy: false }), 0);
    assert.equal(noticed(state, seat(LEADER, { busy: false })), null, "listening already");
    assert.equal(noticed(state, seat("Paul", { busy: false })), null, "a Worker's turn");
    assert.equal(noticed(state, { name: "row", data: { seat: LEADER, index: 0, row: { from: LEADER, text: "b" } } }), null, "a row");
  });
});

// Whether auto mode is on for the Leader's session and for the Workers' is the server's word: the
// page keeps what it was last told, and has no state of its own.
describe("the auto-mode switches", () => {
  it("are off before the server has said anything, and off when it says nothing", () => {
    const state = fresh();
    assert.deepEqual(state.auto, { leader: false, workers: false });
    applyEvent(state, snapshot([about(LEADER)]), 0);
    assert.deepEqual(state.auto, { leader: false, workers: false });
  });

  it("are what the snapshot says, and what the auto event says after it", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER)], { auto: { leader: true, workers: false } }), 0);
    assert.deepEqual(state.auto, { leader: true, workers: false });
    applyEvent(state, { name: "auto", data: { leader: true, workers: true } }, 0);
    assert.deepEqual(state.auto, { leader: true, workers: true });
    applyEvent(state, { name: "auto", data: { leader: false, workers: true } }, 0);
    assert.deepEqual(state.auto, { leader: false, workers: true });
    applyEvent(state, snapshot([about(LEADER)]), 0);
    assert.deepEqual(state.auto, { leader: false, workers: false }, "a snapshot without them is off");
  });

  it("say what they are in and what a click does, capitalized, and name nothing of any one panel", () => {
    assert.equal(autoTitle("leader", false), "Auto mode is off for the Leader — click to turn it on");
    assert.equal(autoTitle("leader", true), "Auto mode is on for the Leader — click to turn it off");
    assert.equal(autoTitle("workers", false), "Auto mode is off for the Workers — click to turn it on");
    assert.equal(autoTitle("workers", true), "Auto mode is on for the Workers — click to turn it off");
    assert.equal(autoLabel("leader"), "Auto mode for the Leader");
    assert.equal(autoLabel("workers"), "Auto mode for the Workers");
  });
});

describe("a page left open across an update", () => {
  it("a snapshot naming another version than the page holds says it is replaced; the same version, or the first one, does not", () => {
    const state = fresh();
    const first = snapshot([about(LEADER)], { version: "0.22.0" });
    assert.equal(replaced(state, first), false, "a page holds no version before its first snapshot");
    applyEvent(state, first, 0);
    assert.equal(replaced(state, snapshot([about(LEADER)], { version: "0.22.0" })), false, "a plain reconnect to the same version");
    assert.equal(replaced(state, snapshot([about(LEADER)], { version: "0.23.0" })), true, "the server was updated");
    assert.equal(replaced(state, seat(LEADER, { version: "0.23.0" })), false, "only a snapshot says what the server runs");
  });

  it("a page that already reloaded for a version is not told to again, so a server that serves the old page twice does not loop it", () => {
    const state = fresh();
    applyEvent(state, snapshot([about(LEADER)], { version: "0.22.0" }), 0);
    const later = snapshot([about(LEADER)], { version: "0.23.0" });
    assert.equal(replaced(state, later, ""), true);
    assert.equal(replaced(state, later, "0.23.0"), false);
    assert.equal(replaced(state, snapshot([about(LEADER)], { version: "0.24.0" }), "0.23.0"), true, "another update after that is reloaded for");
  });

  // The page's stream handler asks `replaced` and `noticed` of every event before it applies it,
  // so an event whose data is null — the wake-up or reset that has passed — gets through both.
  it("an event that carries null is no update and no notice, and a passed reset leaves the Leader's line", () => {
    const state = fresh();
    const reset = { at: new Date(2030, 0, 7, 18, 40).toISOString(), why: "quota reset", window: "5-hour" };
    applyEvent(state, snapshot([about(LEADER, { running: true, busy: false })], { version: "0.22.0", wake: reset }), 0);
    const passed = { name: "wake", data: null };
    assert.equal(replaced(state, passed), false);
    assert.equal(noticed(state, passed), null);
    applyEvent(state, passed, 1);
    assert.equal(pillLine(state, LEADER, new Date(2030, 0, 7, 19, 0)), LINE_WAITING);
  });
});

// A dictation is cut at pauses while the User speaks, so each stretch is turned into text at once.
describe("Speech on the page", () => {
  const voiceOn = { on: true, state: "ready", detail: "", language: "en" };
  const mode =(state, detail = "") => ({ on: true, state, detail, tab: null, installed: state === "ready" });
  const off = (installed) => ({ on: false, state: "off", detail: "", tab: null, installed });

  // Speech is the Leader speaking to the User, independent of Dictation (the User, 2026-12-07): its
  // button takes no voice input state, and is there and works whatever Dictation is.
  it("has its speaker button on the head whatever Dictation is, lit while on, and says its install before the first click", () => {
    assert.deepEqual(speakerButton(null), { shown: false, on: false, title: "" });
    const fresh = speakerButton(off(false));
    assert.deepEqual([fresh.shown, fresh.on], [true, false]);
    assert.equal(fresh.title, `Speech: click to hear the Leader's answers read aloud as they land; the first click installs local text-to-speech on this machine, ${SPEECH_SIZE}`);
    assert.equal(SPEECH_SIZE, "about 0.6 GB");
    assert.match(speakerButton(off(true)).title, /^Speech is off: .*A row's speaker glyph plays its spoken part either way$/);
    assert.equal(speakerButton(mode("ready")).on, true);
    assert.match(speakerButton(mode("installing", "Speech 2/4: dependencies...")).title, /^Speech is being installed \(Speech 2\/4: dependencies\.\.\.\); click to turn it off$/);
    assert.match(speakerButton(mode("failed", "no network")).title, /^Speech cannot speak: no network\. Click to turn it off$/);
  });

  it("says on the sheet's Speech switch what turning it on means, its install and its size, and where it stands once on", () => {
    assert.equal(speechSwitch(null), null);
    assert.deepEqual(speechSwitch(off(false)), { on: false, what: `The Leader's answers read aloud as they land, made on this machine. Turning it on the first time installs it, ${SPEECH_SIZE}` });
    assert.deepEqual(speechSwitch(off(true)), { on: false, what: "The Leader's answers read aloud as they land. Installed here already" });
    assert.deepEqual(speechSwitch(mode("installing", "Speech 1/4: runtime...")), { on: true, what: "Being installed on this machine" });
    assert.deepEqual(speechSwitch(mode("failed", "x")), { on: true, what: "Could not be installed — the voice pill retries" });
    assert.deepEqual(speechSwitch(mode("ready")), { on: true, what: "Each answer's spoken part plays as it lands" });
  });

  it("says in the voice pill its install and why it cannot speak while on, and that it speaks, on or off", () => {
    assert.equal(speechLine({ speech: null }), null);
    assert.equal(speechLine({ speech: off(true) }), null);
    assert.equal(speechLine({ speech: off(true), playing: true }).text, "Speaking...", "a glyph's replay with Speech off says so too");
    assert.deepEqual(speechLine({ speech: mode("installing", "Speech 4/4: model 12%") }).text, "Speech 4/4: model 12%");
    assert.deepEqual(speechLine({ speech: mode("failed", "x") }).look, "failed");
    assert.deepEqual(speechLine({ speech: mode("unsupported", "Speech runs on …") }), { look: "said", text: "No Speech here", title: "Speech runs on …" });
    assert.equal(speechLine({ speech: mode("ready") }), null);
    assert.equal(speechLine({ speech: mode("ready"), playing: true }).text, "Speaking...");
  });

  // "Not spoken" after a glyph's click comes through dictation's notice: it is said with Dictation
  // off too.
  it("says a notice in the voice pill whatever Dictation is", () => {
    const said = { text: "Not spoken", why: "Speech is not installed on this machine: turn Speech on once to install it" };
    assert.deepEqual(voiceLine({ voice: { on: false, state: "off", detail: "", language: "en" }, said }), { look: "said", text: "Not spoken", title: said.why });
    assert.equal(voiceLine({ voice: { on: false, state: "off", detail: "", language: "en" } }), null);
  });

  // The User, 2026-12-01: "Speaking…" while nothing was heard. A summary the browser holds back says
  // so, and how to let it play, never "Speaking…".
  it("says Click to hear, never Speaking, while the browser holds the page's sound back", () => {
    assert.deepEqual(speechLine({ speech: mode("ready"), playing: false, blocked: true }), { look: "blocked", text: "Click to hear", title: "The browser lets this page make a sound only once it is clicked, or a key is pressed in it: then the summary is said" });
    assert.equal(speechLine({ speech: mode("ready"), playing: true, blocked: true }).text, "Click to hear");
    assert.equal(speechLine({ speech: off(true), blocked: true }).text, "Click to hear", "a glyph's replay with Speech off waits the same");
  });

  // Review of r29: a click on the pill while dictating, with Speech's install failed, tried that
  // install again. A click acts on what the pill showed, never on the other feature's state.
  it("acts on what the voice pill showed: only the failure it named is tried again", () => {
    assert.equal(pillPress({ look: "failed", from: "voice" }), "install");
    assert.equal(pillPress({ look: "failed", from: "speech" }), "retry");
    assert.equal(pillPress({ look: "recording", from: "voice" }), null, "a click on Listening... is no retry");
    assert.equal(pillPress({ look: "paused", from: "voice", playing: true }), "clear");
    assert.equal(pillPress({ look: "blocked", from: "speech", playing: true }), "hear", "Click to hear plays, never stops");
    assert.equal(pillPress({ look: "speaking", from: "speech", playing: true }), "clear");
    assert.equal(pillPress({ look: "idle", from: "dictate", dictate: true }), "dictate");
    assert.equal(pillPress({ look: "off", from: "dictate" }), null);
  });

  it("gives Esc to a dictation first, then skips a summary, and stops them all on a second Esc soon after", () => {
    assert.equal(escapeAction({ dictating: true, playing: true }), "abort");
    assert.equal(escapeAction({ sheet: true, dictating: true }), "sheet");
    assert.equal(escapeAction({ playing: true, now: 10_000 }), "skip");
    assert.equal(escapeAction({ playing: true, lastEscape: 10_000, now: 10_000 + ESC_AGAIN }), "clear");
    assert.equal(escapeAction({ playing: false, waiting: 2, lastEscape: 10_000, now: 10_500 }), "clear", "the second Esc may land between two summaries");
    assert.equal(escapeAction({ playing: true, lastEscape: 10_000, now: 10_001 + ESC_AGAIN }), "skip", "too late for a second: a skip of its own");
    assert.equal(escapeAction({ lastEscape: 10_000, now: 10_500 }), null, "nothing said, nothing to do");
  });

  // Speech never talks over the User: from the press that starts a dictation until its text lands.
  it("counts the User as speaking from the press that starts a dictation until its text lands, a pause included", () => {
    for (const phase of ["starting", "recording", "paused", "working"]) assert.equal(listening({ phase }), true, phase);
    assert.equal(listening({ phase: "idle" }), false);
  });

  it("hears every unheard summary with a replay as new as all of them, and only the one replayed when older", () => {
    assert.deepEqual([...heardOf(new Set([4, 7, 9]), 9)], []);
    assert.deepEqual([...heardOf(new Set([4, 7]), 12)], [], "a newer summary says where things stand");
    assert.deepEqual([...heardOf(new Set([4, 7, 9]), 7)], [4, 9]);
    assert.deepEqual([...heardOf(new Set([4, 9]), 2)], [4, 9], "one never unheard changes nothing");
    assert.deepEqual([...heardOf(new Set(), 3)], []);
  });

  // A row's speaker glyph is a toggle: a click on the row being said stops it, on any other plays it.
  it("stops the summary being said with a click on its own glyph, and plays any other row's", () => {
    assert.equal(replayAction({ playing: 7, index: 7 }), "stop");
    assert.equal(replayAction({ playing: 7, index: 9 }), "play", "another row cuts in");
    assert.equal(replayAction({ playing: null, index: 7 }), "play");
    assert.equal(replayAction({ playing: 0, index: 0 }), "stop", "row 0 is a row");
  });

  // The User, 2026-12-14: back from another VT, a click on the page started the
  // summaries that had waited, the pill said "Speaking..." and nothing was heard; a second click on
  // a row's glyph, on a fresh context, was heard. A context the browser held back is never resumed:
  // the press, or the page coming into view or focus, restarts what was said on a fresh one.
  it("restarts on a fresh context when the browser held the page's sound back, and never resumes that context", () => {
    assert.equal(unlockAction({ held: true, context: true, speech: true }), "renew");
    assert.equal(unlockAction({ held: true, context: true, speech: false }), "renew", "a glyph's summary with Speech off too");
    assert.equal(unlockAction({ held: false, context: true, speech: false }), "wake");
    assert.equal(unlockAction({ held: false, context: false, speech: true }), "wake");
    assert.equal(unlockAction({ held: false, context: false, speech: false }), "none");
  });

  it("titles a row's speaker glyph by what a click on it does", () => {
    assert.equal(replayTitle({ playing: true, unheard: true }), "Stop the spoken summary");
    assert.equal(replayTitle({ playing: false, unheard: true }), "Not played: you were speaking. Play it");
    assert.equal(replayTitle({}), "Play the spoken summary again");
  });

  it("gives Esc to the settings sheet before anything else while it is down", () => {
    assert.equal(escapeAction({ sheet: true, dictating: true, playing: true }), "sheet");
    assert.equal(escapeAction({ sheet: false, dictating: true }), "abort");
    assert.equal(escapeAction({ sheet: true }), "sheet", "with nothing else going");
  });

  it("offers the voices the server speaks in, by accent and sex, and steps through a pair round", () => {
    assert.deepEqual(SPEAK_VOICES, VOICES, "the page's voices are the server's");
    assert.equal(SPEAK_VOICES.length, 28);
    assert.deepEqual(voiceOf("af_heart"), { accent: "US", sex: "female", name: "Heart" });
    assert.deepEqual(voiceOf("bm_george"), { accent: "UK", sex: "male", name: "George" });
    assert.deepEqual(voicesOf("UK", "female"), ["bf_alice", "bf_emma", "bf_isabella", "bf_lily"]);
    assert.deepEqual(["US female", "US male", "UK female", "UK male"].map((pair) => voicesOf(...pair.split(" ")).length), [11, 9, 4, 4]);
    assert.equal(stepVoice("af_heart", 1), "af_jessica");
    assert.equal(stepVoice("af_heart", -1), "af_bella");
    assert.equal(stepVoice("bm_lewis", 1), "bm_daniel", "round from the last to the first");
    assert.equal(stepVoice("bm_daniel", -1), "bm_lewis", "and back");
    assert.equal(stepVoice("am_santa", 1), "am_adam", "never into another pair");
  });

  it("has a Dictation switch whose line says, before it is turned on, what it installs, how big, and that the audio stays here", () => {
    assert.equal(dictationSwitch(null), null, "nothing before the server says");
    const off = dictationSwitch({ ...voiceOn, on: false, state: "off", installed: false });
    assert.equal(off.on, false);
    assert.equal(off.what, "Speech to text on this machine, the audio never leaves it. The first click on Dictate installs it, about 2.1 GB");
    assert.equal(DICTATION_SIZE, "about 2.1 GB", "the size measured on disk");
    assert.deepEqual(dictationSwitch({ ...voiceOn, on: false, state: "off", installed: true }), { on: false, what: "Speech to text on this machine, the audio never leaves it. Installed here already" }, "off keeps an install, and says so");
    assert.deepEqual(dictationSwitch({ ...voiceOn, state: "uninstalled" }), { on: true, what: "English — ask the Leader to change it. The first click on Dictate installs it, about 2.1 GB" }, "the install waits for the first press");
    assert.deepEqual(dictationSwitch({ ...voiceOn, state: "installing", detail: "1/4" }), { on: true, what: "Being installed on this machine" });
    assert.deepEqual(dictationSwitch({ ...voiceOn, state: "failed", detail: "no network" }), { on: true, what: "Could not be installed — the voice pill retries" });
    assert.deepEqual(dictationSwitch(voiceOn), { on: true, what: "English — ask the Leader to change it" });
  });

  it("says in that line, once dictation is on, the language it listens for, and none while it is off", () => {
    assert.equal(dictationSwitch({ ...voiceOn, language: "pl" }).what, "Polish — ask the Leader to change it", "the language by its English name");
    assert.equal(dictationSwitch({ ...voiceOn, language: "" }).what, "English — ask the Leader to change it", "no language is English");
    assert.equal(dictationSwitch({ ...voiceOn, language: "not a code!" }).what, "not a code! — ask the Leader to change it", "a code with no name as it is");
    assert.doesNotMatch(dictationSwitch({ ...voiceOn, on: false, state: "off", language: "pl", installed: true }).what, /Polish|English|Leader/, "off names no language");
  });
});

describe("a dictation cut at pauses", () => {
  // Levels per 30 ms: speech at -20 dBFS, a pause at -60 from `from` for `frames`.
  const speech = (length, pauses = []) => {
    const levels = Array.from({ length }, (_, at) => -20 + (at % 3));
    for (const [from, frames] of pauses) for (let at = from; at < from + frames; at += 1) levels[at] = -60;
    return levels;
  };

  it("never cuts before 20 s, and cuts in the middle of the first pause after it", () => {
    assert.equal(CUT_FROM, 667);
    assert.equal(pauseCut(speech(CUT_FROM - 1, [[100, 40]])), -1, "too short to cut, pause or not");
    assert.equal(pauseCut(speech(CUT_FROM + 50, [[100, 40]])), -1, "a pause before 20 s is not one to cut at");
    assert.equal(pauseCut(speech(800, [[100, 40], [700, 20], [760, 20]])), 700 + PAUSE_FRAMES / 2);
    assert.equal(pauseCut(speech(705, [[700, 5]])), -1, "a pause shorter than PAUSE_FRAMES is a breath, not a pause");
  });

  it("cuts a pause that began before 20 s once its middle is past it", () => {
    assert.equal(pauseCut(speech(CUT_FROM + 20, [[CUT_FROM - 10, 30]])), CUT_FROM);
  });

  it("hears quiet against the stretch's own loud speech, so a loud speaker in a noisy room still has pauses", () => {
    const loud = speech(800).map((level) => level + 15);
    for (let at = 680; at < 710; at += 1) loud[at] = -3 - QUIET_DB + 1;
    for (let at = 720; at < 740; at += 1) loud[at] = -30;
    assert.equal(pauseCut(loud), 720 + PAUSE_FRAMES / 2, "a dip less than QUIET_DB under the speech is no pause");
    assert.equal(pauseCut(speech(800, [[700, 20]]).map((level) => level - 30)), 700 + PAUSE_FRAMES / 2, "a quiet speaker the same");
  });

  it("with no pause by 30 s, cuts at the quietest moment after 20 s, so a stretch is one Whisper window", () => {
    assert.equal(CUT_BY * 30 < 30_000, true);
    assert.equal(pauseCut(speech(CUT_BY - 1)), -1);
    const steady = speech(CUT_BY);
    for (let at = 850; at < 850 + PAUSE_FRAMES; at += 1) steady[at] = -30;
    assert.equal(pauseCut(steady), 850 + PAUSE_FRAMES / 2);
  });
});

describe("the voice pill's fill", () => {
  it("moves from what is done at the pace guessed, steadily, held short of the end of the stretch being worked on, and never back", () => {
    const progress = { done: 0.2, upto: 0.5, pace: 0.1 };
    const near = (a, b) => Math.abs(a - b) < 1e-9;
    assert.equal(fillOf(null, 1000), 0);
    assert.equal(fillOf(progress, 0), 0.2);
    assert.ok(near(fillOf(progress, 1000), 0.3) && near(fillOf(progress, 2000), 0.4), "the same speed near the end as at the start");
    assert.ok(near(fillOf(progress, 60_000), 0.2 + FILL_SHORT * 0.3), "held short of the stretch's end until the work says it is done");
    assert.equal(FILL_SHORT, 0.9);
    assert.equal(fillOf({ done: 0.5, upto: 0.5, pace: 0.1 }, 1000), 0.5);
    assert.equal(fillOf({ done: 0.1, upto: 0.5, pace: 0 }, 0, 0.4), 0.4, "never back");
  });

  it("while listening, is as full as the voice is loud: empty in silence, full when loud, up at once and down a step a block", () => {
    const near = (a, b) => Math.abs(a - b) < 1e-9;
    assert.deepEqual([METER_FLOOR, METER_TOP, METER_FALL], [-55, -15, 0.15]);
    assert.equal(meterOf(-Infinity), 0, "a block of silence is log10(0)");
    assert.equal(meterOf(-70), 0);
    assert.equal(meterOf(-5), 1);
    assert.ok(near(meterOf(-35), 0.5), "a voice at a normal distance fills it about half");
    assert.equal(meterOf(-15, 0.2), 1, "up at once");
    assert.ok(near(meterOf(-Infinity, 1), 1 - METER_FALL) && near(meterOf(-Infinity, 0.1), 0), "down at most a step a block, and never below empty");
    assert.ok(near(meterOf(-35, 0.55), 0.5), "a level a little below what it shows is taken as it is");
  });
});
