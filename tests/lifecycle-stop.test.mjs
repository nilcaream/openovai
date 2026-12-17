// The lifecycle, the endings: the page's STOP, a call stop that waits, park, retire, a signal to
// the chat — a server stop that parks first — and what admin mode left behind.
//
// The fixture is tests/lifecycle-helpers.mjs. Every mutation in
// tests/mutations-lifecycle-stop.json names the check it was written to redden.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { SERVER, append as appendRow, read } from "../lib/chat/conversation.mjs";
import { subscribe } from "../lib/chat/events.mjs";
import { userFrame } from "../lib/chat/frames.mjs";
import { ADMIN_FILE } from "../lib/admin.mjs";
import { BODY_CLOSING, CARD_TIMEOUT, SUBAGENT_CARD_TIMEOUT, adminTold, changeSettings, changedKeys, deliver, parkRoom, rereadConfig, settingsIn, tick, undelivered, speechOn } from "../lib/chat/lifecycle.mjs";
import { answerRule, askedFor, parkRule, ruleAskedFor, rulesPending } from "../lib/chat/permissions.mjs";
import * as quota from "../lib/chat/quota.mjs";
import * as releases from "../lib/chat/releases.mjs";
import * as speech from "../lib/chat/speech.mjs";
import * as voice from "../lib/chat/voice.mjs";
import { USAGE_TICK, askDefaults } from "../lib/chat/server.mjs";
import { RELEASES } from "../lib/release.mjs";
import { INTERRUPT_PATIENCE, end, endEvery, recordOf, running, tell } from "../lib/chat/session.mjs";
import { IGNORED_DEFAULTS, LEDGER, deskFile, hire } from "../lib/desks.mjs";
import { CONFIG_FILE } from "../lib/seed.mjs";
import { readSettings, writeSettings } from "../lib/settings.mjs";
import { alive, heardIn, queuesHeardIn, installed, notesIn, pageCookie, pidsIn, post as postPlain, readLog, remove, runToolLater, secretsIn, startChat, stopChat, waitFor, waitForAddress, writeStandIn } from "./helpers.mjs";

import { setup, LEADER, WORKER, OTHER, WORKER_MODEL, MINUTE, panel, base, instance, standIn, unexpected, options, configOf, said, chat, server, url, seatUp, spawnedBy, page, call, tool, asked, told, stillRunning, gone, callsThen, writesDesk, deskOf, sessionsListed, settle, pair, awake } from "./lifecycle-helpers.mjs";

let now = Date.now();
// Ann is hired before the first check: these checks start her without a hire of their own, as
// they did when they ran after the ones that hire her.
setup("lifecycle-stop-test", () => now, { hired: [WORKER, OTHER] });

// ---------------------------------------------------------------------------------------------

describe("the page's STOP", () => {
  let paul = null;

  after(async () => {
    await endEvery(500);
  });

  it("interrupts the turn and nothing else: the process stays, the next frame goes in", async () => {
    // Only long enough that the turn is still running when the stop lands. The check waits for
    // the turn below before it posts, so this has one localhost POST to outlast, not five seconds
    // of guessing.
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_SLOW: "1000" });
    const first = tell(WORKER, userFrame("slow"));
    tell(WORKER, userFrame("next"));
    await told(paul.log, 1);
    const stopped = await page("POST", `/sessions/${WORKER}/stop`);
    assert.deepEqual(JSON.parse(stopped.body), { interrupted: true });
    assert.deepEqual(await first.answered, { interrupted: true, text: "interrupted" });
    assert.ok(alive(pidsIn(paul.log)[0]));
    assert.equal(running(WORKER), true);
    assert.deepEqual(await told(paul.log, 2), ["<user>slow</user>", "<user>next</user>"]);
    assert.ok(notesIn(paul.log).some(([label]) => label === "interrupt"));
    assert.ok(notesIn(paul.log).some(([label, rest]) => label === "interrupted" && rest === "<user>slow</user>"));
    // Not ending either: the same process answers what comes after.
    assert.equal(recordOf(WORKER).ending, null);
    assert.equal((await tell(WORKER, userFrame("after")).answered).text, "a reply");
    assert.equal(pidsIn(paul.log).length, 1);
    assert.ok(alive(pidsIn(paul.log)[0]));
  });

  it("answers false when nothing was running", async () => {
    await told(paul.log, 2);
    await waitFor(() => (recordOf(WORKER).turn === null ? true : null));
    assert.deepEqual(JSON.parse((await page("POST", `/sessions/${WORKER}/stop`)).body), { interrupted: false });
  });
});

// A call stop is inside a turn, so the idle clocks never see it: the wait on a button is its own
// clock, from the park time, and it reaches the Leader once.
describe("a call stop that waits", () => {
  let martin = null;
  let paul = null;
  const KNOBS = { OPENOVAI_STAND_IN_ASKS: "Bash", OPENOVAI_STAND_IN_ASKS_INPUT: "git push", OPENOVAI_STAND_IN_WAITS: "600000" };

  after(async () => {
    await endEvery(500);
  });

  async function stopParked(seat = WORKER) {
    const stops = await waitFor(async () => {
      const { permissions } = JSON.parse((await page("GET", `/sessions/${seat}/permissions`)).body);
      return permissions.length > 0 ? permissions : null;
    });
    assert.ok(stops !== null, "no call stop was parked");
    return stops[0];
  }

  it("the Leader is told once when a Worker's card times out: at ten minutes, the call as made, and not again at twenty", async () => {
    ({ martin, paul } = await pair(KNOBS));
    await awake(LEADER);
    const from = now;
    const asking_ = tell(WORKER, userFrame("push it"));
    await stopParked();
    now = from + 9 * MINUTE;
    tick(chat);
    tick(chat);
    await settle();
    assert.deepEqual(heardIn(martin.log), ["<user>stay awake</user>"]);
    now = from + 10 * MINUTE;
    tick(chat);
    assert.equal((await told(martin.log, 2)).at(-1), `<server-event type="permission" who="${WORKER}" minutes="10">Bash: git push</server-event>`);
    await asking_.answered;
    now = from + 20 * MINUTE;
    tick(chat);
    tick(chat);
    await settle();
    // The Worker's turn ended with the Deny, so its idle clock runs from there: that event is its own.
    assert.equal(heardIn(martin.log).filter((frame) => frame.includes('type="permission"')).length, 1, heardIn(martin.log).join("\n"));
    assert.equal(running(WORKER), true, "the timeout ended the seat");
  });

  it("the Leader's own card that times out is not reported to it", async () => {
    ({ martin, paul } = await pair({}, { ...KNOBS, OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ name: "Bash", input: { command: "git push" } }]]) }));
    const from = now;
    const asking_ = tell(LEADER, userFrame("push it"));
    await stopParked(LEADER);
    now = from + 10 * MINUTE;
    tick(chat);
    assert.equal((await asking_.answered).text, `I was told deny: ${chat.config.user}, the person who answers permission cards on the ovai page, did not answer this card within 10 minutes, so it was denied: try something else.`);
    await settle();
    assert.ok(!heardIn(martin.log).some((frame) => frame.includes('type="permission"')), heardIn(martin.log).join("\n"));
  });

  it("answered before ten minutes: the Leader is never told", async () => {
    ({ martin, paul } = await pair(KNOBS));
    await awake(LEADER);
    const from = now;
    const asking_ = tell(WORKER, userFrame("push it"));
    const stop = await stopParked();
    now = from + 5 * MINUTE;
    tick(chat);
    await page("POST", `/sessions/${WORKER}/permission`, { id: stop.id, decision: "deny", why: "not today" });
    await asking_.answered;
    now = from + 20 * MINUTE;
    tick(chat);
    tick(chat);
    await settle();
    assert.ok(!heardIn(martin.log).some((frame) => frame.includes('type="permission"')), heardIn(martin.log).join("\n"));
  });

  // The panel row is there to explain a gap, so a card answered inside ten seconds draws none;
  // the log says both ends either way.
  async function waitOnCard(seconds) {
    ({ martin, paul } = await pair(KNOBS));
    await awake(LEADER);
    const from = now;
    const rows = panel(instance, WORKER).length;
    const asking_ = tell(WORKER, userFrame("push it"));
    const stop = await stopParked();
    now = from + seconds * 1000;
    await page("POST", `/sessions/${WORKER}/permission`, { id: stop.id, decision: "deny", why: "not today" });
    await asking_.answered;
    return () => panel(instance, WORKER).slice(rows).find((row) => row.from === SERVER && row.text.startsWith("Waited ")) ?? null;
  }

  it("a card nobody answers in ten minutes is a Deny that says so, and its row says it timed out", async () => {
    ({ martin, paul } = await pair(KNOBS));
    await awake(LEADER);
    const from = now;
    const rows = panel(instance, WORKER).length;
    const asking_ = tell(WORKER, userFrame("push it"));
    const stop = await stopParked();
    // A Worker's own card is not a subagent's: it waits past the subagent's two minutes.
    now = from + (SUBAGENT_CARD_TIMEOUT + 1) * MINUTE;
    tick(chat);
    now = from + CARD_TIMEOUT * MINUTE - 1000;
    tick(chat);
    await settle();
    assert.equal(askedFor(WORKER, stop.id)?.tool, "Bash", "the card went before its time");
    now = from + CARD_TIMEOUT * MINUTE;
    tick(chat);
    assert.equal((await asking_.answered).text, `I was told deny: ${chat.config.user}, the person who answers permission cards on the ovai page, did not answer this card within 10 minutes, so it was denied: try something else.`);
    const row = await waitFor(() => panel(instance, WORKER).slice(rows).find((one) => one.from === SERVER && one.text.startsWith("Waited ")) ?? null);
    assert.equal(row?.text, "Waited 600 seconds for permission, timed out: Bash: git push");
    const { permissions } = JSON.parse((await page("GET", `/sessions/${WORKER}/permissions`)).body);
    assert.deepEqual(permissions, []);
  });

  it("a subagent's card is a Deny at two minutes, and the Leader is told with minutes=\"2\"", async () => {
    ({ martin, paul } = await pair({ ...KNOBS, OPENOVAI_STAND_IN_AGENT_ID: "a1b2c3" }));
    await awake(LEADER);
    const from = now;
    const rows = panel(instance, WORKER).length;
    const asking_ = tell(WORKER, userFrame("push it"));
    const stop = await stopParked();
    now = from + SUBAGENT_CARD_TIMEOUT * MINUTE - 1000;
    tick(chat);
    await settle();
    assert.equal(askedFor(WORKER, stop.id)?.agent?.id, "a1b2c3", "the card went before its time, or is not a subagent's");
    now = from + SUBAGENT_CARD_TIMEOUT * MINUTE;
    tick(chat);
    assert.equal((await asking_.answered).text, `I was told deny: ${chat.config.user}, the person who answers permission cards on the ovai page, did not answer this card within 2 minutes, so it was denied: try something else.`);
    const row = await waitFor(() => panel(instance, WORKER).slice(rows).find((one) => one.from === SERVER && one.text.startsWith("Waited ")) ?? null);
    assert.equal(row?.text, "Waited 120 seconds for permission, timed out: Bash: git push");
    const event = `<server-event type="permission" who="${WORKER}" minutes="2">Bash: git push</server-event>`;
    assert.ok(await waitFor(() => (heardIn(martin.log).includes(event) ? true : null)), heardIn(martin.log).join("\n"));
  });

  it("a card answered before ten minutes is not answered again when they are up", async () => {
    ({ martin, paul } = await pair(KNOBS));
    await awake(LEADER);
    const from = now;
    const rows = panel(instance, WORKER).length;
    const asking_ = tell(WORKER, userFrame("push it"));
    const stop = await stopParked();
    now = from + 9 * MINUTE;
    await page("POST", `/sessions/${WORKER}/permission`, { id: stop.id, decision: "deny", why: "not today" });
    assert.equal((await asking_.answered).text, `I was told deny: ${chat.config.user} denied this call on the panel: "not today"`);
    now = from + 20 * MINUTE;
    tick(chat);
    await settle();
    assert.ok(!notesIn(paul.log).some(([, rest]) => typeof rest === "string" && rest.includes("did not answer this card")), readLog(paul.log));
    assert.ok(!panel(instance, WORKER).slice(rows).some((row) => row.from === SERVER && row.text.includes("timed out")), "an answered card drew a timed-out row");
  });

  it("a rule card never times out", async () => {
    const id = parkRule(LEADER, { rule: "Bash(git push:*)", why: "to push", from: WORKER }, now);
    now += 60 * MINUTE;
    tick(chat);
    assert.equal(ruleAskedFor(LEADER, id)?.rule, "Bash(git push:*)");
    answerRule(LEADER, id);
  });

  it("a card answered at nine seconds leaves no row on the panel", async () => {
    const waited = await waitOnCard(9);
    await settle();
    assert.equal(waited(), null, "a wait under ten seconds drew a row");
  });

  it("a card answered at ten seconds says so on the panel", async () => {
    const waited = await waitOnCard(10);
    const row = await waitFor(waited);
    assert.equal(row?.text, "Waited 10 seconds for permission: Bash: git push");
  });

  // The Leader's panel says the wait the same way, and draws no line for the call the card came
  // on: the Leader's calls have no rows, only the tool line, which says this one while the card
  // stands, and the wait row names it once answered. A line here would outlive the turn.
  it("says the wait on the Leader's panel too, and draws no line for the call it waited on", async () => {
    ({ martin, paul } = await pair({}, { ...KNOBS, OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ name: "Bash", input: { command: "git push" } }]]) }));
    const from = now;
    const rows = panel(instance, LEADER).length;
    const asking_ = tell(LEADER, userFrame("push it"));
    const stop = await stopParked(LEADER);
    now = from + 10 * 1000;
    await page("POST", `/sessions/${LEADER}/permission`, { id: stop.id, decision: "deny", why: "not today" });
    await asking_.answered;
    const waited = await waitFor(() => panel(instance, LEADER).slice(rows).find((row) => row.from === SERVER && row.text.startsWith("Waited ")) ?? null);
    assert.equal(waited?.text, "Waited 10 seconds for permission: Bash: git push");
    await settle();
    const drawn = panel(instance, LEADER).slice(rows);
    assert.deepEqual(drawn.filter((row) => row.line !== undefined), [], `the lines on the Leader's panel: ${JSON.stringify(drawn)}`);
  });
});

// ovai's own cards for the default rules the settings hold nowhere: raised at start on the
// Leader's panel, one per rule, answered by the recommended list or Ignore, and told to nobody.
describe("the default rules asked on cards", () => {
  let kept = null;
  const ignored = () => path.join(instance, IGNORED_DEFAULTS);
  const cleared = () => {
    for (const { id } of rulesPending(LEADER)) {
      answerRule(LEADER, id);
    }
  };
  before(() => {
    kept = readSettings(instance);
  });
  after(() => {
    cleared();
    writeSettings(instance, kept);
    fs.rmSync(ignored(), { force: true });
  });

  it("asks nothing of settings that hold every default", () => {
    cleared();
    assert.deepEqual(askDefaults(chat), []);
  });

  it("raises one card per default the settings lack, once, and settles a press on it for nobody's ears", async () => {
    cleared();
    const without = (list, gone) => (kept.permissions[list] ?? []).filter((rule) => !gone.includes(rule));
    writeSettings(instance, { ...kept, permissions: { ...kept.permissions, allow: without("allow", ["Bash(curl:*)"]), deny: without("deny", ["Bash(sudo:*)", "Bash(ssh:*)"]) } });
    assert.equal(askDefaults(chat).length, 3);
    assert.deepEqual(askDefaults(chat), []);
    const { permissions } = JSON.parse((await page("GET", `/sessions/${LEADER}/permissions`)).body);
    const card = (rule) => permissions.find((shown) => shown.rule === rule);
    assert.equal(card("Bash(sudo:*)").kind, "default");
    assert.equal(card("Bash(sudo:*)").list, "deny");
    assert.equal(card("Bash(curl:*)").list, "allow");

    const wasRunning = running(LEADER);
    assert.equal((await page("POST", `/sessions/${LEADER}/permission`, { id: card("Bash(sudo:*)").id, decision: "allow" })).status, 400);
    assert.equal((await page("POST", `/sessions/${LEADER}/permission`, { id: card("Bash(sudo:*)").id, decision: "deny" })).status, 200);
    assert.equal(readSettings(instance).permissions.deny.includes("Bash(sudo:*)"), true);
    assert.match(fs.readFileSync(path.join(instance, LEDGER), "utf8"), /`Bash\(sudo:\*\)` \(deny\)/);
    assert.equal((await page("POST", `/sessions/${LEADER}/permission`, { id: card("Bash(ssh:*)").id, decision: "ignore" })).status, 200);
    assert.equal(readSettings(instance).permissions.deny.includes("Bash(ssh:*)"), false);
    assert.deepEqual(JSON.parse(fs.readFileSync(ignored(), "utf8")), [{ list: "deny", rule: "Bash(ssh:*)" }]);
    assert.equal(running(LEADER), wasRunning);

    // The next start: the card left unanswered comes back, the ignored one does not.
    cleared();
    askDefaults(chat);
    assert.deepEqual(rulesPending(LEADER).map(({ rule }) => rule), ["Bash(curl:*)"]);
  });
});

// A message queued behind a Worker's last turn, before it stops itself, is never read: the sender
// is told, with the words, and its panel says so.
describe("a message to a Worker that stops before reading it", () => {
  after(async () => {
    await endEvery(500);
  });

  it("goes back to the sender as an undelivered event with the words, and a row on its panel", async () => {
    const { martin } = await pair({ OPENOVAI_STAND_IN_SLOW: "1500", ...writesDesk('type="closing"') });
    const logged = said.length;
    assert.equal((await tool(martin.secret, "stop_worker", { name: WORKER })).refused, false);
    await waitFor(() => (recordOf(WORKER)?.turn !== null ? true : null));
    const sent = await tool(martin.secret, "message", { to: WORKER, text: "one more order" });
    assert.equal(sent.text, `sent to ${WORKER}`);
    assert.equal(recordOf(WORKER).ending, null, "the Worker was already ending: not the case measured");
    assert.ok(await gone(WORKER), `${WORKER} did not stop`);
    const frame = `<server-event type="undelivered" to="${WORKER}">one more order</server-event>`;
    assert.ok(await waitFor(() => (heardIn(martin.log).includes(frame) ? true : null)), heardIn(martin.log).join("\n"));
    const row = panel(instance, LEADER).find((one) => one.from === SERVER && one.text === `Not delivered: ${WORKER} stopped before reading ${LEADER}'s message`);
    assert.ok(row !== undefined, JSON.stringify(panel(instance, LEADER).slice(-5)));
    // The log names the frame when it waits and when it is answered unread, and the event that
    // goes back to a sender with no process.
    const lines = said.slice(logged);
    assert.ok(lines.some((line) => new RegExp(`^queued ${WORKER} - message from ${LEADER} #\\d+, \\d+ waiting$`).test(line)), lines.join("\n"));
    assert.ok(lines.some((line) => new RegExp(`^unread ${WORKER} - message from ${LEADER} #\\d+$`).test(line)), lines.join("\n"));
  });

  it("is named in the row by what it was: a seat's message, the User's line, an event", () => {
    assert.equal(undelivered(WORKER, { kind: "message", from: LEADER, event: null }), `Not delivered: ${WORKER} stopped before reading ${LEADER}'s message`);
    assert.equal(undelivered(LEADER, { kind: "user", from: null, event: null }), `Not delivered: ${LEADER} stopped before reading your line`);
    assert.equal(undelivered(LEADER, { kind: "server-event", from: null, event: "idle" }), `Not delivered: ${LEADER} stopped before reading the idle event`);
    assert.equal(undelivered(LEADER), `Not delivered: ${LEADER} stopped before reading it`);
  });
});

describe("park", () => {
  let martin = null;
  let paul = null;

  after(async () => {
    await endEvery(500);
  });

  function hhmm(at) {
    const when = new Date(at);
    return `${String(when.getHours()).padStart(2, "0")}:${String(when.getMinutes()).padStart(2, "0")}`;
  }

  it("interrupts when asked, waits for the stops, ends the rest at the deadline, and leaves the Leader's turn alone", async () => {
    ({ martin, paul } = await pair({ OPENOVAI_STAND_IN_SLOW: "1000", ...writesDesk('why="park"') }, { OPENOVAI_STAND_IN_SLOW: "3500" }));
    const ann = await seatUp(OTHER);
    const leaderTurn = tell(LEADER, userFrame("thinking"));
    const leaderBusy = stillRunning(leaderTurn);
    const paulTurn = tell(WORKER, userFrame("busy"));
    await told(paul.log, 1);
    await told(martin.log, 1);
    const logged = said.length;
    const parked = tool(martin.secret, "park", { interrupt: true, deadline: 5 });
    assert.deepEqual(await paulTurn.answered, { interrupted: true, text: "interrupted" });
    assert.ok(await gone(WORKER), `${WORKER} did not stop`);
    const labels = notesIn(paul.log).map(([label]) => label);
    assert.ok(labels.indexOf("interrupt") < labels.lastIndexOf("heard"), labels.join(","));
    assert.equal(heardIn(paul.log).at(-1), `<server-event type="closing" why="park" deadline="5" interrupted="true">${BODY_CLOSING("park", true, null)}</server-event>`);
    assert.ok(notesIn(paul.log).some(([label, rest]) => label === "tool" && rest.startsWith("write_desk -> ")), readLog(paul.log));
    assert.deepEqual(await told(ann.log, 1), [`<server-event type="closing" why="park" deadline="5" interrupted="true">${BODY_CLOSING("park", true, null)}</server-event>`]);
    await settle(400);
    assert.equal(running(OTHER), true, "ended before the deadline");
    const written = hhmm(now);
    now += 5000;
    assert.ok(await gone(OTHER), `${OTHER} was not ended at the deadline`);
    const result = await parked;
    assert.equal(leaderBusy(), true, "the Leader's turn ended before the park did, so nothing below proves it was left alone");
    assert.equal(result.refused, false, result.text);
    assert.ok(result.text.startsWith("parked: "), result.text);
    assert.ok(said.slice(logged).includes(`parking - - 2 sessions: ${WORKER}, ${OTHER} told, deadline 5 s, interrupt`), said.slice(logged).join("\n"));
    assert.ok(said.slice(logged).includes(`parked - - ${result.text.replace(/^parked: /, "")}`), said.slice(logged).join("\n"));
    assert.ok(result.text.includes(`${WORKER} stopped (desk ${written})`), result.text);
    assert.ok(result.text.includes(`${OTHER} ended at the deadline (no desk written)`), result.text);
    assert.ok(!notesIn(martin.log).some(([label]) => label === "interrupt"), "the Leader was interrupted");
    assert.deepEqual(heardIn(martin.log), ["<user>thinking</user>"]);
    assert.equal(running(LEADER), true);
    const leaderAnswered = await leaderTurn.answered;
    assert.equal(leaderAnswered.text, "a reply");
    assert.equal(leaderAnswered.interrupted, undefined);
  });

  // What a server stop tells the page at its end: whom the park ended at the deadline, and the
  // desk each had then.
  it("answers whom it ended at the deadline, with the desk each had, besides its words", async () => {
    ({ martin, paul } = await pair());
    await end(WORKER, 500);
    await seatUp(OTHER);
    const parked = parkRoom(chat, { deadline: 5 });
    await settle(400);
    now += 5000;
    const result = await parked;
    assert.equal(result.text, `parked: ${OTHER} ended at the deadline (no desk written)`);
    assert.deepEqual(result.ended, [{ seat: OTHER, desk: "no desk written" }]);
    assert.deepEqual((await parkRoom(chat, { deadline: 5 })).ended, [], "nobody running is nobody ended");
  });

  it("with no deadline has the instance's ceiling, says who it ended there, and the flag clears on every exit", async () => {
    ({ martin, paul } = await pair());
    await end(WORKER, 500);
    const ann = await seatUp(OTHER);
    const began = now;
    const logged = said.length;
    const parked = tool(martin.secret, "park", {});
    assert.deepEqual(await told(ann.log, 1), [`<server-event type="closing" why="park">${BODY_CLOSING("park", false, null)}</server-event>`]);
    await settle(400);
    assert.equal(running(OTHER), true);
    assert.deepEqual(await tool(martin.secret, "park", {}), { text: "already parking", refused: true, error: null });
    // The page's restart and update park too, and would end the desks being written: refused while
    // this park runs. On port 0, so a refusal that is not this one starts no helper either.
    const port = chat.config.port;
    chat.config.port = 0;
    try {
      for (const what of ["restart", "update"]) {
        const answered = await page("POST", `/${what}`);
        assert.equal(answered.status, 409, answered.body);
        assert.equal(JSON.parse(answered.body).error, `a ${what} waits while the room parks: the sessions are writing their desks`);
      }
    } finally {
      chat.config.port = port;
    }
    now = began + 29 * MINUTE;
    await settle(400);
    assert.equal(running(OTHER), true, "ended before the ceiling");
    now = began + 30 * MINUTE;
    assert.ok(await gone(OTHER), `${OTHER} was not ended at the ceiling`);
    const result = await parked;
    assert.deepEqual(result, { text: `parked: ${OTHER} ended at the deadline (no desk written)`, refused: false, error: null });
    // The park says in the log who it told and with what deadline, and then how it went.
    assert.deepEqual(
      said.slice(logged).filter((line) => line.startsWith("parking ") || line.startsWith("parked ")),
      [`parking - - 1 session: ${OTHER} told, deadline 1800 s`, "parked - - refused: already parking", `parked ${OTHER} - at the deadline, no desk written`, `parked - - ${OTHER} ended at the deadline (no desk written)`],
    );
    // Right after: not "already parking".
    assert.deepEqual(await tool(martin.secret, "park", {}), { text: "parked: nobody was running", refused: false, error: null });
    // A park that throws mid-way clears the flag too.
    await assert.rejects(
      parkRoom(
        {
          ...chat,
          config: {
            get park() {
              throw new Error("the settings blew up");
            },
          },
        },
        {},
      ),
      /the settings blew up/,
    );
    assert.deepEqual(await tool(martin.secret, "park", {}), { text: "parked: nobody was running", refused: false, error: null });
  });
});

// The other end of a hire: a Worker whose round is done is retired by the Leader, and its
// directory goes under archive/ whole. Refused as values, in the order the tool says; nothing is
// ended for it — a running Worker is stopped first, by park or by itself.
describe("retire", () => {
  let martin = null;
  let paul = null;

  after(async () => {
    await endEvery(500);
  });

  function archived(name, title) {
    return path.join(instance, "archive", `${new Date().toISOString().slice(0, 10)}-${name}-${title}`);
  }

  it("retire refuses a name that is not one, and the Leader's own", async () => {
    ({ martin, paul } = await pair());
    assert.deepEqual(await tool(martin.secret, "retire", { name: "not a name" }), { text: '"not a name" is not a name here', refused: true, error: null });
    assert.deepEqual(await tool(martin.secret, "retire", {}), { text: "retire: name is required", refused: true, error: null });
    assert.deepEqual(await tool(martin.secret, "retire", { name: LEADER }), { text: `${LEADER} is the Leader`, refused: true, error: null });
    assert.ok(fs.existsSync(deskFile(instance, LEADER)));
  });

  it("retire refuses a name with no desk, and files nothing for it", async () => {
    assert.equal(fs.existsSync(deskFile(instance, "Zed")), false);
    assert.deepEqual(await tool(martin.secret, "retire", { name: "Zed" }), { text: "Zed has no desk here", refused: true, error: null });
    assert.equal(fs.existsSync(archived("Zed", "")), false);
    assert.equal(fs.existsSync(path.join(instance, "archive", `${new Date().toISOString().slice(0, 10)}-Zed`)), false);
  });

  it("retire refuses a running Worker and ends nothing", async () => {
    assert.equal(running(WORKER), true);
    assert.deepEqual(await tool(martin.secret, "retire", { name: WORKER }), { text: `${WORKER} is running; stop it first`, refused: true, error: null });
    await settle(200);
    assert.equal(running(WORKER), true);
    assert.ok(fs.existsSync(deskFile(instance, WORKER)));
  });

  it("retire refuses while the server is stopping", async () => {
    await end(WORKER, 500);
    chat.stopping = true;
    try {
      assert.deepEqual(await tool(martin.secret, "retire", { name: WORKER }), { text: "the server is stopping", refused: true, error: null });
    } finally {
      chat.stopping = false;
    }
    assert.ok(fs.existsSync(deskFile(instance, WORKER)));
  });

  it("retire is the Leader's: a Worker is refused and nothing is filed", async () => {
    paul = await seatUp(WORKER);
    const ann = await spawnedBy(OTHER, () => tool(martin.secret, "hire", { name: OTHER }));
    assert.equal(ann.result.refused, false, ann.result.text);
    await end(OTHER, 500);
    assert.deepEqual(await tool(paul.secret, "retire", { name: OTHER }), { text: "retire is not offered to you", refused: true, error: null });
    assert.ok(fs.existsSync(deskFile(instance, OTHER)));
  });

  it("retire files a stopped Worker's desk under archive/, the seat leaves the room and the page, and the name is free again", async () => {
    const ann = await spawnedBy(OTHER, () => tool(martin.secret, "hire", { name: OTHER }));
    assert.equal(ann.result.refused, false, ann.result.text);
    fs.appendFileSync(deskFile(instance, OTHER), "## State\nround done\n");
    const written = await tool(ann.secret, "write_desk", { title: "Ann by the stand-in", status: "done" });
    assert.equal(written.refused, false, written.text);
    // A row on the panel, so there is a conversation to file with the desk.
    const typed = await page("POST", `/sessions/${OTHER}/message`, { text: "well done" });
    assert.equal(typed.status, 200, typed.body);
    await end(OTHER, 500);
    assert.ok((await sessionsListed()).sessions.some((seat) => seat.name === OTHER));
    const rows = read(instance, OTHER);
    assert.ok(rows.some((row) => row.text === "well done"), "nothing on the panel to file");

    const seen = [];
    const unsubscribe = subscribe((event) => seen.push(event));
    let filed;
    try {
      filed = await tool(martin.secret, "retire", { name: OTHER });
    } finally {
      unsubscribe();
    }
    const where = archived(OTHER, "ann-by-the-stand-in");
    assert.deepEqual(filed, { text: `${OTHER} filed under archive/${path.basename(where)}`, refused: false, error: null });
    assert.equal(fs.existsSync(path.join(instance, "desks", OTHER)), false);
    assert.ok(fs.existsSync(path.join(where, "STATE.md")), "the desk was not filed");
    assert.match(fs.readFileSync(path.join(where, "STATE.md"), "utf8"), /round done/);
    // The conversation goes with it, as it was.
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(where, "conversation.json"), "utf8")), rows);
    // The room and the page no longer list the seat, and the page was told without a reload.
    assert.equal((await sessionsListed()).sessions.some((seat) => seat.name === OTHER), false);
    const room = JSON.parse((await tool(martin.secret, "room", {})).text);
    assert.equal(room.seats.some((seat) => seat.name === OTHER), false, JSON.stringify(room));
    const snapshots = seen.filter((event) => event.name === "snapshot");
    assert.equal(snapshots.length, 1, seen.map((event) => event.name).join(","));
    assert.equal(snapshots[0].data.sessions.some((seat) => seat.name === OTHER), false);
    // The name is the roster's again: a hire opens a fresh desk, the filed one untouched.
    const again = await spawnedBy(OTHER, () => tool(martin.secret, "hire", { name: OTHER }));
    assert.deepEqual(again.result, { text: `${OTHER} started on the desk desks/${OTHER} (${WORKER_MODEL})`, refused: false, error: null });
    assert.doesNotMatch(deskOf(OTHER), /round done/);
    assert.match(fs.readFileSync(path.join(where, "STATE.md"), "utf8"), /round done/);
    await end(OTHER, 500);
  });

  // The other end of the hired row: what the Worker ran on, read while the desk is still there to
  // say so, and where the desk went, so the filed round can be found from the log.
  it("writes a retired row with the model it ran on and where the desk went", async () => {
    // On a model of its own, not the workspace's, which is why the desk has to be a new one: the
    // desk is where the model is written down, and a row that reads it once the desk is filed
    // says the workspace's default instead and is wrong.
    assert.notEqual("opus", WORKER_MODEL);
    assert.equal(fs.existsSync(deskFile(instance, "Kit")), false);
    const kit = await spawnedBy("Kit", () => tool(martin.secret, "hire", { name: "Kit", model: "opus" }));
    assert.equal(kit.result.refused, false, kit.result.text);
    await end("Kit", 500);
    const logged = said.length;
    const filed = await tool(martin.secret, "retire", { name: "Kit" });
    assert.equal(filed.refused, false, filed.text);
    const where = filed.text.slice("Kit filed under ".length);
    assert.match(where, /^archive\/\d{4}-\d{2}-\d{2}-Kit/);
    assert.deepEqual(said.slice(logged).filter((line) => line.startsWith("retired ")), [`retired Kit - opus, filed under ${where}`]);
  });

  it("retire drops what the quota gate held for the seat", async () => {
    const ann = await spawnedBy(OTHER, () => tool(martin.secret, "hire", { name: OTHER }));
    assert.equal(ann.result.refused, false, ann.result.text);
    await end(OTHER, 500);
    quota.hold(OTHER, { frame: userFrame("held"), window: "5h", resolve: () => {} });
    assert.equal(quota.held(OTHER).length, 1);
    const filed = await tool(martin.secret, "retire", { name: OTHER });
    assert.equal(filed.refused, false, filed.text);
    assert.deepEqual(quota.held(OTHER), []);
    assert.deepEqual(quota.heldSeats(), []);
  });
});

// The chat as its own process, stopped the way a person stops it: every session is parked over
// the very server that is going, and the process leaves once they have.
describe("a signal to the chat", () => {
  const own = `${base}-own`;
  const ownStandIn = `${base}-own-stand-in`;
  const ownLog = path.join(ownStandIn, "all.txt");
  let child;
  let address = null;

  function ownEnvironment(extra = {}) {
    return {
      ...process.env,
      XDG_DATA_HOME: ownStandIn,
      OPENOVAI_STAND_IN_LOG: ownLog,
      ...extra,
    };
  }

  // What the page sends with a change: its browser's session cookie, and its own origin.
  function signedIn() {
    return { cookie: pageCookie(own, address), origin: address };
  }

  // Start the chat with the Leader and the Workers named running, the stand-ins answering the park
  // frame with write_desk and stop_session after `slow` ms.
  async function roomUp(extra, workers = [WORKER, OTHER]) {
    // A chat a failed check left running would hold this process open through its pipes.
    await stopChat(child);
    // Each room counts its own sessions: the log starts empty.
    fs.rmSync(ownLog, { force: true });
    child = startChat(own, ownEnvironment(extra));
    address = await waitForAddress(child);
    assert.ok(address, `the chat never said where it was listening:\n${child.output}`);
    const page_ = signedIn();
    const woken = await fetch(`${address}/sessions/${LEADER}/message`, {
      method: "POST",
      headers: { ...page_, "content-type": "application/json" },
      body: JSON.stringify({ text: "hello" }),
    });
    assert.equal(woken.status, 200, await woken.text());
    assert.ok(await waitFor(() => secretsIn(ownLog).length > 0), "the Leader was never started");
    const leader = secretsIn(ownLog)[0];
    for (const name of workers) {
      const hired = await postPlain(`${address}/mcp/${leader}`, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "hire", arguments: { name } } });
      assert.equal(JSON.parse(hired.body).result?.isError, undefined, hired.body);
    }
    assert.ok(await waitFor(() => secretsIn(ownLog).length === 1 + workers.length), "the Workers were never started");
    return { page: page_ };
  }

  before(() => {
    remove(own, ownStandIn);
    writeStandIn(ownStandIn);
    installed(options(own));
    const config = configOf(own);
    fs.writeFileSync(path.join(own, CONFIG_FILE), JSON.stringify({ ...config, park: { timeout: 3 } }, null, 2));
  });

  after(async () => {
    await stopChat(child);
    remove(own, ownStandIn);
  });

  it("SIGTERM parks the room, the Leader too, over a server that keeps answering the tools, then exits 0", async () => {
    const { page: page_ } = await roomUp({ OPENOVAI_STAND_IN_SLOW: "1000", ...callsThen("stop_session", '="park"') });
    const pids = pidsIn(ownLog);
    assert.equal(pids.length, 3);
    const closed = new Promise((resolve) => child.once("close", resolve));
    const began = Date.now();
    child.kill("SIGTERM");
    // While the park runs, the page is told to wait — and the MCP route (the stand-ins' own calls,
    // asserted below) is not.
    const refusing = await waitFor(async () => {
      try {
        const answered = await fetch(`${address}/sessions`, { headers: page_ });
        return answered.status === 503 ? await answered.text() : null;
      } catch {
        return null;
      }
    });
    assert.equal(refusing, JSON.stringify({ error: "stopping" }));
    const status = await closed;
    const took = Date.now() - began;
    assert.equal(status, 0, child.output);
    assert.ok(took < (3 + INTERRUPT_PATIENCE / 1000 + 3) * 1000, `took ${took} ms`);
    assert.match(child.output, /^\S+ parking - - 3 sessions: .* told, deadline 3 s, interrupt$/m);
    assert.match(child.output, new RegExp(`^\\S+ parked - - (?!parked: ).*${WORKER} stopped \\(desk \\d\\d:\\d\\d\\).*$`, "m"));
    assert.match(child.output, new RegExp(`^\\S+ parked - - .*${OTHER} stopped \\(desk \\d\\d:\\d\\d\\).*$`, "m"));
    assert.ok(!child.output.includes("ended at the deadline"), child.output);
    // Every seat's process gone is one `stopped` row saying what it ended as, and the server's own
    // going out, naming the signal, is the last row of the run.
    const stoppedRows = child.output.split("\n").filter((line) => line.split(" ")[1] === "stopped").map((line) => line.slice(line.indexOf(" ") + 1));
    assert.deepEqual(stoppedRows.slice(0, 3).sort(), [LEADER, OTHER, WORKER].map((seat) => `stopped ${seat} - park`).sort(), child.output);
    assert.deepEqual(stoppedRows.slice(3), ["stopped - - SIGTERM"], child.output);
    assert.equal(child.output.trimEnd().split("\n").at(-1).slice(-"stopped - - SIGTERM".length), "stopped - - SIGTERM", child.output);
    const notes = notesIn(ownLog);
    const parkFrames = notes.filter(([label, rest]) => label === "heard" && (rest.startsWith('<server-event type="park" interrupted="true"') || (rest.startsWith('<server-event type="closing" why="park"') && rest.includes('interrupted="true"'))));
    assert.equal(parkFrames.length, 3, "not every session was told the park");
    assert.equal(notes.filter(([label, rest]) => label === "tool" && rest.startsWith("write_desk -> ")).length, 3);
    // The Leader stops itself; a Worker is closed once its desk is written, and has no stop of its own.
    assert.equal(notes.filter(([label, rest]) => label === "tool" && rest.startsWith("stop_session -> stopping")).length, 1);
    assert.equal(notes.filter(([label, rest]) => label === "tool" && rest.startsWith("stop_session -> refused: stop_session is not offered to you")).length, 2);
    assert.ok(!notes.some(([label, rest]) => label === "tool" && /-> (failed|refused)/.test(rest) && !rest.startsWith("stop_session -> refused: stop_session is not offered to you")), readLog(ownLog));
    const labels = notes.map(([label]) => label);
    assert.ok(labels.lastIndexOf("heard") < labels.indexOf("left"), "a process ended before it was told the park");
    assert.equal(labels.filter((label) => label === "left").length, 3);
    for (const pid of pids) {
      assert.equal(alive(pid), false, `${pid} is still alive`);
    }
    await assert.rejects(fetch(`${address}/health`));
  });

  // The Leader alone, slower than the patience a session is ended with: the park waits for it as
  // for any other session, so it writes its desk and stops itself rather than being taken down.
  // A page open on the server through its stop reads it as it goes: the sessions running and the
  // seconds they have to write their desks when it begins, then that it has stopped and whom it
  // ended at the deadline, before the stream drops.
  it("SIGTERM tells the page who is writing a desk and for how long, then that it stopped and whom it ended", async () => {
    const { page: page_ } = await roomUp(callsThen("stop_session", '="park"'), [WORKER]);
    const stream = await fetch(`${address}/events`, { headers: page_ });
    assert.equal(stream.status, 200);
    const reading = (async () => {
      const decoder = new TextDecoder();
      let text = "";
      try {
        for await (const chunk of stream.body) text += decoder.decode(chunk, { stream: true });
      } catch {}
      return text;
    })();
    const closed = new Promise((resolve) => child.once("close", resolve));
    child.kill("SIGTERM");
    assert.equal(await closed, 0, child.output);
    const text = await reading;
    const events = (name) =>
      text
        .split("\n\n")
        .filter((block) => new RegExp(`^event: ${name}$`, "m").test(block))
        .map((block) => JSON.parse(block.slice(block.indexOf("data: ") + "data: ".length)));
    const [stopping] = events("stopping");
    assert.deepEqual({ ...stopping, seats: [...stopping.seats].sort() }, { seats: [LEADER, WORKER].sort(), timeout: 3 }, text);
    assert.deepEqual(events("stopped"), [{ ended: [] }], text);
    assert.ok(text.search(/^event: stopping$/m) < text.search(/^event: stopped$/m), text);
  });

  it("SIGTERM waits for the Leader to write its desk and stop, when it is the only one running", async () => {
    await roomUp({ OPENOVAI_STAND_IN_SLOW: "2500", ...callsThen("stop_session", '="park"') }, []);
    const closed = new Promise((resolve) => child.once("close", resolve));
    child.kill("SIGTERM");
    assert.equal(await closed, 0, child.output);
    assert.match(child.output, new RegExp(`^\\S+ parked - - ${LEADER} stopped \\(desk \\d\\d:\\d\\d\\)$`, "m"));
    assert.match(child.output, new RegExp(`^\\S+ stopped ${LEADER} - park$`, "m"));
    const notes = notesIn(ownLog);
    assert.equal(notes.filter(([label, rest]) => label === "tool" && rest.startsWith("write_desk -> ")).length, 1, readLog(ownLog));
    assert.equal(notes.filter(([label, rest]) => label === "tool" && rest.startsWith("stop_session -> stopping")).length, 1, readLog(ownLog));
  });

  it("ovai stop is SIGTERM to the holder of the port, and waits until nothing answers", async () => {
    remove(ownLog);
    await roomUp(callsThen("stop_session", '="park"'));
    const closed = new Promise((resolve) => child.once("close", resolve));
    const stopped = await runToolLater(own, ["stop"], ownEnvironment());
    assert.equal(stopped.status, 0, stopped.stderr);
    assert.match(stopped.stdout, new RegExp(`^Stopping the server at ${address.replace(/[.]/g, "\\.")} \\(pid ${child.pid}\\)\\.$`, "m"));
    // Whether the sessions were still there when the port went dark is a race the server wins
    // more often than not; when it did not, the line says how long they took.
    assert.match(stopped.stdout, /^Stopped( \(sessions gone after \d+\.\d seconds\))?\.$/m);
    assert.equal(await closed, 0, child.output);
    assert.match(child.output, /^\S+ parking - - 3 sessions: .* told, deadline 3 s, interrupt$/m);
    assert.equal(notesIn(ownLog).filter(([label]) => label === "left").length, 3);
    await assert.rejects(fetch(`${address}/health`));
  });

  // The server's own stop read the park timeout from the configuration it started with, so a
  // timeout changed while it ran was not the one a SIGTERM parked on.
  it("SIGTERM parks on the timeout openovai.json holds now, not the one the server started with", async () => {
    const file = path.join(own, CONFIG_FILE);
    const started = fs.readFileSync(file, "utf8");
    try {
      await roomUp(callsThen("stop_session", '="park"'), []);
      fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(started), park: { timeout: 2 } }, null, 2));
      // One wait is 5 s, the tick's own period, so three are two ticks and a margin.
      let applied = null;
      for (let wait = 0; applied === null && wait < 3; wait += 1) {
        applied = await waitFor(() => (/^\S+ config - - applied: park\.timeout; at restart: nothing$/m.test(child.output) ? true : null));
      }
      assert.ok(applied, child.output);
      const closed = new Promise((resolve) => child.once("close", resolve));
      child.kill("SIGTERM");
      assert.equal(await closed, 0, child.output);
      assert.match(child.output, new RegExp(`^\\S+ parking - - 1 session: ${LEADER} told, deadline 2 s, interrupt$`, "m"));
    } finally {
      fs.writeFileSync(file, started);
    }
  });
});

// openovai.json changed while the server runs: the tick reads it again, takes what it may, and tells
// the Leader by key name. These call the tick's own look directly, in the same synchronous step as
// the write, so the served instance's tick never sees a write before the check does.
describe("openovai.json changed while the server runs", () => {
  const file = path.join(instance, CONFIG_FILE);
  let original = null;
  let written = 0;
  let leader = null;

  // Each write gets a modification time of its own, so two writes inside one clock tick of the
  // filesystem are still two writes.
  function write(content) {
    fs.writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content, null, 2));
    written += 1;
    const at = new Date(Date.UTC(2030, 0, 1) + written * 1000);
    fs.utimesSync(file, at, at);
  }

  const configTold = () => heardIn(leader.log).filter((one) => one.startsWith('<server-event type="config">'));

  before(async () => {
    await endEvery(500);
    original = fs.readFileSync(file, "utf8");
    rereadConfig(chat);
    leader = await seatUp(LEADER);
  });

  after(async () => {
    write(original);
    chat.config = JSON.parse(original);
    chat.configRead = undefined;
    rereadConfig(chat);
    quota.forget();
    quota.configure({ config: chat.config, clock: chat.clock });
    await endEvery(500);
  });

  it("names the keys that differ, one level deep, whatever order they are written in", () => {
    const before_ = { user: "Mike", models: { leader: "opus", worker: "sonnet" }, desk: { limit: 1 }, port: 0 };
    assert.deepEqual(changedKeys(before_, { port: 0, desk: { limit: 1 }, models: { worker: "sonnet", leader: "opus" }, user: "Mike" }), []);
    assert.deepEqual(changedKeys(before_, { ...before_, models: { leader: "opus", worker: "haiku" }, desk: 5, idle: { force: 30 } }), ["desk", "idle.force", "models.worker"]);
    assert.deepEqual(changedKeys({ ...before_, typing: { quiet: 5 } }, before_), ["typing.quiet"]);
  });

  it("takes desk.limit at once and tells the running Leader the key, not the value", async () => {
    write({ ...JSON.parse(original), desk: { limit: 96 * 1024 } });
    assert.deepEqual(rereadConfig(chat), { live: ["desk.limit"], later: [] });
    assert.equal(settingsIn(chat.config).desk.limit, 96 * 1024);
    assert.ok(await waitFor(() => (configTold().length === 1 ? true : null)), heardIn(leader.log).join("\n"));
    const [heard] = configTold();
    assert.match(heard, /^<server-event type="config">openovai\.json changed\. Applied now, with no restart: desk\.limit\. Names only: what they hold is in the file\.<\/server-event>$/);
    assert.doesNotMatch(heard, /98304|96/);
  });

  it("keeps who and where the instance is until a restart, says so, and moves the quota stages at once", async () => {
    const at = chat.clock();
    quota.saw("usage", null, { unifiedWindows: { five_hour: { utilization: 0.55, resetsAt: Math.floor(at / 1000) + 3600 } } }, at);
    assert.equal(quota.stageOf("five_hour", at), null);
    const port = chat.config.port;
    write({ ...JSON.parse(original), desk: { limit: 96 * 1024 }, port: port + 1, leader: "Someone", quota: { "5h": [50, 60] } });
    assert.deepEqual(rereadConfig(chat), { live: ["quota.5h"], later: ["leader", "port"] });
    assert.equal(chat.config.port, port);
    assert.equal(chat.config.leader, LEADER);
    assert.equal(quota.stageOf("five_hour", at), quota.WARNING);
    // The threshold moved under the reading already held: told as a reading crossing it would be,
    // and its reset kept for the wake, with no new reading needed.
    assert.notEqual(quota.nextReset(), null);
    assert.ok(await waitFor(() => (heardIn(leader.log).some((one) => /^<server-event type="quota-low" stage="warning" window="5h" /.test(one)) ? true : null)), heardIn(leader.log).join("\n"));
    assert.ok(await waitFor(() => (configTold().length === 2 ? true : null)), heardIn(leader.log).join("\n"));
    assert.match(configTold()[1], /Applied now, with no restart: quota\.5h\. Not applied: leader, port — who and where this instance is changes only when Mike runs `ovai restart`\./);
  });

  it("goes on with what it had when the file does not read as JSON, and says so once", async () => {
    const had = structuredClone(chat.config);
    write("{ \"desk\": ");
    assert.match(rereadConfig(chat).unreadable, /JSON/);
    assert.equal(rereadConfig(chat), null);
    assert.deepEqual(chat.config, had);
    assert.ok(await waitFor(() => (configTold().length === 3 ? true : null)), heardIn(leader.log).join("\n"));
    assert.match(configTold()[2], /openovai\.json changed and does not read as a JSON object \(.+\), so nothing in it was taken: the server goes on with the settings it had\. Tell Mike, who edits the file\./);
  });

  it("says the file is mended once it reads again, and nothing for a write that changes no value", async () => {
    const good = { ...JSON.parse(original), desk: { limit: 96 * 1024 }, port: chat.config.port + 1, leader: "Someone", quota: { "5h": [50, 60] } };
    write(good);
    assert.deepEqual(rereadConfig(chat), { live: [], later: [] });
    assert.ok(await waitFor(() => (configTold().length === 4 ? true : null)), heardIn(leader.log).join("\n"));
    assert.equal(configTold()[3], '<server-event type="config">openovai.json reads as JSON again and holds what the server already had: nothing changed.</server-event>');
    write(Object.fromEntries(Object.entries(good).reverse()));
    assert.equal(rereadConfig(chat), null);
    await settle(300);
    assert.equal(configTold().length, 4, heardIn(leader.log).join("\n"));
  });

  it("keeps a restart-only key absent when the server started without it and the file gains it", async () => {
    const port = chat.config.port;
    delete chat.config.port;
    try {
      write({ ...JSON.parse(fs.readFileSync(file, "utf8")), port: port + 2 });
      assert.deepEqual(rereadConfig(chat), { live: [], later: ["port"] });
      assert.equal(Object.hasOwn(chat.config, "port"), false, JSON.stringify(chat.config));
    } finally {
      chat.config.port = port;
    }
    // Heard before the next test counts what the Leader is told.
    assert.ok(await waitFor(() => (configTold().length === 5 ? true : null)), heardIn(leader.log).join("\n"));
    assert.match(configTold()[4], /^<server-event type="config">openovai\.json changed\. Not applied: port — /);
  });

  // The Leader's own way to the file, which the file tools are denied: the answer is the telling.
  it("lists every setting as the server holds it, the defaults marked, and the restart-only keys apart", async () => {
    const listed = await tool(leader.secret, "settings", {});
    assert.equal(listed.refused, false, listed.text);
    assert.match(listed.text, /^Applied the moment they are written, with no restart; a model from each seat's next start:\n/);
    assert.doesNotMatch(listed.text, /experiment/, "the Leader runs one way, with no setting for another");
    assert.match(listed.text, /\ndesk\.limit: 98304\n/);
    assert.match(listed.text, /\nidle\.force: 55 \(default\)\n/);
    assert.match(listed.text, /\nquota\.5h: \[50,60\]\n/);
    assert.match(listed.text, /\nupdate\.check: false\n/, "every suite's instance has the look for a newer release off");
    assert.match(listed.text, /\nvoice\.on: false \(default\)\nvoice\.language: "en" \(default\)\n/, "voice input is off, and English, until the User asks");
    assert.match(listed.text, /\nAt `ovai restart` only, and changed by Mike in the file, never by this tool: user: "Mike", leader: "Martin", port: \d+, auth: /);
  });

  it("writes the Leader's change, applies it at once, and answers what applied with no config event after it", async () => {
    const told = configTold().length;
    const changed = await tool(leader.secret, "settings", { change: { "idle.force": 40, "quota.5h": [80, 90], "desk.limit": null } });
    assert.deepEqual(changed, { text: "Written to openovai.json and applied now, with no restart: desk.limit, idle.force, quota.5h.", refused: false, error: null });
    const held = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.deepEqual([held.idle, held.quota["5h"], Object.hasOwn(held, "desk")], [{ force: 40 }, [80, 90], false]);
    assert.equal(settingsIn(chat.config).idle.force, 40);
    assert.equal(settingsIn(chat.config).desk.limit, 128 * 1024);
    assert.equal(rereadConfig(chat), null, "the tick has nothing left to take");
    await settle(300);
    assert.equal(configTold().length, told, heardIn(leader.log).join("\n"));
    assert.deepEqual(await tool(leader.secret, "settings", { change: { "idle.force": 40 } }), { text: "Nothing to write: openovai.json already holds that.", refused: false, error: null });
  });

  // Two writes back to back mostly land in one tick of the filesystem's clock, with one
  // modification time: the second is applied all the same.
  it("applies a change written in the same tick of the filesystem's clock as the one before it", () => {
    try {
      for (const minutes of [41, 42, 43]) {
        assert.equal(changeSettings(chat, { "idle.force": minutes }).text, "Written to openovai.json and applied now, with no restart: idle.force.");
        assert.equal(settingsIn(chat.config).idle.force, minutes);
      }
    } finally {
      changeSettings(chat, { "idle.force": 40 });
    }
    assert.equal(settingsIn(chat.config).idle.force, 40);
  });

  it("refuses a key it does not write and a value of the wrong kind, the file untouched", async () => {
    const had = fs.readFileSync(file, "utf8");
    const refusals = {
      empty: await tool(leader.secret, "settings", { change: {} }),
      unknown: await tool(leader.secret, "settings", { change: { "idle.forever": 1 } }),
      kind: await tool(leader.secret, "settings", { change: { "idle.force": 40, "idle.all": "1" } }),
      order: await tool(leader.secret, "settings", { change: { "quota.7d": [99, 97] } }),
      model: await tool(leader.secret, "settings", { change: { "models.worker": null } }),
      port: await tool(leader.secret, "settings", { change: { port: 1 } }),
      check: await tool(leader.secret, "settings", { change: { "update.check": "no" } }),
      voice: await tool(leader.secret, "settings", { change: { "voice.on": "yes" } }),
      language: await tool(leader.secret, "settings", { change: { "voice.language": "english" } }),
    };
    assert.ok(Object.values(refusals).every((answer) => answer.refused), JSON.stringify(refusals));
    assert.match(refusals.unknown.text, /^idle\.forever is not a setting this tool writes/);
    assert.equal(refusals.kind.text, 'idle.all takes a number of minutes above 0, or null for its default (got "1")');
    assert.match(refusals.order.text, /^quota\.7d takes two percentages from 0 to 100, warning then critical/);
    assert.equal(refusals.model.text, "models.worker takes a model as a hire takes it, such as opus, opus/high or sonnet/low+opus (got null)");
    assert.equal(refusals.check.text, 'update.check takes true or false; false stops the daily look for a newer release, or null for its default (got "no")');
    assert.equal(refusals.port.text, "port is who and where this instance is: Mike changes it in openovai.json by hand, and it applies at `ovai restart`");
    assert.match(refusals.voice.text, /^voice\.on takes true or false; true makes the Dictate pill on the Leader's panel dictate/);
    assert.match(refusals.language.text, /^voice\.language takes a Whisper language code such as en, de, fr, pl or ja/);
    assert.equal(fs.readFileSync(file, "utf8"), had);
  });

  // Voice input is the User's to turn on, through the Leader: the switch and the language are two
  // settings, and the snapshot the page draws the button from follows them on the tick.
  it("turns voice input on and sets its language on the Leader's word, and settingsIn reads both", async () => {
    // The setting on installs nothing until the User clicks; should a tick install anyway, this
    // instance's install never ends instead of installing for real.
    chat.voiceInstall = () => new Promise(() => {});
    try {
      const changed = await tool(leader.secret, "settings", { change: { "voice.on": true, "voice.language": "de" } });
      assert.deepEqual(changed, { text: "Written to openovai.json and applied now, with no restart: voice.language, voice.on.", refused: false, error: null });
      assert.deepEqual(settingsIn(chat.config).voice, { on: true, language: "de", speak: false, speakVoice: "af_heart" });
    } finally {
      await tool(leader.secret, "settings", { change: { "voice.on": null, "voice.language": null } });
      delete chat.voiceInstall;
      voice.reset();
    }
    assert.deepEqual(settingsIn(chat.config).voice, { on: false, language: "en", speak: false, speakVoice: "af_heart" });
    assert.deepEqual(settingsIn({ voice: { on: "yes", language: "klingon", speak: 1, speakVoice: "af_nobody" } }).voice, { on: false, language: "en", speak: false, speakVoice: "af_heart" }, "a hand-written value of the wrong kind reads as the default");
  });

  // How long a peer's trouble lasts before it is said: five minutes by default, the Leader's to
  // change, and the running peer service reads the change with no restart.
  it("sets how long a peer's trouble lasts before it is said, and the peer service reads it at once", async () => {
    assert.equal(settingsIn(chat.config).peers.quiet, 5);
    assert.equal(chat.peers.internals.quiet(), 5 * 60_000);
    try {
      const changed = await tool(leader.secret, "settings", { change: { "peers.quiet": 0.5 } });
      assert.deepEqual(changed, { text: "Written to openovai.json and applied now, with no restart: peers.quiet.", refused: false, error: null });
      assert.equal(chat.peers.internals.quiet(), 30_000);
      const refused = await tool(leader.secret, "settings", { change: { "peers.quiet": -1 } });
      assert.match(refused.text, /^peers\.quiet takes a number of minutes, 0 or more: how long trouble with a peer/);
    } finally {
      await tool(leader.secret, "settings", { change: { "peers.quiet": null } });
    }
    assert.equal(chat.peers.internals.quiet(), 5 * 60_000);
    assert.equal(settingsIn({ peers: { quiet: "ten" } }).peers.quiet, 5, "a hand-written value of the wrong kind reads as the default");
  });

  // Dictation is the settings sheet's switch too: the page writes voice.on. No install starts until
  // the microphone's first click. Speech is a feature of its own (the User, 2026-12-07): turning
  // Dictation on or off leaves it as it is.
  it("switches voice input from the page, and leaves Speech as it is", async () => {
    chat.voiceInstall = () => new Promise(() => {});
    chat.speechInstall = () => new Promise(() => {});
    const post = (body) => page("POST", "/voice/switch", body);
    try {
      assert.equal((await post({ on: "yes" })).status, 400);
      assert.equal((await fetch(`${url}/voice/switch`, { method: "POST", body: JSON.stringify({ on: true }) })).status, 401, "not from a page not signed in");
      await page("POST", "/speech/switch", { on: true, tab: "tab-1" });
      assert.equal(speechOn(chat.config), true, "Speech is on with Dictation off");
      assert.equal(speech.state().on, true);
      const answered = await post({ on: true });
      assert.equal(answered.status, 200);
      assert.equal(settingsIn(chat.config).voice.on, true);
      assert.deepEqual(JSON.parse(answered.body), { on: true, state: "uninstalled", detail: "", language: "en" }, "nothing installs until the microphone is clicked");
      const off = JSON.parse((await post({ on: false })).body);
      assert.deepEqual([off.on, off.state], [false, "off"]);
      assert.equal(settingsIn(chat.config).voice.on, false);
      assert.equal(speech.state().on, true, "Speech stays on with Dictation off");
      assert.equal(speechOn(chat.config), true);
    } finally {
      await tool(leader.secret, "settings", { change: { "voice.on": null, "voice.speak": null } });
      delete chat.voiceInstall;
      delete chat.speechInstall;
      voice.reset();
      speech.reset();
    }
  });

  // Speech is the speaker button's alone: the page writes voice.speak, the tab that turned it on
  // plays, and it works whatever voice input is (the User, 2026-12-07).
  it("switches Speech from the page, which plays in the tab that switched it, with voice input off", async () => {
    chat.voiceInstall = () => new Promise(() => {});
    chat.speechInstall = () => new Promise(() => {});
    const post = (body) => page("POST", "/speech/switch", body);
    try {
      assert.equal((await post({ on: "yes" })).status, 400);
      assert.equal(settingsIn(chat.config).voice.on, false, "voice input stays off throughout");
      const on = JSON.parse((await post({ on: true, tab: "tab-1" })).body);
      assert.equal(settingsIn(chat.config).voice.speak, true);
      assert.equal(speechOn(chat.config), true);
      assert.deepEqual(on, { on: true, state: "installing", detail: "Speech 1/4: runtime...", tab: "tab-1", installed: false, voice: "af_heart" });
      assert.equal((await page("GET", `/speech/${LEADER}/0/0`)).status, 404, "a row with no spoken summary has no speech");
      assert.equal((await fetch(`${url}/speech/${LEADER}/0/0`)).status, 401, "nor is it served to a page not signed in");
      await tell(LEADER, userFrame("how is it going")).answered;
      // The turn put words on the panel and said none aloud, so an `unspoken` event may follow it:
      // the line is looked for among what the Leader heard, not taken as the last of it.
      assert.match(queuesHeardIn(leader.log).find((one) => one.includes("how is it going")), /^<queue>\n {2}<user at="\d\d:\d\d" speak="true">how is it going<\/user>\n<\/queue>$/, "the Leader's frames say Speech is on, with voice input off");
      await post({ on: false });
      assert.equal(settingsIn(chat.config).voice.speak, false);
      await tell(LEADER, userFrame("and now")).answered;
      assert.match(queuesHeardIn(leader.log).find((one) => one.includes("and now")), /<user at="\d\d:\d\d">and now<\/user>/, "and nothing once it is off");
    } finally {
      await tool(leader.secret, "settings", { change: { "voice.on": null, "voice.speak": null } });
      delete chat.voiceInstall;
      delete chat.speechInstall;
      voice.reset();
      speech.reset();
    }
  });

  // The page left the Leader's latest spoken summaries unheard, since the User was speaking when
  // they came: the User's next line to the Leader says how many, with Speech on only.
  it("tells the Leader how many spoken summaries went unheard, with the User's line, with Speech on only", async () => {
    chat.voiceInstall = () => new Promise(() => {});
    chat.speechInstall = () => new Promise(() => {});
    const sent = async (body) => {
      const before = queuesHeardIn(leader.log).length;
      assert.equal((await page("POST", `/sessions/${LEADER}/message`, body)).status, 200);
      return waitFor(() => queuesHeardIn(leader.log).slice(before).find((queue) => queue.includes(`>${body.text}</user>`)) ?? null);
    };
    try {
      await tool(leader.secret, "settings", { change: { "voice.speak": true } });
      assert.match(await sent({ text: "what now", voice: true, unheard: 2 }), /<user voice="true" unheard="2" at="\d\d:\d\d" speak="true">what now<\/user>/);
      assert.match(await sent({ text: "and this", unheard: "2" }), /<user at="\d\d:\d\d" speak="true">and this<\/user>/, "only a whole number");
      await tool(leader.secret, "settings", { change: { "voice.speak": false } });
      assert.match(await sent({ text: "off now", unheard: 1 }), /<user at="\d\d:\d\d">off now<\/user>/, "and only with Speech on");
      assert.match(await sent({ text: "said off", voice: true }), /<user voice="true" at="\d\d:\d\d">said off<\/user>/, "a dictated line says so with Speech off");
    } finally {
      await tool(leader.secret, "settings", { change: { "voice.on": null, "voice.speak": null } });
      delete chat.voiceInstall;
      delete chat.speechInstall;
      voice.reset();
      speech.reset();
    }
  });

  // The User, 2026-12-07: a row's speaker glyph plays its spoken part whatever the switch says, once
  // Speech was installed. The route refuses only an engine that is not on the machine; with one,
  // Speech off, it goes on to make the sentence (here the stand-in data directory has no Python, so
  // making it fails, which is past the refusal).
  it("serves a row's spoken part with Speech off once installed, and refuses it only before the install", async () => {
    const row = read(instance, LEADER).length;
    try {
      await tool(leader.secret, "settings", { change: { "voice.speak": false } });
      appendRow(instance, LEADER,{ from: LEADER, text: "Done.", spoken: "It is done." });
      const before = await page("GET", `/speech/${LEADER}/${row}/0`);
      assert.equal(before.status, 409);
      assert.deepEqual(JSON.parse(before.body), { error: "Speech is not installed on this machine: turn Speech on once to install it" });
      fs.mkdirSync(speech.home(), { recursive: true });
      fs.writeFileSync(path.join(speech.home(), "installed"), "{}\n");
      speech.sync({ on: false });
      assert.equal(speech.state().installed, true);
      const after = await page("GET", `/speech/${LEADER}/${row}/0`);
      assert.notEqual(after.status, 409, "no refusal with Speech off");
      assert.match(JSON.parse(after.body).error, /speech process/, "it went on to make the sentence");
    } finally {
      await tool(leader.secret, "settings", { change: { "voice.speak": null } });
      remove(speech.home());
      speech.reset();
    }
  });

  // The voice buttons in the settings sheet: the page writes voice.speakVoice, only one of the
  // voices speech.mjs offers, and the speech state says which is set. The sample waits for Speech
  // to be ready.
  it("sets the voice Speech speaks in from the page, only one it offers, and says it in the speech state", async () => {
    const post = (body) => page("POST", "/speech/voice", body);
    try {
      assert.equal((await post({ voice: "af_nobody" })).status, 400);
      assert.equal(settingsIn(chat.config).voice.speakVoice, "af_heart", "the default, untouched");
      const answered = await post({ voice: "bm_george" });
      assert.equal(answered.status, 200);
      assert.equal(settingsIn(chat.config).voice.speakVoice, "bm_george");
      assert.equal(JSON.parse(answered.body).voice, "bm_george");
      assert.equal((await page("GET", "/speech/sample")).status, 409, "no sample while Speech is off");
      assert.equal((await fetch(`${url}/speech/sample`)).status, 401, "nor for a page not signed in");
    } finally {
      await tool(leader.secret, "settings", { change: { "voice.speakVoice": null } });
      speech.reset();
    }
  });

  // The Leader's output style: one of the built-in styles the pinned Claude Code lists, named as it
  // names them; null takes the key out, and ovai then sets no style at all. A hand-written value of
  // another kind reads as none.
  it("takes outputStyle.leader from the Leader's settings tool, only a built-in style, null for none", async () => {
    try {
      const refused = await tool(leader.secret, "settings", { change: { "outputStyle.leader": "concise" } });
      assert.match(JSON.stringify(refused), /outputStyle\.leader takes one of Claude Code's output styles default, Proactive, Concise, Explanatory, Learning/);
      assert.equal(settingsIn(chat.config).outputStyle.leader, null, "none, untouched");
      await tool(leader.secret, "settings", { change: { "outputStyle.leader": "Explanatory" } });
      assert.equal(settingsIn(chat.config).outputStyle.leader, "Explanatory");
      assert.match((await tool(leader.secret, "settings")).text, /^outputStyle\.leader: "Explanatory"$/m);
      assert.equal(settingsIn({ outputStyle: { leader: "explanatory" } }).outputStyle.leader, null, "a hand-written value of another kind reads as none");
    } finally {
      await tool(leader.secret, "settings", { change: { "outputStyle.leader": null } });
    }
    assert.equal(settingsIn(chat.config).outputStyle.leader, null);
    assert.equal(chat.config.outputStyle, undefined, "null takes the key out of the file");
  });

  // The tick looks for a newer release once the setting is on, and the snapshot names what it
  // found; the setting off takes it away again. GitHub is a fetch of this process's own here.
  // The look runs on the server's tick and not on the change, so each wait lasts three ticks:
  // waitFor's own budget is about one, and a tick landing just after its last try fails it.
  const withinTicks = async (attempt) => {
    for (const deadline = Date.now() + 3 * USAGE_TICK; Date.now() < deadline; await new Promise((resolve) => setTimeout(resolve, 100))) {
      if (await attempt()) return true;
    }
    return false;
  };
  it("names a newer release on the snapshot once update.check is on, and none once it is off", async () => {
    const realFetch = globalThis.fetch;
    const asked = [];
    globalThis.fetch = async (url, options) => {
      if (url !== RELEASES) return realFetch(url, options);
      asked.push(url);
      const assets = ["openovai-99.0.0.tar.gz", "SHA256SUMS", "SHA256SUMS.sig"].map((name) => ({ name, browser_download_url: `https://example.invalid/${name}` }));
      return { ok: true, status: 200, json: async () => ({ tag_name: "v99.0.0", assets }) };
    };
    try {
      assert.equal((await sessionsListed()).release, null);
      assert.equal((await tool(leader.secret, "settings", { change: { "update.check": true } })).refused, false);
      assert.ok(await withinTicks(async () => (await sessionsListed()).release?.version === "99.0.0"), "no release named within the ticks");
      assert.equal(asked.length, 1);
      assert.equal((await tool(leader.secret, "settings", { change: { "update.check": false } })).refused, false);
      assert.ok(await withinTicks(async () => (await sessionsListed()).release === null), "the release is still named with the look off");
    } finally {
      globalThis.fetch = realFetch;
      releases.reset();
    }
  });

  it("refuses to write over a file that does not read as JSON", async () => {
    const had = fs.readFileSync(file, "utf8");
    write("{ \"idle\": ");
    rereadConfig(chat);
    try {
      const refused = await tool(leader.secret, "settings", { change: { "idle.force": 30 } });
      assert.equal(refused.refused, true);
      assert.match(refused.text, /^openovai\.json does not read as a JSON object now \(.+\): Mike mends it by hand first$/);
      assert.equal(fs.readFileSync(file, "utf8"), "{ \"idle\": ");
    } finally {
      write(had);
      rereadConfig(chat);
    }
  });

  it("is the Leader's alone", async () => {
    const worker = await seatUp(WORKER);
    assert.deepEqual(await tool(worker.secret, "settings", {}), { text: "settings is not offered to you", refused: true, error: null });
  });
});

// What `ovai claude` left at the root, and the one thing the server says on its own account at a
// start. The Leader alone is told; a Worker running at the time hears nothing of it. And the
// record is taken away when the frame has really reached the Leader and not before — the two
// failure modes are a notice lost for ever and a notice every future session hears again.
describe("what admin mode left behind", () => {
  const left = path.join(instance, ADMIN_FILE);
  const ended = "2026-09-23T10:20:00.000Z";

  before(async () => {
    // Nothing running, so a process started inside a check is the one that check caused.
    await endEvery(500);
  });

  it("says nothing and starts nobody when there is no record", async () => {
    assert.equal(fs.existsSync(left), false);
    const spawns = secretsIn(unexpected).length;
    assert.equal(adminTold(chat), false);
    assert.equal(secretsIn(unexpected).length, spawns, "something was started for a record that is not there");
    assert.ok(!running(LEADER));
  });

  it("keeps the record when the Leader cannot be started, so the next start still tells it", async () => {
    fs.writeFileSync(left, `${JSON.stringify({ ended, changed: [".mcp.json"] }, null, 2)}\n`);
    const real = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = path.join(standIn, "nothing-installed-here");
    try {
      assert.equal(adminTold(chat), false);
      assert.equal(fs.existsSync(left), true, "the notice was thrown away by a telling that never happened");
    } finally {
      process.env.XDG_DATA_HOME = real;
      // Not left for the running server's own look, which would start the Leader between checks.
      fs.rmSync(left, { force: true });
    }
  });

  it("tells the Leader what moved at the next start, tells no Worker, and takes the record away", async () => {
    const paul = await seatUp(WORKER);
    const moved = ["plugins installed: lint@corp (enabled)", "MCP servers added: linear (user scope)"];
    fs.writeFileSync(left, `${JSON.stringify({ ended, changed: [".claude/settings.json", ".mcp.json"], moved }, null, 2)}\n`);
    const born = await spawnedBy(LEADER, async () => adminTold(chat));
    assert.equal(born.result, true);
    const [heard] = await told(born.log, 1);
    assert.match(heard, /<server-event type="admin-closed" ended="2026-09-23T10:20:00\.000Z" changed="2"/);
    assert.match(heard, /What changed: plugins installed: lint@corp \(enabled\); MCP servers added: linear \(user scope\)\./);
    assert.match(heard, /Files: \.claude\/settings\.json, \.mcp\.json\./);
    assert.match(heard, /until the User runs `ovai restart`/);
    // Measured on a running seat: a rule added to or taken out of the settings applies at its next call.
    assert.match(heard, /A permission rule in \.claude\/settings\.json applies at each seat's next call\./);
    assert.ok(await waitFor(() => (fs.existsSync(left) ? null : true)), "the record is still at the instance root");
    assert.deepEqual(
      heardIn(paul.log).filter((one) => one.includes("admin-closed")),
      [],
    );
  });

  it("hands a notice on its way over once, however often the server looks", async () => {
    await endEvery(500);
    // The Leader mid-turn, so the notice waits in its queue and the record stays while it does.
    const leader = await seatUp(LEADER, { OPENOVAI_STAND_IN_SLOW: "1500" });
    deliver(chat, LEADER, userFrame("a turn that takes a while"));
    fs.writeFileSync(left, `${JSON.stringify({ ended: "2026-09-23T10:30:00.000Z", changed: [], moved: [] }, null, 2)}\n`);
    assert.deepEqual([adminTold(chat), adminTold(chat)], [true, false]);
    assert.ok(await waitFor(() => (fs.existsSync(left) ? null : true)), "the record is still at the instance root");
    await told(leader.log, 2);
    assert.equal(heardIn(leader.log).filter((one) => one.includes("admin-closed")).length, 1);
  });

  it("tells a running Leader within seconds of the door closing, with no restart", async () => {
    await endEvery(500);
    const leader = await seatUp(LEADER);
    fs.writeFileSync(left, `${JSON.stringify({ ended: "2026-09-23T10:40:00.000Z", changed: [".mcp.json"], moved: ["MCP servers added: linear (project scope)"] }, null, 2)}\n`);
    // Nothing here calls adminTold: the served instance's own tick is what has to notice.
    // One wait is 5 s, the tick's own period, so three are two ticks and a margin.
    let heard = null;
    for (let wait = 0; heard === null && wait < 3; wait += 1) {
      heard = await waitFor(() => heardIn(leader.log).find((one) => one.includes('ended="2026-09-23T10:40:00.000Z"')) ?? null);
    }
    assert.ok(heard, "the running server never told the Leader that admin mode closed");
    assert.match(heard, /MCP servers added: linear \(project scope\)/);
    assert.ok(await waitFor(() => (fs.existsSync(left) ? null : true)), "the record is still at the instance root");
  });
});
