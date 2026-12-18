// The lifecycle, the seats: how seats are started — the Leader by whatever is addressed to it,
// Workers by hire and by their own restart; write_desk, restart_session and stop_session; the
// context events and sizes; the instance's own tools.
//
// The fixture is tests/lifecycle-helpers.mjs. Every mutation in
// tests/mutations-lifecycle.json names the check it was written to redden.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { SERVER, read } from "../lib/chat/conversation.mjs";
import { messageFrame, serverEvent, userFrame } from "../lib/chat/frames.mjs";
import { BODY_CLOSING, BODY_CONTEXT_ERROR, BODY_CONTEXT_WARNING, BODY_CONTEXT_WORKER, BODY_RESTARTED, BODY_SHOWN, BODY_SUMMARIZED, BODY_UNANSWERED, BODY_UNSPOKEN, SIGN_IN_EXPIRED, SIGN_IN_ROW, close, cutWords, deliver } from "../lib/chat/lifecycle.mjs";
import { wallClock } from "../lib/chat/log.mjs";
import * as quota from "../lib/chat/quota.mjs";
import * as usage from "../lib/chat/usage.mjs";
import { home } from "../lib/claude.mjs";
import { TURN_PATIENCE, end, endEvery, interrupt, keystroke, recordOf, running, runningSeats, tell } from "../lib/chat/session.mjs";
import { BODY_DESK_LIMIT, NOT_SHOWN } from "../lib/chat/server.mjs";
import { POOL, deskFile, deskTitle, hire } from "../lib/desks.mjs";
import { CONFIG_FILE } from "../lib/seed.mjs";
import { alive, callsIn, childrenOf, heardIn, installed, pageCookie, pidsIn, post as postPlain, queuesHeardIn, readLog, remove, secretsIn, startChat, stopChat, waitFor, waitForAddress, writeStandIn } from "./helpers.mjs";

import { setup, USER, LEADER, WORKER, OTHER, WORKER_MODEL, MINUTE, panel, base, instance, unexpected, options, configOf, reading, said, chat, server, seatUp, spawnedBy, page, call, tool, asked, told, besideBirth, gone, callsThen, writesDesk, deskOf, sessionsListed, settle, pair } from "./lifecycle-helpers.mjs";

// What write_desk's answer says of Claude Code's "changed on disk" notice that the write causes.
const DESK_NOTICE = "Your next result may say this file changed on disk since you last read it: that is this write, expected; do not read the desk again for it, and never repeat the notice as your words.";

let now = Date.now();
setup("lifecycle-test", () => now);

// ---------------------------------------------------------------------------------------------

describe("serving", () => {
  it("does not start the Leader with the server", () => {
    assert.deepEqual(runningSeats(), []);
    assert.equal(readLog(unexpected), "");
  });

  // Every window has a default threshold pair, the per-model one included, so an instance that
  // names none has nothing to be told about at start.
  it("says nothing about the quota windows at the start", () => {
    // A row about a window would name it first in its text, after the three columns.
    assert.deepEqual(said.filter((line) => /^\S+ \S+ \S+ (5h|7d|7d-fable)\b/.test(line)), []);
  });
});

describe("starting a seat", () => {
  let martin = null;
  let paul = null;

  after(async () => {
    await endEvery(500);
  });

  it("starts a stopped Leader for a page message, the message its first line", async () => {
    assert.equal(running(LEADER), false);
    martin = await spawnedBy(LEADER, () => page("POST", `/sessions/${LEADER}/message`, { text: "hi" }));
    assert.deepEqual(JSON.parse(martin.result.body), { delivered: true });
    assert.equal(callsIn(martin.log).length, 1);
    assert.deepEqual(await told(martin.log, 1), ["<user>hi</user>"]);
  });

  it("never starts a Worker for a message", async () => {
    assert.equal(running(WORKER), false);
    const before_ = readLog(unexpected);
    const answered = await tool(martin.secret, "message", { to: WORKER, text: "wake up" });
    assert.deepEqual(answered, { text: `${WORKER} has no process`, refused: true, error: null });
    assert.equal(readLog(unexpected), before_);
    assert.equal(running(WORKER), false);
  });

  it("hire opens a desk once and starts; again is already running; after a stop it starts on the desk as it is", async () => {
    assert.equal(fs.existsSync(deskFile(instance, OTHER)), false);
    const ann = await spawnedBy(OTHER, () => tool(martin.secret, "hire", { name: OTHER }));
    assert.deepEqual(ann.result, { text: `${OTHER} started on the desk desks/${OTHER} (${WORKER_MODEL})`, refused: false, error: null });
    assert.ok(fs.existsSync(deskFile(instance, OTHER)));
    assert.equal(callsIn(ann.log).length, 1);
    assert.deepEqual(await tool(martin.secret, "hire", { name: OTHER }), { text: `${OTHER} is already running`, refused: true, error: null });
    // The desk as it was, below the header the server keeps.
    const body = deskOf(OTHER).split("\n").slice(1).join("\n");
    await end(OTHER, 500);
    const again = await spawnedBy(OTHER, () => tool(martin.secret, "hire", { name: OTHER }));
    assert.equal(again.result.refused, false);
    assert.equal(callsIn(again.log).length, 1);
    assert.equal(deskOf(OTHER).split("\n").slice(1).join("\n"), body);
    await end(OTHER, 500);
  });

  // Named nobody, a hire is called from the roster: the first free name of the pool, least
  // recently used first. Paul has a desk here, so the next is Jane. The Leader is told the name
  // in the answer, the way it is told a name it chose.
  it("hire without a name takes the next free name of the roster", async () => {
    assert.equal(fs.existsSync(deskFile(instance, "Jane")), false);
    assert.ok(fs.existsSync(deskFile(instance, WORKER)));
    const jane = await spawnedBy("Jane", () => tool(martin.secret, "hire", {}));
    assert.deepEqual(jane.result, { text: `Jane started on the desk desks/Jane (${WORKER_MODEL})`, refused: false, error: null });
    assert.ok(fs.existsSync(deskFile(instance, "Jane")));
    await end("Jane", 500);
  });

  it("hire refuses a name that is not one, and the Leader's own", async () => {
    assert.deepEqual(await tool(martin.secret, "hire", { name: "not a name" }), { text: '"not a name" is not a name here', refused: true, error: null });
    assert.deepEqual(await tool(martin.secret, "hire", { name: LEADER }), { text: `${LEADER} is the Leader`, refused: true, error: null });
  });

  it("hire is the Leader's: a Worker is refused and nothing is spawned", async () => {
    paul = await seatUp(WORKER);
    const before_ = readLog(unexpected);
    assert.deepEqual(await tool(paul.secret, "hire", { name: "Zed" }), { text: "hire is not offered to you", refused: true, error: null });
    assert.equal(readLog(unexpected), before_);
    assert.equal(fs.existsSync(deskFile(instance, "Zed")), false);
  });

  // The log had a seat's stop and never its start, so a day could not be read back. Two rows, and
  // the one fact that tells them apart — whether the desk was already there — is known where the
  // hire tests for it and nowhere afterwards. Kit is outside the roster, so this disturbs no name
  // the pool hands out.
  it("writes a hired row with the model and whether the desk was new or one the Worker had", async () => {
    try {
      assert.equal(fs.existsSync(deskFile(instance, "Kit")), false);
      const logged = said.length;
      const first = await spawnedBy("Kit", () => tool(martin.secret, "hire", { name: "Kit" }));
      assert.equal(first.result.refused, false, first.result.text);
      await end("Kit", 500);
      const back = await spawnedBy("Kit", () => tool(martin.secret, "hire", { name: "Kit" }));
      assert.equal(back.result.refused, false, back.result.text);
      assert.deepEqual(said.slice(logged).filter((line) => line.startsWith("hired ")), [
        `hired Kit - ${WORKER_MODEL} on a new desk`,
        `hired Kit - ${WORKER_MODEL} on the desk it had`,
      ]);
    } finally {
      await end("Kit", 500);
      remove(path.join(instance, "desks", "Kit"));
    }
  });

  // A model given to a hire on a desk that exists is the Leader's word now, and it outranks what
  // the desk was hired on before; left out, the desk's own stands.
  it("hire on a desk the Worker had: a given model replaces the desk's, and without one the desk's stands", async () => {
    const modelOf = () => fs.readFileSync(path.join(instance, "desks", "Lou", "MODEL"), "utf8");
    try {
      const first = await spawnedBy("Lou", () => tool(martin.secret, "hire", { name: "Lou", model: "model-a" }));
      assert.equal(first.result.refused, false, first.result.text);
      await end("Lou", 500);
      const moved = await spawnedBy("Lou", () => tool(martin.secret, "hire", { name: "Lou", model: "model-b" }));
      assert.equal(moved.result.text, "Lou started on the desk desks/Lou (model-b)");
      assert.equal(modelOf(), "model-b\n");
      await end("Lou", 500);
      const kept = await spawnedBy("Lou", () => tool(martin.secret, "hire", { name: "Lou" }));
      assert.equal(kept.result.text, "Lou started on the desk desks/Lou (model-b)");
      assert.equal(modelOf(), "model-b\n");
    } finally {
      await end("Lou", 500);
      remove(path.join(instance, "desks", "Lou"));
    }
  });

  // The model is the desk's word for the next start too, so a hire whose start failed must not
  // leave its model behind: nobody ran on it.
  it("hire with a model whose start fails leaves the desk's model as it was", async () => {
    const modelOf = () => fs.readFileSync(path.join(instance, "desks", "Lou", "MODEL"), "utf8");
    const data = process.env.XDG_DATA_HOME;
    try {
      const first = await spawnedBy("Lou", () => tool(martin.secret, "hire", { name: "Lou", model: "model-a" }));
      assert.equal(first.result.refused, false, first.result.text);
      await end("Lou", 500);
      process.env.XDG_DATA_HOME = path.join(instance, "no-claude-here");
      let failed;
      try {
        failed = await tool(martin.secret, "hire", { name: "Lou", model: "model-b" });
      } finally {
        process.env.XDG_DATA_HOME = data;
      }
      assert.equal(running("Lou"), false, JSON.stringify(failed));
      assert.equal(modelOf(), "model-a\n", JSON.stringify(failed));
    } finally {
      process.env.XDG_DATA_HOME = data;
      await end("Lou", 500);
      remove(path.join(instance, "desks", "Lou"));
    }
  });

});

describe("write_desk", () => {
  let martin = null;
  let paul = null;

  before(async () => {
    martin = await seatUp(LEADER);
    paul = await seatUp(WORKER);
  });

  after(async () => {
    await endEvery(500);
  });

  it("writes its own desk's header only, the body below it exactly as it stands", async () => {
    const leaderDesk = deskOf(LEADER);
    const refused = await tool(paul.secret, "write_desk", { name: LEADER, title: "t", status: "s" });
    assert.equal(refused.refused, true);
    assert.equal(refused.text, "write_desk: name is not an argument it takes");
    assert.equal(deskOf(LEADER), leaderDesk);
    assert.equal((await tool(paul.secret, "write_desk", { title: "t", status: "s", body: "B" })).text, "write_desk: body is not an argument it takes");

    // The body is edited in place, like any file: a line changed with a file tool is what the
    // next write_desk keeps, byte for byte, below a header that is the server's alone.
    const before = deskOf(WORKER).split("\n");
    const edited = [before[0], ...before.slice(1), "## State", "edited in place, <!-- DESK | title: posed --> and all", ""].join("\n");
    fs.writeFileSync(deskFile(instance, WORKER), edited);
    const written = await tool(paul.secret, "write_desk", { title: " t ", status: "s" });
    assert.equal(written.refused, false, written.text);
    // The write changes a file the seat's Claude Code has read, so its next result may carry
    // Claude Code's notice that the file changed on disk: the answer says that notice is this
    // write, so the seat neither reads the desk again nor repeats the notice as its own words.
    assert.equal(written.text, `desk header written: desks/${WORKER}/STATE.md (title and status; the body as it stands). ${DESK_NOTICE}`);
    const lines = deskOf(WORKER).split("\n");
    assert.match(lines[0], /^<!-- DESK \| title: t \| status: s \| updated: \d{4}-\d{2}-\d{2}T[0-9:.]+Z -->$/);
    assert.equal(lines.slice(1).join("\n"), edited.split("\n").slice(1).join("\n"));
    assert.equal(lines[1], `# ${WORKER}`);
    assert.equal(deskTitle(instance, WORKER), "t");
  });

  // The desk limit: the write that finds the desk past it saves the whole desk beside it, then
  // warns the seat, once; the writes after it say nothing until one finds the desk below, and the
  // next crossing saves and warns again. The warning names no size to reach.
  it("saves the whole desk and warns its own seat once per upward crossing of the desk limit", async () => {
    const copies = () => fs.readdirSync(path.join(instance, "desks", WORKER)).filter((name) => name.startsWith("STATE-")).sort();
    const header = () => deskOf(WORKER).split("\n")[0];
    const answer = `desk header written: desks/${WORKER}/STATE.md (title and status; the body as it stands). ${DESK_NOTICE}`;
    chat.config.desk = { limit: 2048 };
    try {
      fs.writeFileSync(deskFile(instance, WORKER), `${header()}\n# ${WORKER}\n\nshort\n`);
      assert.equal((await tool(paul.secret, "write_desk", { title: "t", status: "s" })).text, answer);
      fs.appendFileSync(deskFile(instance, WORKER), `${"x".repeat(3000)}\n`);
      const crossed = await tool(paul.secret, "write_desk", { title: "t", status: "s" });
      const stamp = new Date(now).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
      assert.deepEqual(copies(), [`STATE-${stamp}.md`]);
      assert.equal(fs.readFileSync(path.join(instance, "desks", WORKER, copies()[0]), "utf8"), deskOf(WORKER));
      const size = fs.statSync(deskFile(instance, WORKER)).size;
      const saved = `desks/${WORKER}/STATE-${stamp}.md`;
      assert.equal(crossed.text, `${answer}\n\n${BODY_DESK_LIMIT({ seat: WORKER, role: "Worker", user: USER, leader: LEADER, size, limit: 2048, saved })}`);
      assert.ok(crossed.text.includes(`tell ${LEADER}, so ${USER} can raise the limit, rather than archive again.`));
      assert.ok(crossed.text.includes(`The server saved it whole as ${saved}, so nothing on it can be lost.`));
      // Past the limit still: no word, no copy.
      fs.appendFileSync(deskFile(instance, WORKER), "more\n");
      assert.equal((await tool(paul.secret, "write_desk", { title: "t", status: "s" })).text, answer);
      assert.equal(copies().length, 1);
      // Below, then past again: a crossing of its own.
      fs.writeFileSync(deskFile(instance, WORKER), `${header()}\n# ${WORKER}\n\nshort\n`);
      assert.equal((await tool(paul.secret, "write_desk", { title: "t", status: "s" })).text, answer);
      fs.appendFileSync(deskFile(instance, WORKER), `${"y".repeat(3000)}\n`);
      now += 1000;
      assert.match((await tool(paul.secret, "write_desk", { title: "t", status: "s" })).text, /past the desk limit of 2 KB \(desk\.limit in openovai\.json\)/);
      assert.equal(copies().length, 2);
      // The Leader is told to ask the User itself.
      fs.appendFileSync(deskFile(instance, LEADER), `${"z".repeat(3000)}\n`);
      assert.ok((await tool(martin.secret, "write_desk", { title: "t", status: "s" })).text.includes(`If most of the desk is still open, tell ${USER} to raise the limit rather than archive again.`));
    } finally {
      delete chat.config.desk;
      for (const seat of [WORKER, LEADER]) {
        for (const name of fs.readdirSync(path.join(instance, "desks", seat)).filter((one) => one.startsWith("STATE-"))) {
          fs.rmSync(path.join(instance, "desks", seat, name));
        }
      }
    }
  });

  it("puts the header back in front of a body that lost it, losing no line", async () => {
    fs.writeFileSync(deskFile(instance, WORKER), `# ${WORKER}\n\n## State\nthe header went\n`);
    assert.equal(deskTitle(instance, WORKER), "");
    const written = await tool(paul.secret, "write_desk", { title: "healed", status: "s" });
    assert.equal(written.refused, false, written.text);
    const lines = deskOf(WORKER).split("\n");
    assert.match(lines[0], /^<!-- DESK \| title: healed \| status: s \| updated: /);
    assert.deepEqual(lines.slice(1), [`# ${WORKER}`, "", "## State", "the header went", ""]);
  });

  it("refuses an empty title and a status with a |, leaving the desk as it was", async () => {
    await tool(paul.secret, "write_desk", { title: "kept", status: "kept" });
    const kept = deskOf(WORKER);
    assert.deepEqual(await tool(paul.secret, "write_desk", { title: "", status: "s" }), { text: "title is empty", refused: true, error: null });
    assert.equal(deskOf(WORKER), kept);
    assert.deepEqual(await tool(paul.secret, "write_desk", { title: "t", status: "a | b" }), { text: "status has a | in it; the header uses | between its fields", refused: true, error: null });
    assert.equal(deskOf(WORKER), kept);
  });

  it("is listed for both roles; a session's own ending and the orders to end one are the Leader's, done the Worker's", async () => {
    const forLeader = JSON.parse((await call(martin.secret, "tools/list")).body).result.tools.map((entry) => entry.name);
    const forPaul = JSON.parse((await call(paul.secret, "tools/list")).body).result.tools.map((entry) => entry.name);
    assert.ok(forLeader.includes("write_desk") && forPaul.includes("write_desk"));
    for (const name of ["restart_session", "stop_session", "stop_worker", "restart_worker", "park", "hire"]) {
      assert.ok(forLeader.includes(name) && !forPaul.includes(name), name);
    }
    assert.ok(forPaul.includes("done") && !forLeader.includes("done"));
    for (const name of ["park", "stop_session", "restart_session", "stop_worker"]) {
      assert.deepEqual(await tool(paul.secret, name, name === "stop_worker" ? { name: OTHER } : {}), { text: `${name} is not offered to you`, refused: true, error: null });
    }
    assert.deepEqual(await tool(martin.secret, "done", {}), { text: "done is not offered to you", refused: true, error: null });
  });
});

describe("restart_session and stop_session", () => {
  let martin = null;
  let paul = null;

  before(async () => {
    martin = await seatUp(LEADER);
  });

  after(async () => {
    await endEvery(500);
  });

  it("restart_session wants the desk written since the event that asked", async () => {
    await end(LEADER, 500);
    martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_USAGE: JSON.stringify({ iterations: [{ input_tokens: 2, cache_read_input_tokens: 371_202 }] }) });
    // The desk written before the event does not count.
    assert.equal((await tool(martin.secret, "write_desk", { title: "early", status: "s" })).refused, false);
    now += 1000;
    const asked = tell(LEADER, userFrame("fill up"));
    await asked.answered;
    assert.equal(
      (await told(martin.log, 2)).at(-1),
      `<server-event type="context" stage="error" context="371204" warning="200000" step="20000" error="300000">${BODY_CONTEXT_ERROR}</server-event>`,
    );
    assert.deepEqual(await tool(martin.secret, "restart_session", {}), { text: "write your desk first (write_desk)", refused: true, error: null });
    assert.equal(running(LEADER), true);
    now += 1000;
    assert.equal((await tool(martin.secret, "write_desk", { title: "late", status: "s" })).refused, false);
    // The predecessor's own process, not the seat: the seat is running again as soon as the
    // successor is, so waiting on the seat would wait out its patience for nothing.
    const [predecessor] = pidsIn(martin.log);
    assert.equal(alive(predecessor), true, `the Leader's process ${predecessor} is not running before the restart`);
    const successor = await spawnedBy(LEADER, async () => {
      const answered = await tool(martin.secret, "restart_session", {});
      assert.ok(await waitFor(() => (alive(predecessor) ? null : true)), `the predecessor ${predecessor} is still running`);
      return answered;
    });
    assert.deepEqual(successor.result, { text: "restarting; your successor starts from your desk", refused: false, error: null });
    assert.notEqual(successor.secret, martin.secret);
    martin = successor;
  });

  it("a restart is a new process on the same desk, the queue carried, the successor started from the desk", async () => {
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_SLOW: "400", ...writesDesk('type="closing"') });
    // The seat is freed whatever the check finds: a restart check that leaves a process behind
    // fails every check after it, and a mutation sweep then reads as five findings and one bug.
    try {
      // The predecessor's body, edited in place with a file tool before its write_desk.
      fs.appendFileSync(deskFile(instance, WORKER), "## State\nedited in place by the predecessor\n");
      assert.equal((await tool(martin.secret, "restart_worker", { name: WORKER })).refused, false);
      await told(paul.log, 1);
      const successor = await spawnedBy(WORKER, () => asked(martin.secret, WORKER, "after the restart"));
      assert.deepEqual(successor.result, { text: `sent to ${WORKER}`, refused: false, error: null, reply: "a reply" });
      assert.notEqual(successor.secret, paul.secret);
      assert.equal(callsIn(successor.log).length, 1);
      assert.deepEqual(besideBirth(await told(successor.log, 2)), [`<message from="${LEADER}">after the restart</message>`]);
      // The secret dies with the process that held it.
      assert.equal((await call(paul.secret, "tools/list")).status, 401);
      // The successor starts from the desk the predecessor wrote.
      const argv = callsIn(successor.log)[0];
      const file = /--append-system-prompt-file (\S+)/.exec(argv)[1];
      const prompt = fs.readFileSync(file, "utf8");
      assert.ok(prompt.includes(`Your desk, desks/${WORKER}/STATE.md, as it stands at this start:`), prompt.slice(-400));
      assert.ok(prompt.includes("edited in place by the predecessor"), prompt.slice(-400));
      assert.ok(prompt.includes("| title: a desk by the stand-in |"), prompt.slice(-400));
      // The message landed on the panel as it was taken, before the predecessor's own last words;
      // the successor's answer to it is the last row.
      const rows = panel(instance, WORKER).slice(-3);
      assert.deepEqual(rows.map((row) => [row.from, row.text]), [[LEADER, "after the restart"], [WORKER, "a reply"], [WORKER, "a reply"]]);
    } finally {
      await end(WORKER, 500);
    }
  });

  it("a start and an end each leave a row that says when, and nothing else", async () => {
    const from = read(instance, WORKER).length;
    paul = await seatUp(WORKER);
    const started = now;
    now += 5 * MINUTE;
    await end(WORKER, 500);
    const stamps = read(instance, WORKER).slice(from).filter((row) => row.stamp === true);
    assert.deepEqual(
      stamps.map((row) => [row.from, row.at, row.text]),
      [started, now].map((at) => [SERVER, new Date(at).toISOString(), wallClock(new Date(at))]),
    );
    assert.match(stamps[0].text, /^\d{4}-\d{2}-\d{2} (Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day \d{2}:\d{2}:\d{2}$/);
  });

  // A session is moved by a frame and by nothing else, and a restart is the one start with
  // nobody standing over it to write one: a hired Worker turns because the Leader speaks to it,
  // the Leader turns because something was addressed to it, a successor has neither. So the
  // server writes the successor's first turn itself, and a successor nobody speaks to works.
  it("a successor nobody speaks to is handed a turn of its own: the birth event", async () => {
    paul = await seatUp(WORKER, writesDesk('type="closing"'));
    try {
      const before_ = recordOf(WORKER);
      const successor = await spawnedBy(WORKER, async () => {
        const answered = await tool(martin.secret, "restart_worker", { name: WORKER });
        assert.equal(answered.refused, false, answered.text);
        await waitFor(() => (running(WORKER) && recordOf(WORKER) !== before_ && recordOf(WORKER).ending === null ? true : null));
        return answered;
      });
      assert.notEqual(successor.secret, paul.secret);
      assert.deepEqual(await told(successor.log, 1), [`<server-event type="restarted">${BODY_RESTARTED}</server-event>`]);
    } finally {
      await end(WORKER, 500);
    }
  });

  // How a turn ended is drawn whatever started it. A turn on an event of the server's — here the
  // checkpoint, as a Worker is told it — that fails on a login past its time limit, in Claude
  // Code's own words for a run that is not interactive, says to run ovai login.
  it("a Worker's turn on an event that fails on a login past its time limit ends in the row that says to run ovai login", async () => {
    const ended =
      "Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again, or use `claude setup-token` and set CLAUDE_CODE_OAUTH_TOKEN for unattended jobs";
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_FAILS: "1", OPENOVAI_STAND_IN_REPLY: ended });
    try {
      const from = panel(instance, WORKER).length;
      deliver(chat, WORKER, serverEvent("checkpoint", { calls: "3" }, "three calls"));
      await waitFor(() => (panel(instance, WORKER).slice(from).some((row) => row.text === SIGN_IN_ROW) ? true : null));
      await new Promise((resolve) => setTimeout(resolve, 100));
      const shown = panel(instance, WORKER).slice(from).filter((row) => row.stamp !== true);
      assert.deepEqual(shown.map((row) => [row.from, row.text, row.failed]), [[WORKER, ended, true], [SERVER, SIGN_IN_ROW, true]]);
    } finally {
      await end(WORKER, 500);
    }
  });

  // A turn the service cuts, in a seat that has answered before, is not the seat's message: the
  // service's words, said first as if they were its own, become the server's row in place, which
  // says what reached the seat, what it did and what to send, and keeps the service's words.
  const CUT = "Failed to authenticate. API Error: 403 Attention Required! | Cloudflare";
  const SOURCE = ` Source: ${CUT}. See [status.claude.com](https://status.claude.com/).`;
  const cutSeat = (calls, reply = CUT) =>
    seatUp(WORKER, {
      OPENOVAI_STAND_IN_FAILS: JSON.stringify([false, true]),
      OPENOVAI_STAND_IN_REPLY: reply,
      OPENOVAI_STAND_IN_CALLS: JSON.stringify([[], calls]),
    });

  it("a Worker's turn the service cuts after its calls becomes the server's row naming each call with its time", async () => {
    paul = await cutSeat([{ name: "Bash", input: { command: "ls /tmp", description: "List files in /tmp" } }, { name: "ToolSearch", input: { query: "select:x" } }]);
    try {
      await tell(WORKER, userFrame("one")).answered;
      const from = panel(instance, WORKER).length;
      await deliver(chat, WORKER, messageFrame(LEADER, "do it")).answered;
      await new Promise((resolve) => setTimeout(resolve, 100));
      const shown = panel(instance, WORKER).slice(from).filter((row) => row.stamp !== true && row.to === undefined);
      assert.deepEqual(shown.map((row) => [row.from, row.line ?? null, row.cut ?? null]), [[WORKER, "List files in /tmp", null], [SERVER, null, true]]);
      assert.match(
        shown[1].text,
        new RegExp(`^${WORKER} got ${LEADER}'s message and did 1 thing:\\n- List files in /tmp \\(\\d\\d:\\d\\d:\\d\\d\\)\\n\\nThen Claude's service failed, so ${WORKER} could not reply\\. That thing is done and ${WORKER} remembers it\\. Nothing needs repeating: send "go on" to get the reply\\.${SOURCE.replace(/[.|()[\]]/g, "\\$&")}$`),
      );
    } finally {
      await end(WORKER, 500);
    }
  });

  it("a Worker's turn the service cuts before any call says nothing was done and to send go on", async () => {
    paul = await cutSeat([]);
    try {
      await tell(WORKER, userFrame("one")).answered;
      const from = panel(instance, WORKER).length;
      await deliver(chat, WORKER, userFrame("two")).answered;
      await new Promise((resolve) => setTimeout(resolve, 100));
      const shown = panel(instance, WORKER).slice(from).filter((row) => row.stamp !== true && row.from !== "user");
      assert.deepEqual(shown.map((row) => [row.from, row.text]), [
        [SERVER, `${WORKER} got your message, but Claude's service failed before ${WORKER} could act on it. Nothing was done and there is no reply yet. Send "go on" and ${WORKER} answers it.${SOURCE}`],
      ]);
    } finally {
      await end(WORKER, 500);
    }
  });

  // Claude Code says a request that got no answer in time without "API Error" (measured on 2.1.322,
  // after its ten retries); the session keeps the message all the same.
  it("a Worker's turn whose request timed out is cut as well", async () => {
    paul = await cutSeat([], "Request timed out");
    try {
      await tell(WORKER, userFrame("one")).answered;
      const from = panel(instance, WORKER).length;
      await deliver(chat, WORKER, userFrame("two")).answered;
      await new Promise((resolve) => setTimeout(resolve, 100));
      const shown = panel(instance, WORKER).slice(from).filter((row) => row.stamp !== true && row.from !== "user");
      assert.deepEqual(shown.map((row) => [row.from, row.cut ?? null, row.text]), [
        [SERVER, true, `${WORKER} got your message, but Claude's service failed before ${WORKER} could act on it. Nothing was done and there is no reply yet. Send "go on" and ${WORKER} answers it. Source: Request timed out. See [status.claude.com](https://status.claude.com/).`],
      ]);
    } finally {
      await end(WORKER, 500);
    }
  });

  it("the cut row names everything the turn held, as the User says it", () => {
    const of = [{ kind: "user" }, { kind: "message", from: "Ann" }, { kind: "message", from: "Ann" }, { kind: "server-event", event: "checkpoint" }];
    assert.equal(
      cutWords("Bob", { of, calls: [] }, instance, "API Error: 500 Internal server error."),
      `Bob got your message, Ann's messages and a notice from ovai, but Claude's service failed before Bob could act on them. Nothing was done and there is no reply yet. Send "go on" and Bob answers them. Source: API Error: 500 Internal server error. See [status.claude.com](https://status.claude.com/).`,
    );
  });

  it("the cut row counts a message sent as something done, and a turn with no frame as the seat's own", () => {
    const at = new Date(2026, 10, 13, 11, 15, 57).getTime();
    const calls = [{ name: "ToolSearch", input: { query: "select:x" }, at }, { name: "mcp__openovai__tell_user", input: { message: "The table." }, at }, { name: "mcp__openovai__message", input: { to: "Ann", text: "go" }, at }];
    assert.equal(
      cutWords("Bob", { of: [{ kind: "user" }], calls }, instance, CUT),
      `Bob got your message and did 1 thing:\n- Sent a message to Ann (11:15:57)\n\nThen Claude's service failed, so Bob could not reply. That thing is done and Bob remembers it. Nothing needs repeating: send "go on" to get the reply.${SOURCE}`,
    );
    assert.equal(
      cutWords("Bob", { of: [], calls: [] }, instance, CUT),
      `Claude's service failed while Bob was working on its own. Nothing was done. Send "go on" and Bob carries on.${SOURCE}`,
    );
    assert.equal(
      cutWords("Bob", { of: [], calls: [], stopped: true }, instance, CUT),
      `Claude's service failed while Bob was working on its own, and Bob stopped. Nothing was done.${SOURCE}`,
    );
  });

  // A seat whose first turn dies is ended, and a fresh session has nothing of the turn: the row
  // says so, and to send the line again.
  it("a Worker whose first turn the service cuts says it stopped and to send the message again", async () => {
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_FAILS: "1", OPENOVAI_STAND_IN_REPLY: CUT });
    try {
      const from = panel(instance, WORKER).length;
      await deliver(chat, WORKER, userFrame("one")).answered;
      await new Promise((resolve) => setTimeout(resolve, 100));
      const shown = panel(instance, WORKER).slice(from).filter((row) => row.stamp !== true && row.divider !== true && row.from !== "user");
      assert.deepEqual(shown.map((row) => [row.from, row.text]), [
        [SERVER, `${WORKER} got your message, but Claude's service failed before ${WORKER} could act on it, and ${WORKER} stopped. Send your message again.${SOURCE}`],
      ]);
    } finally {
      await end(WORKER, 500);
    }
  });

  // A dead turn completes a close, so a seat cut on a turn after it was asked to close is ended,
  // and "go on" would reach a fresh session that holds none of it.
  it("a Worker cut while it is asked to close says it stopped and to send the message again, not go on", async () => {
    paul = await cutSeat([{ name: "Bash", input: { command: "ls /tmp", description: "List files in /tmp" } }]);
    try {
      await tell(WORKER, userFrame("one")).answered;
      await close(chat, WORKER, "stop");
      assert.equal(recordOf(WORKER).askedWhy, "close:stop");
      const from = panel(instance, WORKER).length;
      await deliver(chat, WORKER, userFrame("two")).answered;
      assert.ok(await gone(WORKER), `${WORKER} was left running on a close whose turn was cut`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      const shown = panel(instance, WORKER).slice(from).filter((row) => row.cut === true);
      assert.equal(shown.length, 1, JSON.stringify(panel(instance, WORKER).slice(from)));
      assert.match(
        shown[0].text,
        new RegExp(`^${WORKER} got your message and did 1 thing:\\n- List files in /tmp \\(\\d\\d:\\d\\d:\\d\\d\\)\\n\\nThen Claude's service failed and ${WORKER} stopped, so ${WORKER} could not reply\\. That thing is done\\. Send your message again\\.${SOURCE.replace(/[.|()[\]]/g, "\\$&")}$`),
      );
    } finally {
      await end(WORKER, 500);
    }
  });

  // An interrupt nobody heard frees the seat with the old turn still running in the process: the
  // try it was on, and any try it says after, belong to that turn and not to the next one.
  it("a seat freed from a turn while Claude Code tries again carries no try into the next turn", async () => {
    const READ = { name: "Read", input: { file_path: "/srv/app/lib/chat/session.mjs" } };
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_IGNORES_INTERRUPT: "1", OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ ...READ, retries: 1, wait: 800 }, { ...READ, retries: 1, wait: 1500 }]]) });
    try {
      const turn = tell(WORKER, userFrame("go"));
      assert.ok(await waitFor(() => (recordOf(WORKER).retry !== null ? true : null)), "the first try was never carried");
      assert.equal(await interrupt(WORKER, { patience: 200 }), true);
      await turn.answered;
      assert.equal(recordOf(WORKER).retry, null, "the try outlived the turn it was freed from");
      // The second call's try comes about 800 ms in, and its call, which would clear it, 1500 ms
      // after that.
      await new Promise((resolve) => setTimeout(resolve, 1000));
      assert.equal(recordOf(WORKER).retry, null, "a try with no turn open was carried");
      assert.ok(await waitFor(() => (said.some((line) => line.startsWith(`unpaired ${WORKER}`)) ? true : null)), "the old turn never ended");
    } finally {
      await end(WORKER, 500);
    }
  });

  // The successor's birth event is a turn like any other: one that fails on an expired sign-in
  // ends in the same row.
  it("a successor's birth turn that fails on an expired sign-in ends in the row that says to run ovai login", async () => {
    paul = await seatUp(WORKER, writesDesk('type="closing"'));
    try {
      const from = panel(instance, WORKER).length;
      await spawnedBy(
        WORKER,
        async () => {
          assert.equal((await tool(martin.secret, "restart_worker", { name: WORKER })).refused, false);
        },
        { OPENOVAI_STAND_IN_FAILS: "1", OPENOVAI_STAND_IN_REPLY: SIGN_IN_EXPIRED[0] },
      );
      await waitFor(() => (panel(instance, WORKER).slice(from).some((row) => row.text === SIGN_IN_ROW) ? true : null));
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(panel(instance, WORKER).slice(from).filter((row) => row.text === SIGN_IN_ROW).length, 1);
    } finally {
      await end(WORKER, 500);
    }
  });

  // The birth event is the newest thing in that turn and never ahead of what was already waiting:
  // a successor reads what came for its seat in the order it came, and the server's own word last.
  it("what the predecessor left comes first in the successor's turn, the birth event behind it", async () => {
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_SLOW: "400", ...writesDesk('type="closing"') });
    try {
      assert.equal((await tool(martin.secret, "restart_worker", { name: WORKER })).refused, false);
      await told(paul.log, 1);
      const successor = await spawnedBy(WORKER, () => asked(martin.secret, WORKER, "carried over"));
      const carried = `<message from="${LEADER}">carried over</message>`;
      await told(successor.log, 2);
      const children = childrenOf(queuesHeardIn(successor.log).find((one) => one.includes("carried over")));
      assert.equal(children[0], carried, children.join("\n"));
      assert.deepEqual(children.filter((one) => one.startsWith("<message")), [carried]);
    } finally {
      await end(WORKER, 500);
    }
  });

  // "It filled up" is a fact somebody can check afterwards or it is a story, so the restart row
  // carries the number: what the predecessor's last request measured, taken off the record that
  // measured it, and after the row that says its process is gone.
  it("writes a restart row carrying the context the session that restarted was at", async () => {
    const context = JSON.stringify([{ iterations: [{ input_tokens: 150_000 }] }, { iterations: [{ input_tokens: 150_000 }] }]);
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_SLOW: "400", OPENOVAI_STAND_IN_USAGE: context, ...writesDesk('type="closing"') });
    try {
      await tell(WORKER, userFrame("one")).answered;
      const logged = said.length;
      assert.equal((await tool(martin.secret, "restart_worker", { name: WORKER })).refused, false);
      await told(paul.log, 2);
      const successor = await spawnedBy(WORKER, () => asked(martin.secret, WORKER, "after the restart"));
      assert.notEqual(successor.secret, paul.secret);
      const since = said.slice(logged);
      assert.deepEqual(since.filter((line) => line.startsWith("restart ")), [`restart ${WORKER} - successor started, 150000 tokens of context`]);
      assert.ok(since.indexOf(`restart ${WORKER} - successor started, 150000 tokens of context`) > since.indexOf(`stopped ${WORKER} - restart`), since.join("\n"));
    } finally {
      await end(WORKER, 500);
    }
  });

  // The Leader's restart is a successor on the same desk, like a Worker's: nothing says it left,
  // because it has not — that is for a process gone for good, before a fresh session.
  it("a Leader's restart leaves no row on its panel: the successor is the same session going on", async () => {
    await end(LEADER, 500);
    martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_SLOW: "400", ...callsThen("restart_session", "restart please") });
    paul = await seatUp(WORKER);
    try {
      const rows = panel(instance, LEADER).length;
      tell(LEADER, userFrame("restart please"));
      await told(martin.log, 1);
      // The first reply after the message can be the predecessor's to "restart please", still in
      // its slow turn, so `asked`'s reply says nothing of the successor; and the stand-in notes a
      // frame heard before it answers. Both replies are waited for as rows on the panel.
      const successor = await spawnedBy(LEADER, () => asked(paul.secret, LEADER, "after the restart"));
      assert.notEqual(successor.secret, martin.secret);
      assert.deepEqual(besideBirth(await told(successor.log, 2)), [`<message from="${WORKER}">after the restart</message>`]);
      await waitFor(() => panel(instance, LEADER).slice(rows).filter((row) => row.from === LEADER).length >= 2 || null);
      assert.deepEqual(
        panel(instance, LEADER).slice(rows).map((row) => [row.from, row.text, row.divider]),
        [[WORKER, "after the restart", undefined], [LEADER, "a reply", undefined], [LEADER, "a reply", undefined]],
      );
      martin = successor;
    } finally {
      await end(WORKER, 500);
    }
  });

  // A stop the Leader asked for is its own ending: a closing reply still out when the process is
  // taken down at TURN_PATIENCE is no failure. The panel already shows the seat has left; what the
  // reply had said by then is an ordinary row of the seat's, and a reply that had said nothing is none.
  it("a Leader's stop cut at the patience limit leaves no failed row on its panel, only the words it had said", async () => {
    for (const saying of ["Desk written; stopping.", ""]) {
      await end(LEADER, 500);
      martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_LINGERS: "15000", OPENOVAI_STAND_IN_LINGERS_SAYING: saying, ...callsThen("stop_session", "stop please") });
      paul = await seatUp(WORKER);
      try {
        const rows = panel(instance, LEADER).length;
        const began = Date.now();
        assert.equal((await tool(paul.secret, "message", { to: LEADER, text: "stop please" })).refused, false);
        for (let tries = 0; running(LEADER) && tries < 150; tries += 1) {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        assert.equal(running(LEADER), false, "the Leader was not taken down");
        assert.ok(Date.now() - began >= TURN_PATIENCE - 500, "the turn was not cut at the patience limit");
        await new Promise((resolve) => setTimeout(resolve, 300));
        const since = panel(instance, LEADER).slice(rows);
        assert.deepEqual(since.filter((row) => row.failed === true).map((row) => row.text), []);
        assert.deepEqual(since.filter((row) => row.from === LEADER).map((row) => row.text), saying === "" ? [] : [saying]);
      } finally {
        await end(WORKER, 500);
        await end(LEADER, 500);
        martin = await seatUp(LEADER);
      }
    }
  });

  it("stop_worker ends the process once its desk is written; the desk and the log stay; hire brings it back appending", async () => {
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_REPLY: "before the stop", ...writesDesk('type="closing"') });
    try {
      assert.equal((await asked(martin.secret, WORKER, "one")).reply, "before the stop");
      const spawns = readLog(unexpected);
      const logged = said.length;
      const ordered = await tool(martin.secret, "stop_worker", { name: WORKER });
      assert.equal(ordered.refused, false, ordered.text);
      assert.match(ordered.text, new RegExp(`^${WORKER} is told to write its desk and goes when that turn is over; its desk stays\\. .* You are told with a stopped event\\.$`));
      assert.ok(await gone(WORKER));
      const rows = panel(instance, WORKER).length;
      assert.equal(readLog(unexpected), spawns);
      // One `stopped` row in the log, the ending word the record holds, after the seat's desk row.
      const since = said.slice(logged);
      assert.deepEqual(since.filter((line) => line.startsWith("stopped ")), [`stopped ${WORKER} - stop`]);
      assert.ok(since.findIndex((line) => line.startsWith("stopped ")) > since.findIndex((line) => line.startsWith(`tool ${WORKER} `) && line.includes("mcp__openovai__write_desk ")), since.join("\n"));
      assert.ok(await waitFor(() => (heardIn(martin.log).includes(`<server-event type="stopped" who="${WORKER}" why="stop"/>`) ? true : null)), heardIn(martin.log).join("\n"));
      const listed = (await sessionsListed()).sessions.find((seat) => seat.name === WORKER);
      assert.equal(listed.running, false);
      assert.equal(listed.title, "a desk by the stand-in");
      assert.ok(fs.existsSync(deskFile(instance, WORKER)));
      const back = await spawnedBy(WORKER, () => tool(martin.secret, "hire", { name: WORKER }), { OPENOVAI_STAND_IN_REPLY: "after the stop" });
      assert.equal(back.result.refused, false, back.result.text);
      assert.equal((await asked(martin.secret, WORKER, "two")).reply, "after the stop");
      const messages = JSON.parse((await page("GET", `/sessions/${WORKER}/messages`)).body).messages;
      // The Worker's answer to the close is its last row before the stop.
      assert.deepEqual(messages.filter((row) => row.stamp !== true).slice(rows - 3).map((row) => [row.from, row.text]), [
        [LEADER, "one"],
        [WORKER, "before the stop"],
        [WORKER, "before the stop"],
        [LEADER, "two"],
        [WORKER, "after the stop"],
      ]);
    } finally {
      await end(WORKER, 500);
    }
  });

  it("stop_worker and restart_worker refuse what cannot be closed, and answer at once for what can", async () => {
    await endEvery(500);
    martin = await seatUp(LEADER);
    const order = (name, args = {}) => tool(martin.secret, "stop_worker", { name, ...args });
    assert.deepEqual(await order("not a name"), { text: '"not a name" is not a name here', refused: true, error: null });
    assert.deepEqual(await order(LEADER), { text: `${LEADER} is the Leader`, refused: true, error: null });
    assert.deepEqual(await order("Nobody"), { text: "Nobody has no desk here", refused: true, error: null });
    assert.deepEqual(await order(WORKER), { text: `${WORKER} is not running`, refused: true, error: null });
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_SLOW: "400" });
    try {
      assert.deepEqual(await order(WORKER, { deadline: 4 }), { text: "deadline is a whole number of seconds, at least 5", refused: true, error: null });
      const restarting = await tool(martin.secret, "restart_worker", { name: WORKER, interrupt: true });
      assert.equal(restarting.refused, false, restarting.text);
      assert.match(restarting.text, /a successor starts on its desk\. With no desk written within 300 s of reading this/);
      assert.equal((await told(paul.log, 1))[0].startsWith('<server-event type="closing" why="restart" interrupted="true" deadline="300">'), true, heardIn(paul.log).join("\n"));
      // A stop replaces the restart, with the instance's park deadline when none is given.
      const stopping = await order(WORKER);
      assert.equal(stopping.refused, false, stopping.text);
      assert.match(stopping.text, / within 1800 s /);
      assert.equal((await told(paul.log, 2))[1], `<server-event type="closing" why="stop" deadline="1800">${BODY_CLOSING("stop", false, 1800)}</server-event>`);
      assert.equal(recordOf(WORKER).askedWhy, "close:stop");
    } finally {
      await end(WORKER, 500);
    }
  });

  it("stop_session refuses the Leader without a desk written this turn, and a second ending", async () => {
    await endEvery(500);
    martin = await seatUp(LEADER);
    assert.deepEqual(await tool(martin.secret, "stop_session", {}), { text: "write your desk first (write_desk)", refused: true, error: null });
    assert.equal((await tool(martin.secret, "write_desk", { title: "t", status: "s" })).refused, false);
    assert.equal((await tool(martin.secret, "stop_session", {})).refused, false);
    const again = await tool(martin.secret, "restart_session", {});
    assert.ok(again.refused && (again.text === "already ending" || again.error !== null || (await call(martin.secret, "tools/list")).status === 401));
    await gone(LEADER);
  });

  // What waits in the queue is answered unread when the process closes: a stop is refused until the
  // session has read it. A restart is not, since its successor is handed the queue.
  it("stop_session refuses the Leader while a frame waits, names it, and stops once it was read", async () => {
    await endEvery(500);
    martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_SLOW: "800" });
    const busy = tell(LEADER, userFrame("busy"));
    await waitFor(() => (recordOf(LEADER)?.turn !== null ? true : null));
    const report = tell(LEADER, messageFrame(WORKER, "preview stopped"));
    assert.equal((await tool(martin.secret, "write_desk", { title: "t", status: "s" })).refused, false);
    assert.deepEqual(await tool(martin.secret, "stop_session", {}), {
      text: `1 waiting: message from ${WORKER} — end your turn to read it, then stop`,
      refused: true,
      error: null,
    });
    assert.equal(recordOf(LEADER).ending, null);
    await busy.answered;
    assert.equal((await report.answered).unread, undefined, "the report was never read");
    assert.equal((await tool(martin.secret, "write_desk", { title: "t", status: "s" })).refused, false);
    assert.equal((await tool(martin.secret, "stop_session", {})).refused, false);
    await gone(LEADER);
  });

  it("restart_session is not refused for a frame that waits: the successor reads it", async () => {
    await endEvery(500);
    martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_SLOW: "800" });
    const busy = tell(LEADER, userFrame("busy"));
    await waitFor(() => (recordOf(LEADER)?.turn !== null ? true : null));
    tell(LEADER, messageFrame(WORKER, "preview stopped"));
    assert.equal((await tool(martin.secret, "write_desk", { title: "t", status: "s" })).refused, false);
    assert.equal((await tool(martin.secret, "restart_session", {})).refused, false);
    await busy.answered;
    await gone(LEADER);
  });
});

describe("done", () => {
  after(async () => {
    await endEvery(500);
  });

  it("tells the Leader the Worker is done, with its note, and ends nothing", async () => {
    await endEvery(500);
    const martin = await seatUp(LEADER);
    const paul = await seatUp(WORKER);
    assert.deepEqual(await tool(paul.secret, "done", { note: "two\nlines" }), { text: "note is one line, up to 200 characters", refused: true, error: null });
    assert.deepEqual(await tool(paul.secret, "done", { note: "the design is on the desk" }), { text: `${LEADER} is told you are done`, refused: false, error: null });
    assert.deepEqual(await told(martin.log, 1), [`<server-event type="done" who="${WORKER}">the design is on the desk</server-event>`]);
    assert.deepEqual(await tool(paul.secret, "done", {}), { text: `${LEADER} is told you are done`, refused: false, error: null });
    assert.equal((await told(martin.log, 2))[1], `<server-event type="done" who="${WORKER}"/>`);
    assert.equal(running(WORKER), true);
  });
});

describe("the account's usage", () => {
  const credentials = () => path.join(home(instance), usage.CREDENTIALS_FILE);
  const realFetch = globalThis.fetch;

  after(async () => {
    globalThis.fetch = realFetch;
    fs.rmSync(credentials(), { force: true });
    usage.reset();
    await endEvery(500);
  });

  it("is asked at a turn's end, with no page open", async () => {
    await endEvery(500);
    fs.mkdirSync(home(instance), { recursive: true });
    fs.writeFileSync(credentials(), JSON.stringify({ claudeAiOauth: { accessToken: "token-own" } }));
    const requests = [];
    globalThis.fetch = async (url, options) => {
      if (url !== usage.USAGE_URL) return realFetch(url, options);
      requests.push(url);
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ limits: [] }) };
    };
    await seatUp(LEADER);
    // A reading a minute old: too young for the clock, old enough for a turn's end.
    usage.reset();
    await usage.refresh(chat, { now: () => Date.now() - usage.SPACING });
    assert.equal(requests.length, 1);
    await tell(LEADER, userFrame("hello")).answered;
    assert.ok(await waitFor(() => requests.length === 2), "not asked at the turn's end");
  });
});

describe("context", () => {
  let martin = null;

  after(async () => {
    await endEvery(500);
  });

  // The event goes in with what was queued behind the turn that passed the size — behind it,
  // since it arrived when that turn ended and a queue is in arrival order — and the seat decides
  // for itself what to do about it.
  it("fires once, behind what was queued, from the last request of the turn", async () => {
    martin = await seatUp(LEADER, {
      OPENOVAI_STAND_IN_SLOW: "300",
      OPENOVAI_STAND_IN_USAGE: JSON.stringify([
        { input_tokens: 250_000, iterations: [{ input_tokens: 130_000 }, { input_tokens: 120_000 }] },
        { input_tokens: 2, iterations: [{ input_tokens: 100 }, { input_tokens: 211_204 }] },
        { input_tokens: 2, iterations: [{ input_tokens: 211_204 }] },
      ]),
    });
    // A top-level sum over the warning size with a last request under it: nothing.
    await tell(LEADER, userFrame("one")).answered;
    assert.deepEqual(await told(martin.log, 1), ["<user>one</user>"]);
    tell(LEADER, userFrame("two"));
    const three = tell(LEADER, userFrame("three"));
    await three.answered;
    assert.deepEqual(heardIn(martin.log).slice(0, 2), ["<user>one</user>", "<user>two</user>"]);
    const queues = queuesHeardIn(martin.log);
    assert.equal(queues.length, 3, heardIn(martin.log).join("\n"));
    assert.deepEqual(childrenOf(queues[2]), [
      "<user>three</user>",
      `<server-event type="context" stage="warning" context="211204" warning="200000" step="20000" error="300000">${BODY_CONTEXT_WARNING}</server-event>`,
    ]);
    // A further turn at the same size says nothing more.
    await tell(LEADER, userFrame("four")).answered;
    await tell(LEADER, userFrame("five")).answered;
    assert.deepEqual(heardIn(martin.log).slice(4), ["<user>four</user>", "<user>five</user>"]);
  });

  it("is what the page and the room report as the seat's context", async () => {
    const listed = (await sessionsListed()).sessions.find((seat) => seat.name === LEADER);
    assert.equal(listed.context, 211_204);
  });
});

// `tell_user`: the Leader's words by a call, a row the same as a text the moment the call is made,
// counted as words said. Offered to the Leader only.
describe("tell_user", () => {
  after(async () => {
    await endEvery(500);
  });

  const TABLE = "| function | bug |\n|---|---|\n| total | adds the tax twice |\n| money | rounds down |";
  const tells = (args) => ({ OPENOVAI_STAND_IN_TOOL: JSON.stringify([{ name: "tell_user", arguments: args }]), OPENOVAI_STAND_IN_REPLY: "<noop/>" });
  const listed = async (secret) => JSON.parse((await call(secret, "tools/list")).body).result.tools.map((entry) => entry.name);
  const rowsOf = (seat) => panel(instance, seat).filter((row) => row.from === seat && row.noop !== true).map(({ at, ...row }) => row);

  it("is offered to the Leader, and to no Worker", async () => {
    await endEvery(500);
    const martin = await seatUp(LEADER);
    const paul = await seatUp(WORKER);
    assert.ok((await listed(martin.secret)).includes("tell_user"));
    assert.ok(!(await listed(paul.secret)).includes("tell_user"));
    assert.deepEqual(await tool(paul.secret, "tell_user", { text: "x" }), { text: "tell_user is not offered to you", refused: true, error: null });
  });

  it("puts the message on the Leader's panel as a row the same as a text, answers that it is there, and counts it as words said", async () => {
    await endEvery(500);
    remove(path.join(instance, "desks", LEADER, "conversation.json"));
    const martin = await seatUp(LEADER, tells({ text: TABLE }));
    await tell(LEADER, userFrame("hello")).answered;
    assert.deepEqual(rowsOf(LEADER), [{ from: LEADER, text: TABLE }]);
    assert.ok(readLog(martin.log).includes("tool: tell_user -> On the panel."), readLog(martin.log));
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.deepEqual(heardIn(martin.log), ["<user>hello</user>"], "a turn whose words went by tell_user was told it said none");
  });

  it("keeps the spoken summary given beside the text as the row's spoken", async () => {
    await endEvery(500);
    remove(path.join(instance, "desks", LEADER, "conversation.json"));
    await seatUp(LEADER, tells({ text: "The table is done.", spoken: " The table is ready. " }));
    await tell(LEADER, userFrame("hello")).answered;
    assert.deepEqual(rowsOf(LEADER), [{ from: LEADER, text: "The table is done.", spoken: "The table is ready." }]);
  });

  // The corporate report of 2026-11-25: a turn that answered by tell_user and then ended in a text
  // that was nothing but a spoken summary showed an empty bubble. A spoken summary never goes alone:
  // that text's row shows what it says.
  it("shows a text that is nothing but a spoken summary as its words, never as an empty row", async () => {
    await endEvery(500);
    remove(path.join(instance, "desks", LEADER, "conversation.json"));
    await seatUp(LEADER, { ...tells({ text: TABLE }), OPENOVAI_STAND_IN_REPLY: "<spoken>The review is ready.</spoken>" });
    await tell(LEADER, userFrame("hello")).answered;
    assert.deepEqual(rowsOf(LEADER), [
      { from: LEADER, text: TABLE },
      { from: LEADER, text: "The review is ready.", spoken: "The review is ready." },
    ]);
  });

  // Several spoken summaries in one turn: each row keeps its own, in the order said, which is the
  // order the page queues them in and plays them, one after the other.
  it("keeps a spoken summary on every row of a turn that says several, in the order said", async () => {
    await endEvery(500);
    remove(path.join(instance, "desks", LEADER, "conversation.json"));
    await seatUp(LEADER, {
      OPENOVAI_STAND_IN_TOOL: JSON.stringify([
        { name: "tell_user", arguments: { text: "Half the suite is green.", spoken: "Half the suite passes." } },
        { name: "tell_user", arguments: { text: TABLE } },
        { name: "tell_user", arguments: { text: "One question.", spoken: "Should I push?" } },
      ]),
      OPENOVAI_STAND_IN_REPLY: "All of it is green.\n<spoken>All of it passes.</spoken>",
    });
    await tell(LEADER, userFrame("hello")).answered;
    assert.deepEqual(rowsOf(LEADER), [
      { from: LEADER, text: "Half the suite is green.", spoken: "Half the suite passes." },
      { from: LEADER, text: TABLE },
      { from: LEADER, text: "One question.", spoken: "Should I push?" },
      { from: LEADER, text: "All of it is green.", spoken: "All of it passes." },
    ]);
  });

  // A spoken summary never goes alone, and a call carries it in one way only: in `spoken`.
  it("refuses a text with no words in it, spoken or not, and a text that ends in a spoken block", async () => {
    await endEvery(500);
    remove(path.join(instance, "desks", LEADER, "conversation.json"));
    const martin = await seatUp(LEADER);
    const alone = { text: "the text has no words in it: a spoken part never goes alone", refused: true, error: null };
    assert.deepEqual(await tool(martin.secret, "tell_user", { text: " \n" }), alone);
    assert.deepEqual(await tool(martin.secret, "tell_user", { text: "", spoken: "The table is ready." }), alone);
    assert.deepEqual(await tool(martin.secret, "tell_user", { text: "The table.\n<spoken>The table is ready.</spoken>" }), {
      text: "the text ends in a <spoken> block: put what is to be read aloud in `spoken`",
      refused: true,
      error: null,
    });
    assert.deepEqual(rowsOf(LEADER), []);
  });

  // The Leader does not talk over the User: while the User types or dictates on its panel — the
  // typing hold's signal and settings — a `tell_user` reaches nobody, and its result says so.
  describe("while the User types or dictates", () => {
    const shown = { text: "On the panel.", refused: false, error: null };
    const kept = { text: NOT_SHOWN(USER), refused: false, error: null };
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    // What was kept and shown tells the Leader, whose turn on it ends with a row of its reply:
    // waited for, so the next check starts on a seat with no turn under way.
    const settled = async (martin, rows) => {
      await told(martin.log, 1);
      await waitFor(() => (rowsOf(LEADER).length >= rows ? true : null));
    };
    // While the User still types, the typing hold keeps the Leader's turn on that event from
    // beginning; an event left waiting starts the Leader again once it ends. With the hold off, a
    // message takes it in, so the next check starts on a seat with nothing waiting.
    const released = async () => {
      chat.config.typing = { quiet: 0, cap: 0 };
      await tell(LEADER, messageFrame(WORKER, "done")).answered;
    };
    const withheldRows = (from) => said.slice(from).filter((line) => line === `withheld ${LEADER} - tell_user, typing`);
    async function typingOn(settings, knobs = {}) {
      await endEvery(500);
      remove(path.join(instance, "desks", LEADER, "conversation.json"));
      chat.config.typing = settings;
      return seatUp(LEADER, knobs);
    }
    after(() => {
      delete chat.config.typing;
    });

    it("keeps the message off the panel, says why in its result, and logs it", async () => {
      const martin = await typingOn({ quiet: 5, cap: 5 });
      const from = said.length;
      keystroke(LEADER);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "The table is done.", spoken: "The table is ready." }), kept);
      assert.deepEqual(rowsOf(LEADER), []);
      assert.equal(withheldRows(from).length, 1, said.slice(from).join("\n"));
    });

    it("leaves the turn going on: a call made mid-turn is kept back and the turn ends as it would", async () => {
      const martin = await typingOn({ quiet: 5, cap: 5 }, { ...tells({ text: "Paul is done." }), OPENOVAI_STAND_IN_SLOW: "600" });
      const asked = tell(LEADER, messageFrame(WORKER, "done"));
      await pause(200);
      keystroke(LEADER);
      await asked.answered;
      assert.ok(readLog(martin.log).includes(`tool: tell_user -> ${NOT_SHOWN(USER)}`), readLog(martin.log));
      assert.ok(readLog(martin.log).includes("answered: "), "the turn did not run to its end");
      assert.deepEqual(rowsOf(LEADER), []);
    });

    it("shows it once the quiet after the last key has run out", async () => {
      const martin = await typingOn({ quiet: 10, cap: 30 });
      keystroke(LEADER);
      now += 9_000;
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "first" }), kept);
      now += 1_000;
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "second" }), shown);
      assert.deepEqual(rowsOf(LEADER).slice(0, 2), [{ from: LEADER, text: "first" }, { from: LEADER, text: "second" }], "what was kept goes first");
      await settled(martin, 3);
    });

    // A dictation beats every 2 seconds, so while it goes only the cap ends the quiet.
    it("counts the cap from the first call kept back, and shows what comes after it however long the User goes on", async () => {
      const martin = await typingOn({ quiet: 10, cap: 30 });
      const dictate = (seconds) => {
        for (let beat = 0; beat < seconds; beat += 2) {
          keystroke(LEADER);
          now += 2_000;
        }
      };
      dictate(40);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "first" }), kept, "the cap counted from the first beat");
      dictate(28);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "second" }), kept);
      dictate(2);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "third" }), shown);
      assert.deepEqual(rowsOf(LEADER).slice(0, 3), [{ from: LEADER, text: "first" }, { from: LEADER, text: "second" }, { from: LEADER, text: "third" }]);
      await released();
    });

    // A line that never comes: once the User stops typing or dictating, what was kept back is
    // shown as it was, in order, and the Leader is told, once, that it is on the panel now.
    it("shows what it kept once the quiet runs out with no line sent, and tells the Leader", async () => {
      const martin = await typingOn({ quiet: 0.3, cap: 30 });
      keystroke(LEADER);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "first", spoken: "The first one." }), kept);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "second" }), kept);
      assert.deepEqual(rowsOf(LEADER), []);
      now += 300;
      const heard = await told(martin.log, 1);
      assert.equal(heard[0], `<server-event type="shown">${BODY_SHOWN(USER, 2)}</server-event>`);
      assert.deepEqual(rowsOf(LEADER).slice(0, 2), [
        { from: LEADER, text: "first", spoken: "The first one." },
        { from: LEADER, text: "second" },
      ]);
      await settled(martin, 3);
    });

    // A process that ends inside the typing stretch — a restart, a stop — leaves nobody to tell,
    // but the rows need no process: what was kept is shown all the same, in order.
    it("shows what it kept when its process ends before the quiet runs out, and tells nobody", async () => {
      const martin = await typingOn({ quiet: 10, cap: 30 });
      const from = said.length;
      keystroke(LEADER);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "first", spoken: "The first one." }), kept);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "second" }), kept);
      await end(LEADER, 500);
      assert.deepEqual(rowsOf(LEADER).filter((row) => row.from === LEADER), [
        { from: LEADER, text: "first", spoken: "The first one." },
        { from: LEADER, text: "second" },
      ]);
      assert.equal(heardIn(martin.log).filter((frame) => frame.includes('type="shown"')).length, 0);
      assert.ok(said.slice(from).some((line) => line.startsWith(`shown ${LEADER} `)), said.slice(from).join("\n"));
    });

    it("keeps it back past the quiet while the keys go on, and drops it once the User's line is in", async () => {
      const martin = await typingOn({ quiet: 0.3, cap: 30 }, { OPENOVAI_STAND_IN_REPLY: "Reading it." });
      keystroke(LEADER);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "first" }), kept);
      now += 200;
      keystroke(LEADER);
      now += 200;
      await pause(400);
      assert.deepEqual(rowsOf(LEADER), [], "shown while the User was still typing");
      await tell(LEADER, userFrame("here it is")).answered;
      now += 300;
      await pause(400);
      assert.deepEqual(rowsOf(LEADER), [{ from: LEADER, text: "Reading it." }]);
      assert.equal(heardIn(martin.log).filter((frame) => frame.includes('type="shown"')).length, 0);
    });

    it("begins the cap again with a key after the quiet", async () => {
      const martin = await typingOn({ quiet: 10, cap: 30 });
      keystroke(LEADER);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "first" }), kept);
      now += 9_000;
      keystroke(LEADER);
      now += 9_000;
      keystroke(LEADER);
      now += 9_000;
      keystroke(LEADER);
      now += 3_000;
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "at the cap" }), shown);
      now += 10_000;
      keystroke(LEADER);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "a new stretch" }), kept);
      await released();
    });

    it("shows it at once once the User's line is in, and keeps it back again at the next key", async () => {
      const martin = await typingOn({ quiet: 10, cap: 30 }, { OPENOVAI_STAND_IN_REPLY: "Reading it." });
      keystroke(LEADER);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "first" }), kept);
      now += 1_000;
      await tell(LEADER, userFrame("here it is")).answered;
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "the answer" }), shown);
      now += 1_000;
      keystroke(LEADER);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "later" }), kept);
      assert.deepEqual(rowsOf(LEADER), [{ from: LEADER, text: "Reading it." }, { from: LEADER, text: "the answer" }]);
    });

    it("keeps nothing back when the quiet is 0", async () => {
      const martin = await typingOn({ quiet: 0, cap: 30 });
      keystroke(LEADER);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "one" }), shown);
    });

    it("keeps nothing back when the cap is 0", async () => {
      const martin = await typingOn({ quiet: 10, cap: 0 });
      keystroke(LEADER);
      assert.deepEqual(await tool(martin.secret, "tell_user", { text: "two" }), shown);
    });

    it("still refuses a call with no words, rather than calling it kept back", async () => {
      const martin = await typingOn({ quiet: 5, cap: 5 });
      keystroke(LEADER);
      assert.equal((await tool(martin.secret, "tell_user", { text: " " })).refused, true);
    });
  });
});

// After a turn, the Leader is told what of it reached nobody: words that came back as a progress
// note's summary, and, in voice mode, words none of which were said aloud. One event per turn.
describe("what of a turn reached nobody", () => {
  after(async () => {
    await endEvery(500);
  });

  const NOTE = "The cause is in total: it divides by 10. Here is the table of every function.";
  const notes = { OPENOVAI_STAND_IN_NOTES: JSON.stringify([[{ text: NOTE }]]) };
  const tells = (args) => ({ OPENOVAI_STAND_IN_TOOL: JSON.stringify([{ name: "tell_user", arguments: args }]), OPENOVAI_STAND_IN_REPLY: "<noop/>" });
  const quiet = () => new Promise((resolve) => setTimeout(resolve, 400));
  const lineAt = (log) => {
    const at = /<user at="(\d\d:\d\d)"[^>]*>hello<\/user>/.exec(readLog(log));
    assert.ok(at !== null, "the seat never read hello");
    return at[1];
  };
  // Voice mode is on while voice input is: both set as the speaker button and the settings do.
  const voiced = async (secret, work) => {
    chat.voiceInstall = () => new Promise(() => {});
    chat.speechInstall = () => new Promise(() => {});
    try {
      await tool(secret, "settings", { change: { "voice.on": true, "voice.speak": true } });
      return await work();
    } finally {
      await tool(secret, "settings", { change: { "voice.on": null, "voice.speak": null } });
      delete chat.voiceInstall;
      delete chat.speechInstall;
    }
  };

  it("tells the Leader once of a note in a turn that said words too, quoting it", async () => {
    await endEvery(500);
    const martin = await seatUp(LEADER, { ...notes, OPENOVAI_STAND_IN_REPLY: "Fixed: the test passes." });
    await tell(LEADER, userFrame("hello")).answered;
    const heard = await told(martin.log, 2);
    assert.equal(heard[1], `<server-event type="summarized">${BODY_SUMMARIZED(USER, [NOTE])}</server-event>`);
    assert.match(heard[1], /«The cause is in total: it divides by 10\. Here is the table of every function\.»/);
    await quiet();
    assert.equal(heardIn(martin.log).length, 2, "a second event");
  });

  it("tells the Leader of a voice-mode turn that put words on the panel and said none aloud, once", async () => {
    await endEvery(500);
    const martin = await seatUp(LEADER, tells({ text: "Fixed: the test passes." }));
    await voiced(martin.secret, async () => {
      await tell(LEADER, userFrame("hello")).answered;
      const heard = await told(martin.log, 2);
      assert.equal(heard[1], `<server-event type="unspoken" speak="true">${BODY_UNSPOKEN(USER, lineAt(martin.log))}</server-event>`);
      await quiet();
      assert.equal(heardIn(martin.log).length, 2, "a second event");
    });
  });

  // One event for a turn: the note's, saying the turn said nothing aloud either; a line of the
  // User's with no words for it, quoting the note and asking for a spoken part.
  it("tells the Leader all of it in one event when a turn is more than one of these", async () => {
    await endEvery(500);
    const both = await seatUp(LEADER, { ...notes, ...tells({ text: "Fixed: the test passes." }) });
    await voiced(both.secret, async () => {
      await tell(LEADER, userFrame("hello")).answered;
      assert.equal((await told(both.log, 2))[1], `<server-event type="summarized" speak="true">${BODY_SUMMARIZED(USER, [NOTE], true)}</server-event>`);
    });
    await endEvery(500);
    const none = await seatUp(LEADER, { ...notes, OPENOVAI_STAND_IN_REPLY: "<noop/>" });
    await voiced(none.secret, async () => {
      await tell(LEADER, userFrame("hello")).answered;
      assert.equal((await told(none.log, 2))[1], `<server-event type="unanswered" speak="true">${BODY_UNANSWERED(USER, lineAt(none.log), [NOTE], true)}</server-event>`);
      await quiet();
      assert.equal(heardIn(none.log).length, 2, "a second event");
    });
  });

  // The events go one way, unanswered, summarized, unspoken: the turn that answers `unspoken` raises
  // no `summarized` for a note of its own, so the server asks at most three times in a row.
  // A Worker's message, sent while the first turn runs, goes in with the event that turn raised, and
  // the stand-in writes its note in that second turn.
  it("raises no event of an earlier kind for a turn that answers one", async () => {
    await endEvery(500);
    const martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_NOTES: JSON.stringify([[], [{ text: NOTE }]]), OPENOVAI_STAND_IN_SLOW: "600", ...tells({ text: "Fixed: the test passes." }) });
    await voiced(martin.secret, async () => {
      const first = tell(LEADER, userFrame("hello"));
      await told(martin.log, 1);
      tell(LEADER, messageFrame(WORKER, "done"));
      await first.answered;
      await waitFor(() => (queuesHeardIn(martin.log).length >= 2 ? true : null));
      const second = queuesHeardIn(martin.log)[1];
      assert.match(second, /<message from="[^"]+"[^>]*>done<\/message>/);
      assert.match(second, /<server-event type="unspoken"/);
      assert.ok(await waitFor(() => (panel(instance, LEADER).some((row) => row.summary === true && row.text === NOTE) ? true : null)), "the second turn wrote no note");
      await new Promise((resolve) => setTimeout(resolve, 1500));
      assert.equal(queuesHeardIn(martin.log).length, 2, queuesHeardIn(martin.log).join("\n"));
    });
  });

  it("tells nothing of a voice-mode turn that said something aloud, or of a turn with no words and no line of the User's", async () => {
    await endEvery(500);
    const aloud = await seatUp(LEADER, tells({ text: "Fixed: the test passes.", spoken: "The test passes now." }));
    await voiced(aloud.secret, async () => {
      await tell(LEADER, userFrame("hello")).answered;
      await quiet();
      assert.deepEqual(heardIn(aloud.log), ['<user speak="true">hello</user>']);
    });
    await endEvery(500);
    const silent = await seatUp(LEADER, { OPENOVAI_STAND_IN_REPLY: "<noop/>" });
    await voiced(silent.secret, async () => {
      await tell(LEADER, messageFrame(WORKER, "done")).answered;
      await quiet();
      assert.deepEqual(heardIn(silent.log), [`<message from="${WORKER}" speak="true">done</message>`]);
    });
  });

  // Where the work stands is words to read alone: a voice-mode turn that held no line of the User's
  // and showed words with no spoken part is no `unspoken`.
  it("tells nothing of a voice-mode turn that showed words for a Worker's message and said none aloud", async () => {
    await endEvery(500);
    const status = await seatUp(LEADER, tells({ text: "Ann is on the parser; nothing waits on you." }));
    await voiced(status.secret, async () => {
      await tell(LEADER, messageFrame(WORKER, "done")).answered;
      await quiet();
      assert.deepEqual(heardIn(status.log), [`<message from="${WORKER}" speak="true">done</message>`]);
    });
  });
});

describe("a line of the User's with no words after it", () => {
  after(async () => {
    await endEvery(500);
  });

  // The event names the time of the User's line: the at= that line went in with, as the seat read it.
  const unanswered = (log, text, summaries = []) => {
    const at = new RegExp(`<user at="(\\d\\d:\\d\\d)">${text}</user>`).exec(readLog(log));
    assert.ok(at !== null, `the seat never read "${text}"`);
    return `<server-event type="unanswered">${BODY_UNANSWERED(USER, at[1], summaries)}</server-event>`;
  };
  const quiet = () => new Promise((resolve) => setTimeout(resolve, 400));

  // A turn with nothing, a turn with `<noop/>` alone, a turn with calls alone, and a turn whose
  // only words were a progress note, shown as it came and not an answer, whether it ends in
  // `<noop/>` or in nothing; the event quotes that note, which is all that reached the panel of the
  // words it summarises. The turn that reads the event says nothing either, and raises no second one.
  it("tells the Leader once when its turn put no words on the panel for the User's line", async () => {
    const NOTE = "Found the cause in the parser; checking the test next.";
    const endings = [
      { OPENOVAI_STAND_IN_EMPTY: "1" },
      { OPENOVAI_STAND_IN_REPLY: "<noop/>" },
      { OPENOVAI_STAND_IN_EMPTY: "1", OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ name: "Read", input: { file_path: "/x" } }]]) },
      { OPENOVAI_STAND_IN_NOTES: JSON.stringify([[{ text: "Found the cause in the parser; checking the test next." }]]), OPENOVAI_STAND_IN_REPLY: "<noop/>" },
      { OPENOVAI_STAND_IN_NOTES: JSON.stringify([[{ text: "Found the cause in the parser; checking the test next." }]]), OPENOVAI_STAND_IN_EMPTY: "1" },
    ];
    for (const knobs of endings) {
      await endEvery(500);
      const martin = await seatUp(LEADER, knobs);
      await tell(LEADER, userFrame("hello")).answered;
      const heard = await told(martin.log, 2);
      assert.equal(heard[1], unanswered(martin.log, "hello", knobs.OPENOVAI_STAND_IN_NOTES === undefined ? [] : [NOTE]), JSON.stringify(knobs));
      await quiet();
      assert.equal(heardIn(martin.log).length, 2, `${JSON.stringify(knobs)}: a second event`);
    }
  });

  // An interrupt that gave up waiting frees the seat while the run goes on, and the run's late
  // words come in with no turn open. They are laid when the next turn starts, as that run's: the
  // next turn that says nothing to the User's line still raises the event.
  it("tells the Leader of a line its turn said nothing to, whatever a run freed by an interrupt said before it", async () => {
    await endEvery(500);
    const martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_SLOW: "600", OPENOVAI_STAND_IN_IGNORES_INTERRUPT: "1", OPENOVAI_STAND_IN_REPLY: "Hello", OPENOVAI_STAND_IN_EMPTY: JSON.stringify([0, 1]) });
    const deaf = tell(LEADER, userFrame("deaf")).answered;
    await told(martin.log, 1);
    assert.equal(await interrupt(LEADER, { patience: 200 }), true);
    await deaf;
    assert.ok(await waitFor(() => (panel(instance, LEADER).some((row) => row.from === LEADER && row.text === "Hello") ? true : null)), "the freed run never said its late words");
    await tell(LEADER, userFrame("hello")).answered;
    const heard = await told(martin.log, 3);
    assert.equal(heard.at(-1), unanswered(martin.log, "hello"), heard.join("\n"));
  });

  // "two" arrives while the turn for "one" runs, and goes in with the event that turn raised: that
  // turn holds a line of the User's and says nothing, and still raises no second event.
  it("raises no event for a turn that holds one, whatever else went in with it", async () => {
    await endEvery(500);
    const martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_EMPTY: "1", OPENOVAI_STAND_IN_SLOW: "500" });
    const one = tell(LEADER, userFrame("one"));
    await told(martin.log, 1);
    tell(LEADER, userFrame("two"));
    await one.answered;
    await waitFor(() => (queuesHeardIn(martin.log).length >= 2 ? true : null));
    const second = childrenOf(queuesHeardIn(martin.log)[1]);
    assert.equal(second[0], "<user>two</user>");
    assert.match(second[1], /^<server-event type="unanswered">/);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    assert.equal(queuesHeardIn(martin.log).length, 2, heardIn(martin.log).join("\n"));
  });

  // The turn that ends the Leader is the one that holds the line: the event it would raise is queued
  // on a process that closes unread, and handing it to the next Leader starts a session for it.
  it("raises no event for a turn that ends the Leader, and no Leader is started for it", async () => {
    await endEvery(500);
    const stopping = await seatUp(LEADER, { OPENOVAI_STAND_IN_EMPTY: "1", ...callsThen("stop_session", "hello") });
    await tell(LEADER, userFrame("hello")).answered;
    await gone(LEADER);
    await quiet();
    assert.equal(running(LEADER), false, "a Leader was started again");
    assert.deepEqual(heardIn(stopping.log), ["<user>hello</user>"]);
  });

  // A restart carries what was queued to the successor, which would then be told to answer a line
  // it never read.
  it("raises no event for a turn that restarts the Leader, and the successor is told none", async () => {
    await endEvery(500);
    const restarting = await seatUp(LEADER, { OPENOVAI_STAND_IN_EMPTY: "1", ...callsThen("restart_session", "hello") });
    const successor = await spawnedBy(LEADER, () => tell(LEADER, userFrame("hello")).answered);
    await quiet();
    assert.deepEqual(heardIn(restarting.log), ["<user>hello</user>"]);
    assert.ok(!heardIn(successor.log).some((one) => one.startsWith('<server-event type="unanswered"')), heardIn(successor.log).join("\n"));
  });

  it("tells nothing for a turn with words, one whose only words are a text a call followed, one that failed, one stopped, one with no line of the User's, or a Worker's", async () => {
    // A seat's first turn failing ends the seat before anything is told, so the failed turn here
    // comes after one that went through: a message, which asks nothing of the event either. A text
    // a call followed is on the Leader's panel the moment it comes, and a `<noop/>` after it takes
    // nothing back.
    const cases = [
      [LEADER, {}, [userFrame("hello")]],
      [LEADER, { OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ name: "Read", input: { file_path: "/x" }, text: "Now the parser." }]]), OPENOVAI_STAND_IN_EMPTY: "1" }, [userFrame("hello")]],
      [LEADER, { OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ name: "Read", input: { file_path: "/x" }, text: "Now the parser." }]]), OPENOVAI_STAND_IN_REPLY: "<noop/>" }, [userFrame("hello")]],
      [LEADER, { OPENOVAI_STAND_IN_EMPTY: "1", OPENOVAI_STAND_IN_FAILS: "[false, true]" }, [messageFrame(WORKER, "first"), userFrame("hello")]],
      [LEADER, { OPENOVAI_STAND_IN_EMPTY: "1", OPENOVAI_STAND_IN_SLOW: "2000" }, [userFrame("hello")], "stopped"],
      [LEADER, { OPENOVAI_STAND_IN_EMPTY: "1" }, [messageFrame(WORKER, "hello")]],
      [WORKER, { OPENOVAI_STAND_IN_EMPTY: "1" }, [userFrame("hello")]],
    ];
    for (const [seat, knobs, frames, stopped] of cases) {
      await endEvery(500);
      const up = await seatUp(seat, knobs);
      for (const frame of frames) {
        const turn = tell(seat, frame);
        if (stopped !== undefined) {
          await told(up.log, 1);
          assert.equal(await interrupt(seat, { patience: 1000 }), true);
        }
        await turn.answered;
      }
      await quiet();
      assert.equal(heardIn(up.log).length, frames.length, `${seat} ${JSON.stringify(knobs)}: ${heardIn(up.log).join("\n")}`);
      assert.ok(!running(LEADER) || seat === LEADER, "the Leader was started for a Worker's turn");
    }
  });

  // A message goes in; the run says words ("thinking", the stand-in's noise) and makes a call; the
  // User's line joins while the call is out; the turn ends with nothing more. Words said before the
  // line went in are not an answer to it, and the event names the joined line's time.
  it("counts only the words said after the User's line went into the turn", async () => {
    await endEvery(500);
    const martin = await seatUp(LEADER, {
      OPENOVAI_STAND_IN_EMPTY: "1",
      OPENOVAI_STAND_IN_NOISE: "1",
      OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ name: "Read", input: { file_path: "/x" } }]]),
      OPENOVAI_STAND_IN_CALL_HOLDS: "1500",
    });
    const first = tell(LEADER, messageFrame(WORKER, "look at this"));
    await told(martin.log, 1);
    await new Promise((resolve) => setTimeout(resolve, 300));
    tell(LEADER, userFrame("and this?"));
    await first.answered;
    assert.match(readLog(martin.log), /^joined: /m, "the User's line did not join the turn");
    const expected = unanswered(martin.log, "and this\\?");
    assert.ok(await waitFor(() => (heardIn(martin.log).includes(expected) ? true : null)), heardIn(martin.log).join("\n"));
  });

  // The same with a progress note before the call: it is held across the line and shown at the
  // turn's end, which said nothing else, but it is no answer to the line.
  it("counts a note held before the User's line went into the turn as no answer to it", async () => {
    await endEvery(500);
    const martin = await seatUp(LEADER, {
      OPENOVAI_STAND_IN_EMPTY: "1",
      OPENOVAI_STAND_IN_NOTES: JSON.stringify([[{ text: "Found the cause in the parser; checking the test next." }]]),
      OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ name: "Read", input: { file_path: "/x" } }]]),
      OPENOVAI_STAND_IN_CALL_HOLDS: "1500",
    });
    const first = tell(LEADER, messageFrame(WORKER, "look at this"));
    await told(martin.log, 1);
    await new Promise((resolve) => setTimeout(resolve, 300));
    tell(LEADER, userFrame("and this?"));
    await first.answered;
    assert.match(readLog(martin.log), /^joined: /m, "the User's line did not join the turn");
    const expected = unanswered(martin.log, "and this\\?", ["Found the cause in the parser; checking the test next."]);
    assert.ok(await waitFor(() => (heardIn(martin.log).includes(expected) ? true : null)), heardIn(martin.log).join("\n"));
  });
});

describe("the context sizes", () => {
  let martin = null;

  after(async () => {
    await endEvery(500);
  });

  const event = (context, stage) =>
    `<server-event type="context" stage="${stage}" context="${context}" warning="200000" step="20000" error="300000">${
      stage === "error" ? BODY_CONTEXT_ERROR : BODY_CONTEXT_WARNING
    }</server-event>`;

  // Six turns and a reading each — the stand-in's list is per turn of the User's, not per turn:
  // just under the warning size, on it, between it and the first step, two steps at once, the
  // error size, and a step above the error size. Nothing is ended at any of them: the seat is
  // still running when the last event has gone in.
  it("tells the warning at the warning size and at every step, once each, and the error stage from the error size", async () => {
    martin = await seatUp(LEADER, {
      OPENOVAI_STAND_IN_USAGE: JSON.stringify([
        { input_tokens: 2, iterations: [{ input_tokens: 199_999 }] },
        { input_tokens: 2, iterations: [{ input_tokens: 200_000 }] },
        { input_tokens: 2, iterations: [{ input_tokens: 219_999 }] },
        { input_tokens: 2, iterations: [{ input_tokens: 240_500 }] },
        { input_tokens: 2, iterations: [{ input_tokens: 300_000 }] },
        { input_tokens: 2, iterations: [{ input_tokens: 321_000 }] },
      ]),
    });
    for (const said of ["one", "two", "three", "four", "five", "six"]) {
      await tell(LEADER, userFrame(said)).answered;
    }
    assert.deepEqual(await told(martin.log, 10), [
      "<user>one</user>",
      "<user>two</user>",
      event("200000", "warning"),
      "<user>three</user>",
      "<user>four</user>",
      event("240500", "warning"),
      "<user>five</user>",
      event("300000", "error"),
      "<user>six</user>",
      event("321000", "error"),
    ]);
    assert.equal(running(LEADER), true, "a size ended the seat");
  });

  // A Worker's context is the Leader's to act on: told twice, at the warning and at the error size,
  // each a turn of the Leader's; the Worker is told nothing of it.
  it("tells the Leader of a Worker's context at the warning and the error size only, and the Worker nothing", async () => {
    await endEvery(500);
    const leader = await seatUp(LEADER);
    const paul = await seatUp(WORKER, {
      OPENOVAI_STAND_IN_USAGE: JSON.stringify([
        { input_tokens: 2, iterations: [{ input_tokens: 199_999 }] },
        { input_tokens: 2, iterations: [{ input_tokens: 200_000 }] },
        { input_tokens: 2, iterations: [{ input_tokens: 240_500 }] },
        { input_tokens: 2, iterations: [{ input_tokens: 300_000 }] },
        { input_tokens: 2, iterations: [{ input_tokens: 321_000 }] },
      ]),
    });
    for (const said of ["one", "two", "three", "four", "five"]) {
      await tell(WORKER, userFrame(said)).answered;
    }
    const about = (context, stage) =>
      `<server-event type=\"context\" who=\"${WORKER}\" stage=\"${stage}\" context=\"${context}\" error=\"300000\"${stage === "error" ? `>${BODY_CONTEXT_WORKER}</server-event>` : "/>"}`;
    assert.deepEqual(await told(leader.log, 2), [about("200000", "warning"), about("300000", "error")]);
    await settle();
    assert.equal(heardIn(leader.log).length, 2, heardIn(leader.log).join("\n"));
    assert.deepEqual(heardIn(paul.log), ["one", "two", "three", "four", "five"].map((said) => `<user>${said}</user>`));
    assert.equal(running(WORKER), true);
  });

  // Every request of a turn says what it took, so a size passed in the middle of a long turn is
  // told at that request and not held until the turn is over; the turn's result, at the same size,
  // tells nothing more.
  it("tells the Leader of a Worker's context at the request that passed the size, before the turn's result, and not again at it", async () => {
    await endEvery(500);
    const leader = await seatUp(LEADER);
    const request = { input_tokens: 2, cache_read_input_tokens: 239_998, cache_creation_input_tokens: 500 };
    await seatUp(WORKER, {
      OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ name: "Bash", input: { command: "ls" }, usage: request }]]),
      OPENOVAI_STAND_IN_CALL_HOLDS: "3000",
      OPENOVAI_STAND_IN_USAGE: JSON.stringify([{ input_tokens: 2, iterations: [request] }]),
    });
    let over = false;
    const turn = tell(WORKER, userFrame("one"));
    turn.answered.then(() => {
      over = true;
    });
    const about = `<server-event type="context" who="${WORKER}" stage="warning" context="240500" error="300000"/>`;
    assert.deepEqual(await told(leader.log, 1), [about]);
    assert.equal(over, false, "the size was told only once the turn was over");
    await turn.answered;
    await settle();
    assert.deepEqual(heardIn(leader.log), [about]);
  });
});

// Every call of the instance's own tools is timed where it is dispatched: the log says how long
// each took, and the panel says so once it was ten seconds — so a slow call and a stuck seat can
// be told apart while watching. A plugin the suite holds open is the tool: it answers when told.
describe("a call of the instance's own tools", () => {
  let paul = null;
  let open = null;

  before(async () => {
    chat.plugins.push({
      name: "slow",
      description: "answers when the suite lets it",
      inputSchema: { type: "object", properties: {} },
      run: () => open,
    });
    paul = await seatUp(WORKER);
  });

  after(async () => {
    chat.plugins.length = 0;
    await endEvery(500);
  });

  // A call held open for `seconds` on the clock, then answered — or thrown — as the suite says.
  async function held(seconds, answer) {
    const from = now;
    const rows = panel(instance, WORKER).length;
    const logged = said.length;
    let settle_;
    open = new Promise((resolve, reject) => { settle_ = { resolve, reject }; });
    const calling = tool(paul.secret, "slow");
    await new Promise((resolve) => setTimeout(resolve, 50));
    now = from + seconds * 1000;
    answer(settle_);
    const answered = await calling;
    return {
      answered,
      lines: said.slice(logged).filter((line) => line.startsWith("tool ")),
      row: panel(instance, WORKER).slice(rows).find((row) => row.from === SERVER && row.text.startsWith("The slow tool took ")) ?? null,
    };
  }

  // Under the tool's full name, as Claude Code says it — and with no id, since this call came over
  // the MCP door alone, with no session stream announcing it first.
  it("is logged with how long it took under the tool's full name, and one of nine seconds draws no row", async () => {
    const { answered, lines, row } = await held(9, ({ resolve }) => resolve({ text: "done" }));
    assert.equal(answered.text, "done");
    assert.deepEqual(lines, [`tool ${WORKER} - mcp__openovai__slow in 9000 ms`]);
    assert.equal(row, null, "a call under ten seconds drew a row");
  });

  it("one of ten seconds says so on the panel", async () => {
    const { row } = await held(10, ({ resolve }) => resolve({ text: "done" }));
    assert.equal(row?.text, "The slow tool took 10.0 seconds");
  });

  it("one that threw is logged failed, with the reason, and still timed", async () => {
    const { answered, lines } = await held(1, ({ reject }) => reject(new Error("the wire broke")));
    assert.equal(answered.refused, true);
    assert.match(answered.text, /^slow could not be done: the wire broke$/);
    assert.deepEqual(lines, [`tool ${WORKER} - mcp__openovai__slow failed in 1000 ms: the wire broke`]);
  });
});

// A tool of the instance's own is a file, plugins/<name>.mjs, read by the chat as it starts — so
// this goes the whole way round through the very process `ovai start` runs: the file is found and
// said in the log, listed to a seat, and answered by its own code with the caller named.
describe("a tool of the instance's own, from its file", () => {
  const own = `${base}-plugin`;
  const ownStandIn = `${base}-plugin-stand-in`;
  const ownLog = path.join(ownStandIn, "all.txt");
  let child;

  before(() => {
    remove(own, ownStandIn);
    writeStandIn(ownStandIn);
    installed(options(own));
    // The Leader this check wakes is still running when the chat is stopped, and a stand-in never
    // stops itself on the park: the stop would wait out the whole park timeout for nothing.
    fs.writeFileSync(path.join(own, CONFIG_FILE), JSON.stringify({ ...configOf(own), park: { timeout: 1 } }, null, 2));
    fs.mkdirSync(path.join(own, "plugins"), { recursive: true });
    fs.writeFileSync(
      path.join(own, "plugins", "echo.mjs"),
      [
        'export const description = "says back what it was given, and by whom";',
        'export const inputSchema = { type: "object", properties: { what: { type: "string" } } };',
        "export function run(args, caller) {",
        "  return { text: `${args.what}, said ${caller.seat}` };",
        "}",
        "",
      ].join("\n"),
    );
  });

  after(async () => {
    await stopChat(child);
    remove(own, ownStandIn);
  });

  it("is found at the start, listed to a seat and answered by its own code", async () => {
    child = startChat(own, { ...process.env, XDG_DATA_HOME: ownStandIn, OPENOVAI_STAND_IN_LOG: ownLog });
    const address = await waitForAddress(child);
    assert.ok(address, `the chat never said where it was listening:\n${child.output}`);
    assert.match(child.output, /^\S+ plugins - - This instance serves a tool of its own: echo$/m);
    const woken = await fetch(`${address}/sessions/${LEADER}/message`, {
      method: "POST",
      headers: { cookie: pageCookie(own, address), origin: address, "content-type": "application/json" },
      body: JSON.stringify({ text: "hello" }),
    });
    assert.equal(woken.status, 200, await woken.text());
    assert.ok(await waitFor(() => secretsIn(ownLog).length > 0), "the Leader was never started");
    const leader = secretsIn(ownLog)[0];
    const listed = await postPlain(`${address}/mcp/${leader}`, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    assert.ok(JSON.parse(listed.body).result.tools.some((tool) => tool.name === "echo"), listed.body);
    const answered = await postPlain(`${address}/mcp/${leader}`, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "echo", arguments: { what: "hello" } } });
    const result = JSON.parse(answered.body).result;
    assert.equal(result.isError, undefined, answered.body);
    assert.equal(result.content[0].text, `hello, said ${LEADER}`);
  });
});

// With every name of the roster held by a desk, a hire with no name is given a made-up one, and
// its answer says so with the count of stopped desks: the moment the Leader can free names, told
// the moment the roster has run out.
describe("hire past the roster", () => {
  const made = [];
  let martin = null;

  before(async () => {
    martin = await seatUp(LEADER);
    for (const name of POOL.filter((one) => !fs.existsSync(deskFile(instance, one)))) {
      hire(instance, name);
      made.push(name);
    }
  });

  after(async () => {
    await endEvery(500);
    for (const name of [...made, "Dev100"]) {
      fs.rmSync(path.join(instance, "desks", name), { recursive: true, force: true });
    }
  });

  it("says every name on the roster is held, and how many desks are stopped Workers", async () => {
    assert.deepEqual(runningSeats(), [LEADER]);
    const stopped = fs.readdirSync(path.join(instance, "desks")).filter((name) => name !== LEADER).length;
    const random = Math.random;
    Math.random = () => 0;
    let dev;
    try {
      dev = await spawnedBy("Dev100", () => tool(martin.secret, "hire", {}));
    } finally {
      Math.random = random;
    }
    assert.deepEqual(dev.result, {
      text: `Dev100 started on the desk desks/Dev100 (${WORKER_MODEL}). Every name on the roster is held by a desk, so this one is made up; ${stopped} of those desks are stopped Workers: retire the ones nothing open names.`,
      refused: false,
      error: null,
    });
  });
});
