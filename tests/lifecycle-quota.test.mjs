// The lifecycle, the quota gate in front of every write: quota-low, what is held at the write, and
// what is released at the reset.
//
// The fixture is tests/lifecycle-helpers.mjs. Every mutation in
// tests/mutations-lifecycle-quota.json names the check it was written to redden.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { SERVER } from "../lib/chat/conversation.mjs";
import { messageFrame, peerFrame, serverEvent, userFrame } from "../lib/chat/frames.mjs";
import { BODY_CLOSING, IDLE_GRACE, deliver, heldLine, parkRoom, stopping, tick, wakeOf } from "../lib/chat/lifecycle.mjs";
import { subscribe } from "../lib/chat/events.mjs";
import * as quota from "../lib/chat/quota.mjs";
import { INTERRUPT_PATIENCE, end, endEvery, running, tell } from "../lib/chat/session.mjs";
import { deskTitle, hire } from "../lib/desks.mjs";
import { callsIn, childrenOf, heardIn, notesIn, queuesHeardIn, readLog, remove, waitFor } from "./helpers.mjs";

import { setup, LEADER, WORKER, OTHER, MINUTE, nextLog, panel, instance, unexpected, reading, said, chat, server, seatUp, spawnedBy, page, call, tool, asked, told, toldUntil, readIn, gone, callsThen, writesDesk, settle } from "./lifecycle-helpers.mjs";

let now = Date.now();
// Ann is hired before the first check: these checks start her without a hire of their own, as
// they did when they ran after the ones that hire her.
setup("lifecycle-quota-test", () => now, { hired: [WORKER, OTHER] });

// ---------------------------------------------------------------------------------------------

describe("the row a held frame gets", () => {
  it("names each window in words, and one it has no words for by its key", () => {
    const resets = "2026-09-25T12:12:00.000Z";
    const at = quota.hhmm(resets);
    assert.equal(heldLine({ window: "5h", resets }), `Limit exhausted (5-hour window), reset at ${at}, your message is waiting`);
    assert.equal(heldLine({ window: "7d", resets }), `Limit exhausted (7-day window), reset at ${at}, your message is waiting`);
    assert.equal(heldLine({ window: "7d-fable", resets }), `Limit exhausted (7-day fable window), reset at ${at}, your message is waiting`);
    assert.equal(heldLine({ window: "30d", resets }), `Limit exhausted (30d window), reset at ${at}, your message is waiting`);
  });
});

// The gate reads what the children say about the account's windows. Every check here starts from
// no reading at all and ends with none, so what one measured never stands in for the next.
describe("the quota gate", () => {
  // A window about to reset: close enough that jumping the clock past it wakes no idle clock.
  const RESETS = () => now + 5 * MINUTE;
  let martin = null;
  let paul = null;

  function readings(...perTurn) {
    return { OPENOVAI_STAND_IN_RATE_LIMIT: JSON.stringify(perTurn) };
  }

  before(() => {
    quota.forget();
  });

  after(async () => {
    await endEvery(500);
    quota.forget();
  });

  async function fresh(paulKnobs, leaderKnobs = {}) {
    await endEvery(500);
    quota.forget();
    martin = await seatUp(LEADER, leaderKnobs);
    paul = await seatUp(WORKER, paulKnobs);
  }

  // A check that jumps to the reset also passes the deadline of the Worker's close for the spent
  // window: the Worker goes at that tick and the Leader is told. Waited for here, so the event is
  // not left to start a Leader in the middle of the next check's setup.
  async function closedAtTheReset() {
    assert.ok(await gone(WORKER), `${WORKER} was not closed at its deadline`);
    const stopped = `<server-event type="stopped" who="${WORKER}" why="quota"/>`;
    assert.ok(await waitFor(() => (heardIn(martin.log).includes(stopped) ? true : null)), heardIn(martin.log).join("\n"));
  }

  it("keeps the newest reading per window from one turn, and stage one tells every seat, behind its queue, nobody interrupted", async () => {
    const resets = RESETS();
    await fresh({ OPENOVAI_STAND_IN_SLOW: "600", ...readings([reading(0.5, { resets }), reading(0.91, { resets })]) });
    tell(WORKER, userFrame("first"));
    const queued = tell(WORKER, userFrame("queued"));
    await queued.answered;
    assert.equal(quota.standing().five_hour.utilization, 0.91);
    const warning = `<server-event type="quota-low" stage="warning" window="5h" resets="${new Date(resets).toISOString()}"/>`;
    assert.deepEqual(heardIn(paul.log).slice(0, 1), ["<user>first</user>"]);
    const queues = queuesHeardIn(paul.log);
    assert.equal(queues.length, 2, heardIn(paul.log).join("\n"));
    assert.deepEqual(childrenOf(queues[1]), ["<user>queued</user>", warning]);
    assert.deepEqual(await told(martin.log, 1), [warning]);
    assert.ok(!notesIn(paul.log).some(([label]) => label === "interrupt"));
    assert.ok(!notesIn(martin.log).some(([label]) => label === "interrupt"));
  });

  // What the gate learned, written where it learned it: the stage was told to the seats and never
  // to the log, so a day's quota could not be read back. The percentage is the reading's own —
  // quota.mjs keeps the readings, and it is the only place the number exists.
  it("writes a quota row at each crossing: the stage, the percentage, the reset, and the model when the window is one model's own", async () => {
    const resets = RESETS();
    const week = now + 3 * 24 * 60 * MINUTE;
    await fresh(readings(reading(0.91, { resets }), reading(0.96, { resets })));
    const logged = said.length;
    await tell(WORKER, userFrame("one")).answered;
    await tell(WORKER, userFrame("two")).answered;
    // Fable's own weekly window reaches the gate from the usage endpoint, not from a process.
    quota.saw("usage", null, { unifiedWindows: { [quota.FABLE_WINDOW]: { utilization: 0.995, resetsAt: week } } }, now);
    assert.deepEqual(said.slice(logged).filter((line) => line.startsWith("quota ")), [
      `quota - - warning on 5h at 91%, resets ${new Date(resets).toISOString()}`,
      `quota - - critical on 5h at 96%, resets ${new Date(resets).toISOString()}`,
      `quota - - critical on 7d-fable (fable) at 99.5%, resets ${new Date(week).toISOString()}`,
    ]);
  });

  it("stage two interrupts a Worker mid-turn and closes it; the Leader is told, not interrupted", async () => {
    const resets = RESETS();
    // The gate acts on the reading this turn's own first request carries, so the turn has the
    // gate's handling to outlast and nothing more.
    await fresh({ OPENOVAI_STAND_IN_SLOW: "1200", ...readings(reading(0.96, { resets })) });
    const first = tell(WORKER, userFrame("busy"));
    assert.deepEqual(await first.answered, { interrupted: true, text: "interrupted" });
    const critical = `<server-event type="closing" why="quota" window="5h" resets="${new Date(resets).toISOString()}" interrupted="true" deadline="${IDLE_GRACE * 60}">${BODY_CLOSING("quota", true, IDLE_GRACE * 60)}</server-event>`;
    assert.deepEqual(await told(paul.log, 2), ["<user>busy</user>", critical]);
    const labels = notesIn(paul.log).map(([label]) => label);
    assert.ok(labels.indexOf("interrupt") < labels.lastIndexOf("heard"), labels.join(","));
    assert.ok(labels.includes("interrupted"));
    const toLeader = await told(martin.log, 1);
    assert.equal(toLeader.length, 1);
    assert.match(toLeader[0], /^<server-event type="quota-low" stage="critical" window="5h" resets="[^"]+">/);
    assert.ok(!toLeader[0].includes("interrupted="));
    assert.ok(!notesIn(martin.log).some(([label]) => label === "interrupt"));
  });

  it("passes a page message at stage one, holds it at stage two, and writes it once the window has reset", async () => {
    const resets = RESETS();
    await fresh(readings(reading(0.91, { resets }), reading(0.96, { resets })));
    await tell(WORKER, userFrame("one")).answered;
    const passed = await page("POST", `/sessions/${LEADER}/message`, { text: "at one" });
    assert.deepEqual(JSON.parse(passed.body), { delivered: true });
    assert.equal((await told(martin.log, 2)).at(-1), "<user>at one</user>");
    await tell(WORKER, userFrame("two")).answered;
    const held = await page("POST", `/sessions/${LEADER}/message`, { text: "at two" });
    assert.deepEqual(JSON.parse(held.body), { delivered: false, held: { window: "5h", resets: new Date(resets).toISOString() } });
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(heardIn(martin.log).filter((frame) => frame === "<user>at two</user>").length, 0);
    assert.deepEqual(panel(instance, LEADER).at(-1).text, `Limit exhausted (5-hour window), reset at ${quota.hhmm(resets)}, your message is waiting`);
    now = resets + 1;
    tick(chat);
    assert.equal((await told(martin.log, 4)).at(-1), "<user>at two</user>");
    // The reply is waited for on the panel, not read off the moment the run logged the frame: the
    // log and the pipe are two channels, and the run on its own core can note "heard" before the
    // result it wrote right after has been read here.
    await waitFor(() => (panel(instance, LEADER).at(-1).from === LEADER ? true : null));
    assert.deepEqual(panel(instance, LEADER).slice(-1).map((row) => [row.from, row.text]), [[LEADER, "a reply"]]);
    await closedAtTheReset();
  });

  it("holds a hire from stage one, until the reset", async () => {
    const resets = RESETS();
    await fresh(readings(reading(0.91, { resets })));
    await tell(WORKER, userFrame("one")).answered;
    assert.deepEqual(await tool(martin.secret, "hire", { name: OTHER }), {
      text: `held: quota (5h resets ${new Date(resets).toISOString()})`,
      refused: true,
      error: null,
    });
    assert.equal(running(OTHER), false);
    now = resets + 1;
    const ann = await spawnedBy(OTHER, () => tool(martin.secret, "hire", { name: OTHER }));
    assert.equal(ann.result.refused, false);
    await end(OTHER, 500);
  });

  it("a rejected status closes the window whatever the number, until its reset", async () => {
    const resets = RESETS();
    await fresh(readings(reading(0.8, { resets, status: "rejected" })));
    await tell(WORKER, userFrame("one")).answered;
    const held = await page("POST", `/sessions/${LEADER}/message`, { text: "rejected" });
    assert.equal(JSON.parse(held.body).delivered, false);
    assert.equal(JSON.parse(held.body).held.window, "5h");
    now = resets + 1;
    tick(chat);
    assert.equal((await told(martin.log, 2)).at(-1), "<user>rejected</user>");
    await closedAtTheReset();
  });

  it("applies the 7d thresholds to the 7d window: nothing at 0.91, warning at 0.98, interrupt and critical at 0.99", async () => {
    // The 7d window's own reset, three days out — never the frame's outer one, which is the 5h's.
    const week = new Date(now + 3 * 24 * 60 * MINUTE).toISOString();
    await fresh({ OPENOVAI_STAND_IN_SLOW: "400", ...readings(reading(0.5, { sevenDay: 0.91 }), reading(0.5, { sevenDay: 0.98 }), reading(0.5, { sevenDay: 0.99 })) });
    await tell(WORKER, userFrame("one")).answered;
    assert.deepEqual(heardIn(martin.log), []);
    await tell(WORKER, userFrame("two")).answered;
    assert.deepEqual(await told(martin.log, 1), [`<server-event type="quota-low" stage="warning" window="7d" resets="${week}"/>`]);
    const third = tell(WORKER, userFrame("three"));
    assert.deepEqual(await third.answered, { interrupted: true, text: "interrupted" });
    const frames = await told(paul.log, 5);
    assert.match(frames.at(-1), /^<server-event type="closing" why="quota" window="7d" resets="[^"]+" interrupted="true" deadline="\d+">/);
  });

  it("a stage fires once per crossing and again after the reset", async () => {
    const resets = RESETS();
    const later = resets + 5 * 60 * MINUTE;
    await fresh(readings(reading(0.91, { resets }), reading(0.92, { resets }), reading(0.91, { resets: later })));
    await tell(WORKER, userFrame("one")).answered;
    await tell(WORKER, userFrame("two")).answered;
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(heardIn(martin.log).filter((frame) => frame.includes('stage="warning"')).length, 1);
    now = resets + 1;
    await tell(WORKER, userFrame("three")).answered;
    await told(martin.log, 2);
    assert.equal(heardIn(martin.log).filter((frame) => frame.includes('stage="warning"')).length, 2);
  });

  it("releases held frames the Leader's first, then the Workers', each in arrival order", async () => {
    const resets = RESETS();
    await fresh(readings(reading(0.96, { resets })));
    const ann = await seatUp(OTHER);
    await tell(WORKER, userFrame("one")).answered;
    for (const [seat, text] of [
      [WORKER, "to paul"],
      [LEADER, "to the leader"],
      [OTHER, "to ann"],
    ]) {
      assert.equal(JSON.parse((await page("POST", `/sessions/${seat}/message`, { text })).body).delivered, false);
    }
    // A held row waits on its panel, and reads delivered only once the release wrote it.
    const typedRows = () => [WORKER, LEADER, OTHER].map((seat) => panel(instance, seat).findLast((row) => row.from === "user" && row.typedTo === undefined).delivered);
    assert.deepEqual(typedRows(), [undefined, undefined, undefined], "a held row reads delivered before its frame went in");
    now = resets + 1;
    const before_ = said.length;
    tick(chat);
    // The order the writes were made in is the server's own act, read as it made them: three
    // processes reading three pipes cannot be ordered by their own clocks at this distance.
    assert.deepEqual(
      // The user-typed events to the Leader were held beside the messages; the messages are the order asked about.
      said.slice(before_).filter((line) => line.startsWith("released ") && line.endsWith(" - user")),
      [`released ${LEADER} - user`, `released ${WORKER} - user`, `released ${OTHER} - user`],
    );
    assert.ok((await told(martin.log, 3)).includes("<user>to the leader</user>"));
    assert.equal((await told(paul.log, 2)).at(-1), "<user>to paul</user>");
    assert.equal((await told(ann.log, 1)).at(-1), "<user>to ann</user>");
    assert.deepEqual(typedRows(), [true, true, true], "a released row is not marked delivered");
  });

  // A message the gate held for a Worker that the quota then closed is no message lost: at the
  // reset it waits for that Worker's next start on its desk, and goes in first. Only the desk
  // filed away, or the server stopping, gives it back to its sender, with today's row and event.
  describe("a message held for a Worker the quota closed", () => {
    const ORDER = "the held order";
    const notDelivered = `Not delivered: ${WORKER} stopped before reading ${LEADER}'s message`;
    const returned = `<server-event type="undelivered" to="${WORKER}">${ORDER}</server-event>`;
    const rowsOn = (seat, from) => panel(instance, seat).slice(from).filter((row) => row.from === SERVER && row.failed === true).map((row) => row.text);

    // Held while the Worker still runs, then the Worker gone before the window resets, and the reset.
    async function heldThenReset() {
      const resets = RESETS();
      await fresh(readings(reading(0.96, { resets })));
      await tell(WORKER, userFrame("one")).answered;
      const sent = await tool(martin.secret, "message", { to: WORKER, text: ORDER });
      assert.match(sent.text, /has it/, JSON.stringify(sent));
      await end(WORKER, 500);
      const from = { said: said.length, leader: panel(instance, LEADER).length, worker: panel(instance, WORKER).length };
      now = resets + 1;
      tick(chat);
      await settle(500);
      return from;
    }

    it("waits for the Worker's next start on its desk, and goes in ahead of what that start brings", async () => {
      const from = await heldThenReset();
      assert.deepEqual(rowsOn(LEADER, from.leader), [], "the sender was told it was not delivered");
      assert.deepEqual(rowsOn(WORKER, from.worker), [], "the Worker's panel says it was not delivered");
      assert.ok(!heardIn(martin.log).includes(returned), heardIn(martin.log).join("\n"));
      const again = await seatUp(WORKER);
      assert.equal((await tool(martin.secret, "message", { to: WORKER, text: "the new order" })).text, `sent to ${WORKER}`);
      const heard = await told(again.log, 2);
      assert.deepEqual(heard.slice(0, 2), [`<message from="${LEADER}">${ORDER}</message>`, `<message from="${LEADER}">the new order</message>`]);
    });

    it("goes back to its sender, with the row and the event, once the Worker's desk is filed away", async () => {
      const from = await heldThenReset();
      try {
        assert.equal((await tool(martin.secret, "retire", { name: WORKER })).refused, false);
        assert.ok(await waitFor(() => (rowsOn(LEADER, from.leader).includes(notDelivered) ? true : null)), rowsOn(LEADER, from.leader).join("\n"));
        assert.ok(await waitFor(() => (heardIn(martin.log).includes(returned) ? true : null)), heardIn(martin.log).join("\n"));
        await settle(300);
        assert.ok(!fs.existsSync(path.join(instance, "desks", WORKER)), "a row opened the filed desk's directory again");
      } finally {
        hire(instance, WORKER);
      }
    });

    // A start that fails — no runtime where the pin says — takes nothing with it: what waited
    // still waits, and goes in first at the start that works.
    it("still waits when the Worker's next start fails, and goes in first at the start after it", async () => {
      await heldThenReset();
      await assert.rejects(seatUp(WORKER, { XDG_DATA_HOME: path.join(instance, "temp", "no-runtime") }), /is not at/);
      const again = await seatUp(WORKER);
      const heard = await told(again.log, 1);
      assert.equal(heard[0], `<message from="${LEADER}">${ORDER}</message>`);
    });

    // The sender's side, as the addressee's: a desk filed away while its message waited is not
    // opened again by the row that gives it back, and is told nothing.
    it("gives back nothing to a sender whose desk was filed away while it waited", async () => {
      const resets = RESETS();
      await fresh(readings(reading(0.96, { resets })));
      await tell(WORKER, userFrame("one")).answered;
      const other = await seatUp(OTHER);
      const sent = await tool(other.secret, "message", { to: WORKER, text: ORDER });
      assert.match(sent.text, /has it/, JSON.stringify(sent));
      await end(WORKER, 500);
      await end(OTHER, 500);
      now = resets + 1;
      tick(chat);
      await settle(500);
      try {
        assert.equal((await tool(martin.secret, "retire", { name: OTHER })).refused, false);
        const from = said.length;
        assert.equal((await tool(martin.secret, "retire", { name: WORKER })).refused, false);
        await settle(500);
        assert.ok(!fs.existsSync(path.join(instance, "desks", OTHER)), "a row opened the filed sender's desk again");
        assert.deepEqual(said.slice(from).filter((line) => line.split(" ")[1] === OTHER), [], "the filed sender was told");
      } finally {
        hire(instance, WORKER);
        // What a failing check left under the freed name would refuse the hire and hide the failure.
        fs.rmSync(path.join(instance, "desks", OTHER), { recursive: true, force: true });
        hire(instance, OTHER);
      }
    });

    it("goes back to its sender, with the row and the event, when the server stops", async () => {
      const from = await heldThenReset();
      try {
        stopping(chat);
        assert.ok(await waitFor(() => (rowsOn(LEADER, from.leader).includes(notDelivered) ? true : null)), rowsOn(LEADER, from.leader).join("\n"));
        assert.ok(await waitFor(() => (heardIn(martin.log).includes(returned) ? true : null)), heardIn(martin.log).join("\n"));
        assert.deepEqual(rowsOn(WORKER, from.worker), [notDelivered]);
      } finally {
        chat.stopping = false;
      }
    });
  });

  it("the interrupt patience bounds the wait: a run that ignores the interrupt still gets the critical frame", async () => {
    const resets = RESETS();
    await fresh({ OPENOVAI_STAND_IN_SLOW: "12000", OPENOVAI_STAND_IN_IGNORES_INTERRUPT: "1", ...readings(reading(0.96, { resets })) });
    const began = Date.now();
    tell(WORKER, userFrame("deaf"));
    const arrived = await waitFor(() => (readIn(paul.log).length >= 2 ? Date.now() - began : null));
    assert.ok(arrived !== null, "the critical frame was never written");
    assert.ok(arrived >= INTERRUPT_PATIENCE - 50, `written after ${arrived} ms, before the patience ran out`);
    assert.match(readIn(paul.log)[1], /^<server-event type="closing" why="quota"/);
  });

  it("holds a message to a stopped Leader before spawning it, and spawns once when the window resets", async () => {
    const resets = RESETS();
    await fresh(readings(reading(0.96, { resets })));
    await tell(WORKER, userFrame("one")).answered;
    await end(LEADER, 500);
    const spawns = readLog(unexpected);
    const held = await page("POST", `/sessions/${LEADER}/message`, { text: "wake up" });
    assert.equal(JSON.parse(held.body).delivered, false);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(running(LEADER), false);
    assert.equal(readLog(unexpected), spawns);
    const woke = () => panel(instance, LEADER).findLast((row) => row.text === "wake up").delivered;
    assert.equal(woke(), undefined, "a row held before the spawn reads delivered");
    now = resets + 1;
    martin = await spawnedBy(LEADER, async () => {
      tick(chat);
      await waitFor(() => (running(LEADER) ? true : null));
    });
    assert.equal(callsIn(martin.log).length, 1);
    // The Worker's close for the spent window ended at its deadline meanwhile, and that is told too.
    assert.equal((await told(martin.log, 1))[0], "<user>wake up</user>");
    assert.equal(woke(), true, "the row is not marked delivered once the spawn took its frame");
    await closedAtTheReset();
  });

  // The Leader went cold before the reset — idle, with a hire held on the window — and nothing
  // else would start it: the reset does.
  it("starts a stopped Leader when a window that reached a stage resets, and tells it quota-reset", async () => {
    const resets = RESETS();
    await fresh(readings(reading(0.91, { resets })));
    await tell(WORKER, userFrame("one")).answered;
    await end(LEADER, 500);
    now = resets + 1;
    martin = await spawnedBy(LEADER, async () => {
      tick(chat);
      await waitFor(() => (running(LEADER) ? true : null));
    });
    assert.deepEqual(await told(martin.log, 1), ['<server-event type="quota-reset" window="5h"/>']);
  });

  // A held event goes the one way any event to the Leader goes: written at the release, and once
  // more if the Leader that took it ended before reading it. Its ending is drawn once.
  it("a held event released to a Leader that ends unread is written once more, and draws one row", async () => {
    const resets = RESETS();
    await fresh(readings(reading(0.96, { resets })));
    await tell(WORKER, userFrame("one")).answered;
    await end(LEADER, 500);
    const from = said.length;
    const rowsFrom = panel(instance, LEADER).length;
    // The first event the release writes is the turn the Leader dies in; the done event behind it
    // is the one it never read.
    const idle = deliver(chat, LEADER, serverEvent("idle", { who: WORKER, minutes: "30" })).held;
    assert.equal(idle?.window, "5h");
    const heldRows = panel(instance, LEADER).slice(rowsFrom).map((row) => row.text);
    assert.ok(heldRows.includes(heldLine(idle, "an idle event")), heldRows.join("\n"));
    assert.equal(deliver(chat, LEADER, serverEvent("done", { who: WORKER })).held?.window, "5h");
    const before_ = { ...process.env };
    process.env.OPENOVAI_STAND_IN_LOG = nextLog(LEADER);
    process.env.OPENOVAI_STAND_IN_BROKEN = "1";
    try {
      now = resets + 1;
      tick(chat);
      const redelivered = `redelivered ${LEADER} - done event, unread by the session that ended`;
      assert.ok(await waitFor(() => (said.slice(from).includes(redelivered) ? true : null)), said.slice(from).join("\n"));
      await settle(1000);
    } finally {
      Object.assign(process.env, before_);
      delete process.env.OPENOVAI_STAND_IN_BROKEN;
    }
    const written = said.slice(from).filter((line) => line.startsWith(`queued ${LEADER} - done event `));
    assert.equal(written.length, 2, said.slice(from).join("\n"));
    // One row per frame: the two turns the Leader died in (the idle event, the quota-reset event
    // written again), and the two events it never read, the done event among them.
    const rows = panel(instance, LEADER)
      .slice(rowsFrom)
      .filter((row) => row.from === SERVER && row.failed === true)
      .map((row) => row.text);
    const died = `${LEADER} stopped before answering: a model was never reached`;
    assert.deepEqual(rows.toSorted(), [died, died, `Not delivered: ${LEADER} stopped before reading the done event`, `Not delivered: ${LEADER} stopped before reading the stopped event`].toSorted());
  });

  it("a park forgets the resets to come: the parked room's Leader is not started at the reset", async () => {
    const resets = RESETS();
    await fresh(readings(reading(0.91, { resets })));
    await tell(WORKER, userFrame("one")).answered;
    await endEvery(500);
    assert.match((await parkRoom(chat)).text, /^parked: /);
    now = resets + 1;
    tick(chat);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(running(LEADER), false);
  });

  it("holds at the write what was queued behind a turn before the window closed, and releases it in arrival order", async () => {
    const resets = RESETS();
    await fresh({ OPENOVAI_STAND_IN_SLOW: "1500", ...readings(reading(0.96, { resets })) }, { OPENOVAI_STAND_IN_SLOW: "1500" });
    const ann = await spawnedBy(OTHER, () => tool(martin.secret, "hire", { name: OTHER }));
    assert.equal(ann.result.refused, false, ann.result.text);
    const long = tell(LEADER, userFrame("long"));
    // Queued behind the Leader's turn while the window was open: the page was told it went in.
    assert.deepEqual(JSON.parse((await page("POST", `/sessions/${LEADER}/message`, { text: "behind" })).body), { delivered: true });
    tell(WORKER, userFrame("one"));
    assert.equal((await told(paul.log, 2)).at(-1).startsWith('<server-event type="closing" why="quota"'), true);
    // Told after the window closed: one behind the Worker's critical turn, one to an idle seat.
    assert.equal(JSON.parse((await page("POST", `/sessions/${WORKER}/message`, { text: "to paul" })).body).delivered, false);
    assert.equal(JSON.parse((await page("POST", `/sessions/${OTHER}/message`, { text: "to ann" })).body).delivered, false);
    assert.equal((await long.answered).text, "a reply");
    assert.equal((await told(martin.log, 2)).at(-1).startsWith('<server-event type="quota-low" stage="critical"'), true);
    // The Leader's critical turn over, "behind" is next — and held at the write, not written.
    // (The page's own events to the Leader about the two messages are held beside it.)
    const heldUser = (seat) => quota.held(seat).filter((entry) => entry.frame.kind === "user").length;
    assert.ok(await waitFor(() => (heldUser(LEADER) === 1 ? true : null)), "behind was not held at the write");
    assert.ok(await waitFor(() => (heldUser(WORKER) === 1 ? true : null)), "to paul was not held at the write");
    await settle();
    assert.ok(!heardIn(martin.log).includes("<user>behind</user>"), heardIn(martin.log).join("\n"));
    assert.ok(!heardIn(paul.log).includes("<user>to paul</user>"), heardIn(paul.log).join("\n"));
    assert.ok(!heardIn(ann.log).includes("<user>to ann</user>"), heardIn(ann.log).join("\n"));
    now = resets + 1;
    const before_ = said.length;
    tick(chat);
    // Arrival order, not the order the gate got to them: "to paul" was told before "to ann" and
    // held after it, behind a turn.
    assert.deepEqual(
      said.slice(before_).filter((line) => line.startsWith("released ") && line.endsWith(" - user")),
      [`released ${LEADER} - user`, `released ${WORKER} - user`, `released ${OTHER} - user`],
    );
    // The Leader's release is one queue in arrival order: "behind", then the page's two events;
    // the reset is told after what the window held.
    assert.deepEqual((await told(martin.log, 3)).slice(2), [
      "<user>behind</user>",
      `<server-event type="user-typed" who="${WORKER}">to paul</server-event>`,
      `<server-event type="user-typed" who="${OTHER}">to ann</server-event>`,
      '<server-event type="quota-reset" window="5h"/>',
    ]);
    assert.equal((await told(paul.log, 3)).at(-1), "<user>to paul</user>");
    assert.equal((await told(ann.log, 2)).at(-1), "<user>to ann</user>");
    await end(OTHER, 500);
  });

  // A frame queued while the window was open drew nothing when it went in; held when its turn
  // came, it is said on the panel then, with what it is — or the seat reads as busy or ignoring.
  it("says on the panel what was held at the write, and what it is", async () => {
    const resets = RESETS();
    await fresh(readings(reading(0.96, { resets })), { OPENOVAI_STAND_IN_SLOW: "1500" });
    const rows = panel(instance, LEADER).length;
    const long = tell(LEADER, userFrame("long"));
    assert.deepEqual(JSON.parse((await page("POST", `/sessions/${LEADER}/message`, { text: "behind" })).body), { delivered: true });
    tell(LEADER, messageFrame(WORKER, "a note"));
    tell(WORKER, userFrame("one"));
    assert.equal((await told(paul.log, 2)).at(-1).startsWith('<server-event type="closing" why="quota"'), true);
    assert.equal((await long.answered).text, "a reply");
    const heldOnLeader = () => quota.held(LEADER).filter((entry) => entry.frame.kind !== "server-event").length;
    assert.ok(await waitFor(() => (heldOnLeader() === 2 ? true : null)), "behind and the note were not held at the write");
    const since = panel(instance, LEADER).slice(rows);
    const lines = since.filter((row) => row.from === SERVER && row.text.startsWith("Limit exhausted"));
    assert.deepEqual(lines.map((row) => row.text), [
      `Limit exhausted (5-hour window), reset at ${quota.hhmm(resets)}, your message is waiting`,
      `Limit exhausted (5-hour window), reset at ${quota.hhmm(resets)}, the message from ${WORKER} is waiting`,
    ]);
    assert.ok(since.findIndex((row) => row.text === "behind") < since.indexOf(lines[0]), "the line came before the row it is about");
    now = resets + 1;
    tick(chat);
    assert.ok(await waitFor(() => (heardIn(martin.log).includes(`<message from="${WORKER}">a note</message>`) ? true : null)), heardIn(martin.log).join("\n"));
    await closedAtTheReset();
  });

  // A peer in a busy chat sends a message a minute while the window is spent: each is held, and
  // the panel says so once per thing waiting, not once per frame.
  it("says a held line once per window for each thing waiting, however many frames it holds", async () => {
    const resets = RESETS();
    await fresh(readings(reading(0.96, { resets })));
    await tell(WORKER, userFrame("one")).answered;
    await end(LEADER, 500);
    const rowsFrom = panel(instance, LEADER).length;
    for (const text of ["one", "two", "three"]) {
      assert.equal(deliver(chat, LEADER, peerFrame("telegram", text)).held?.window, "5h");
    }
    assert.equal(deliver(chat, LEADER, peerFrame("luna", "hello")).held?.window, "5h");
    assert.equal(deliver(chat, LEADER, messageFrame(WORKER, "a note")).held?.window, "5h");
    assert.equal(deliver(chat, LEADER, messageFrame(WORKER, "another")).held?.window, "5h");
    // The User's own lines are answered each time: a typed line with no row reads as ignored.
    assert.equal(deliver(chat, LEADER, userFrame("first")).held?.window, "5h");
    assert.equal(deliver(chat, LEADER, userFrame("second")).held?.window, "5h");
    assert.equal(quota.held(LEADER).length, 8, "every frame is held, only the line is said once");
    const lines = panel(instance, LEADER)
      .slice(rowsFrom)
      .filter((row) => row.from === SERVER && row.text.startsWith("Limit exhausted"))
      .map((row) => row.text);
    const at = quota.hhmm(new Date(resets).toISOString());
    assert.deepEqual(lines, [
      `Limit exhausted (5-hour window), reset at ${at}, the message from the peer telegram is waiting`,
      `Limit exhausted (5-hour window), reset at ${at}, the message from the peer luna is waiting`,
      `Limit exhausted (5-hour window), reset at ${at}, the message from ${WORKER} is waiting`,
      `Limit exhausted (5-hour window), reset at ${at}, your message is waiting`,
      `Limit exhausted (5-hour window), reset at ${at}, your message is waiting`,
    ]);
  });

  // A spent window holds every start until it resets, a successor's too: the Leader restarting
  // itself then is stopped instead. What arrived during its last turn is still on the queue when
  // the process ends, and is answered so; the next thing addressed to it after the reset starts it.
  it("a Leader's restart while the window is closed is a stop: no successor, the carried turns answered so", async () => {
    const resets = RESETS();
    await fresh({}, { OPENOVAI_STAND_IN_SLOW: "400", ...readings(reading(0.96, { resets })), ...callsThen("restart_session", 'stage="critical"') });
    const spawns = readLog(unexpected);
    tell(LEADER, userFrame("one"));
    assert.match((await told(martin.log, 2)).at(-1), /^<server-event type="quota-low" stage="critical"/);
    const carried = tell(LEADER, userFrame("carried"));
    assert.ok(await gone(LEADER), said.slice(-12).join("\n"));
    assert.equal(deskTitle(instance, LEADER), "restart_session by the stand-in");
    await settle();
    assert.equal(running(LEADER), false);
    assert.equal(readLog(unexpected), spawns, "a successor was started through the closed gate");
    assert.ok(said.includes(`restart ${LEADER} - no successor: stopped, 5h exhausted until ${new Date(resets).toISOString()}`), said.slice(-8).join("\n"));
    assert.deepEqual(await carried.answered, { ended: true, unread: true, text: `${LEADER} stopped: the 5h window is exhausted, reset at ${quota.hhmm(resets)}`, of: { kind: "user", from: null, event: null } });
  });

  // Fable's own weekly window reaches the gate from the usage endpoint (usage.mjs hands it in as
  // `saw("usage", ...)`, checked in tests/usage.test.mjs), never on a process's frame; here the
  // reading is handed in the same way while a fable Worker is mid-turn.
  it("fable's own window, read with nothing configured, touches seats on that model only", async () => {
    try {
      const resets = now + 3 * 24 * 60 * MINUTE;
      await fresh({});
      // The reading below is handed over in-process once the turn is heard, so what the turn has
      // to outlast is a synchronous call.
      const zed = await spawnedBy("Zed", () => tool(martin.secret, "hire", { name: "Zed", model: "fable" }), { OPENOVAI_STAND_IN_SLOW: "1200" });
      assert.equal(zed.result.refused, false, zed.result.text);
      assert.match(callsIn(zed.log)[0], /--model fable/);
      const busy = tell("Zed", userFrame("busy"));
      await told(zed.log, 1);
      quota.saw("usage", null, { unifiedWindows: { [quota.FABLE_WINDOW]: { utilization: 0.99, resetsAt: resets } } }, now);
      assert.deepEqual(await busy.answered, { interrupted: true, text: "interrupted" });
      const frames = await told(zed.log, 2);
      assert.match(frames[1], /^<server-event type="closing" why="quota" window="7d-fable" resets="[^"]+" model="fable" interrupted="true" deadline="\d+">/);
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.deepEqual(heardIn(paul.log), []);
      assert.deepEqual(heardIn(martin.log), []);
      assert.equal(JSON.parse((await page("POST", `/sessions/${LEADER}/message`, { text: "opus goes" })).body).delivered, true);
      assert.deepEqual(await tool(martin.secret, "message", { to: "Zed", text: "fable is held" }), {
        text: `Zed has it. Limit exhausted (7-day fable window), reset at ${quota.hhmm(resets)}, your message is waiting`,
        refused: false,
        error: null,
      });
      const bo = await spawnedBy("Bo", () => tool(martin.secret, "hire", { name: "Bo", model: "opus" }));
      assert.equal(bo.result.refused, false, bo.result.text);
      assert.match((await tool(martin.secret, "hire", { name: "Cy", model: "fable" })).text, /^held: quota \(7d-fable resets /);
      assert.equal(running("Cy"), false);
    } finally {
      await endEvery(500);
      quota.forget();
      for (const name of ["Zed", "Bo"]) {
        remove(path.join(instance, "desks", name), path.join(instance, "desks", name));
      }
    }
  });
});

// The Leader's own wake-up call: set with `wake`, kept until its time, told then with its why,
// and named to the page all the while — beside a quota reset that will start the Leader anyway.
describe("the Leader's wake-up call", () => {
  let martin = null;
  const shown = [];
  let unsubscribe = null;
  const hhmm = (at) => `${String(new Date(at).getHours()).padStart(2, "0")}:${String(new Date(at).getMinutes()).padStart(2, "0")}`;

  before(async () => {
    await endEvery(500);
    quota.forget();
    unsubscribe = subscribe((event) => {
      if (event.name === "wake") shown.push(event.data);
    });
    martin = await seatUp(LEADER);
  });

  after(async () => {
    unsubscribe();
    chat.wake = null;
    quota.forget();
    await endEvery(500);
  });

  it("refuses a call it cannot keep, answers what is set, and is the Leader's alone", async () => {
    const refused = {
      noWhy: await tool(martin.secret, "wake", { at: "21:30" }),
      long: await tool(martin.secret, "wake", { at: "21:30", why: "x".repeat(61) }),
      time: await tool(martin.secret, "wake", { at: "25:00", why: "late" }),
      unread: await tool(martin.secret, "wake", { at: "5h", why: "the reset" }),
      passed: await tool(martin.secret, "wake", { at: "2020-01-01 10:00", why: "long ago" }),
    };
    assert.ok(Object.values(refused).every((answer) => answer.refused), JSON.stringify(refused));
    assert.equal(refused.noWhy.text, "say why: it is what you are woken with, and it shows on your panel line");
    assert.equal(refused.long.text, "why shows on your panel line: say it in 60 characters or fewer");
    assert.match(refused.time.text, /^at is hh:mm, a date and time as YYYY-MM-DD hh:mm, or a quota window's key \(5h, 7d\) once its reset has been read \(got "25:00"\)$/);
    assert.match(refused.unread.text, /^at is hh:mm/);
    assert.match(refused.passed.text, /has passed$/);
    assert.deepEqual(await tool(martin.secret, "wake", {}), { text: "No wake-up is set.", refused: false, error: null });
    const paul = await seatUp(WORKER);
    assert.deepEqual(await tool(paul.secret, "wake", { at: "21:30", why: "x" }), { text: "wake is not offered to you", refused: true, error: null });
    await end(WORKER, 500);
    assert.equal(chat.wake ?? null, null);
  });

  it("starts the stopped Leader at the time it set, with its why, and names it to the page until then", async () => {
    const at = now + 10 * MINUTE;
    const set = await tool(martin.secret, "wake", { at: hhmm(at), why: "the 5h window resets" });
    assert.equal(set.refused, false, set.text);
    const minute = new Date(at);
    minute.setSeconds(0, 0);
    assert.deepEqual(wakeOf(chat), { at: minute.toISOString(), why: "the 5h window resets" });
    assert.deepEqual(shown.at(-1), wakeOf(chat));
    const replaced = await tool(martin.secret, "wake", { at: hhmm(at), why: "batch two" });
    assert.match(replaced.text, /^You will be woken .+, for: batch two\. It replaces the one of .+, for: the 5h window resets\.$/);
    tick(chat);
    assert.equal(heardIn(martin.log).some((one) => one.includes('type="wake"')), false, "not before its time");
    await end(LEADER, 500);
    now = minute.getTime() + 1;
    martin = await spawnedBy(LEADER, async () => {
      tick(chat);
      await waitFor(() => (running(LEADER) ? true : null));
    });
    assert.deepEqual(await told(martin.log, 1), ['<server-event type="wake">batch two</server-event>']);
    assert.equal(wakeOf(chat), null);
    assert.equal(shown.at(-1), null);
  });

  // The wake-up comes at its time, not at the next tick: the clock passes it with no tick, and
  // the Leader is told all the same.
  it("wakes the Leader at the time it set without waiting for the minute's tick", async () => {
    const minute = new Date(now + 10 * MINUTE);
    minute.setSeconds(0, 0);
    now = minute.getTime() - 50;
    assert.equal((await tool(martin.secret, "wake", { at: hhmm(minute), why: "on the dot" })).refused, false);
    now = minute.getTime() + 1;
    assert.ok((await toldUntil(martin.log, '<server-event type="wake">on the dot</server-event>')).length > 0);
    assert.equal(chat.wake, null);
    assert.equal(shown.at(-1), null, "and the line drops it");
  });

  // A Leader that runs is told as a stopped one is, and the line drops the time the same tick.
  it("leaves the line when a wake-up or a reset passes while the Leader runs", async () => {
    const at = now + 10 * MINUTE;
    assert.equal((await tool(martin.secret, "wake", { at: hhmm(at), why: "while it runs" })).refused, false);
    const minute = new Date(at);
    minute.setSeconds(0, 0);
    now = minute.getTime() + 1;
    tick(chat);
    assert.equal(running(LEADER), true);
    assert.ok((await toldUntil(martin.log, '<server-event type="wake">while it runs</server-event>')).length > 0);
    assert.equal(shown.at(-1), null);
    const resets = Math.floor((now + 30 * MINUTE) / 1000);
    quota.saw("usage", null, { unifiedWindows: { five_hour: { utilization: 0.91, resetsAt: resets } } }, now);
    assert.deepEqual(shown.at(-1), { at: new Date(resets * 1000).toISOString(), why: "quota reset", window: "5-hour" });
    now = resets * 1000 + 1;
    tick(chat);
    assert.ok((await toldUntil(martin.log, '<server-event type="quota-reset" window="5h"/>')).length > 0);
    assert.equal(shown.at(-1), null);
  });

  it("wakes at a window's reset that reached no stage, names a pending reset as one, and a park forgets both", async () => {
    const resets = now + 3 * 60 * MINUTE;
    quota.saw("usage", null, { unifiedWindows: { five_hour: { utilization: 0.5, resetsAt: Math.floor(resets / 1000) } } }, now);
    const set = await tool(martin.secret, "wake", { at: "5h", why: "next batch" });
    assert.equal(set.refused, false, set.text);
    assert.deepEqual(wakeOf(chat), { at: new Date(Math.floor(resets / 1000) * 1000).toISOString(), why: "next batch" });
    assert.match((await tool(martin.secret, "wake", { cancel: true })).text, /^Cancelled the wake-up of .+, for: next batch\.$/);
    quota.saw("usage", null, { unifiedWindows: { five_hour: { utilization: 0.91, resetsAt: Math.floor(resets / 1000) } } }, now);
    assert.deepEqual(wakeOf(chat), { at: new Date(Math.floor(resets / 1000) * 1000).toISOString(), why: "quota reset", window: "5-hour" });
    assert.deepEqual(shown.at(-1), wakeOf(chat));
    await tool(martin.secret, "wake", { at: hhmm(now + 10 * MINUTE), why: "sooner" });
    assert.equal(wakeOf(chat).why, "sooner", "the earlier of the two is the one named");
    await parkRoom(chat);
    assert.equal(wakeOf(chat), null);
    assert.equal(shown.at(-1), null);
  });
});
