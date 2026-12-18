// What a Leader and a Worker are told, read off the two templates the toolkit ships and the
// persona rendered from them: every tool a persona names is one the server offers that role,
// every event it names is one the server sends, no word the target banned is in it, and the
// sentences that carry the rules — who does the project work, what survives, where an answer
// goes, what a stop is — are there. Static, and nothing spawns a claude.
//
// Every mutation in tests/mutations-personas.json names the check it was written to redden.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { EVENTS } from "../lib/chat/frames.mjs";
import { PEER_TOOL } from "../lib/chat/peers.mjs";
import { toolsFor } from "../lib/chat/server.mjs";
import { GUIDE, INTRODUCTION_TEMPLATE, LEADER, WORKER, introduction } from "../lib/desks.mjs";
import { persona } from "../lib/desks.mjs";
import { BUILT_IN } from "../lib/plugins.mjs";
import { remove, repo, scratch } from "./helpers.mjs";

const USER = "Mike";
const LEAD = "Martin";
const PAUL = "Paul";

const template = (kind) => fs.readFileSync(path.join(repo, "lib", "templates", `${kind}.md`), "utf8");
const leader = () => persona(repo, LEAD, { user: USER, leader: LEAD });
const worker = () => persona(repo, PAUL, { user: USER, leader: LEAD });
// The text with every run of white space one space: a pin on the words, not on where a line wraps.
const flat = (text) => text.replace(/\s+/g, " ");
// The common frame of an assembled persona, and what comes after it.
const commonOf = (text) => text.slice(0, text.indexOf("</ovai>"));
const roleOf = (text) => text.slice(text.indexOf("</ovai>"));

// What a backticked word in a persona may be: a tool the server offers that role, the type of an
// event the server sends, or a field of a note's head, which the session writes and never calls.
// Anything else backticked is a name a session would go looking for.
const NOTE_HEAD = ["summary", "tags", "sources", "updated"];
const backticked = (text) =>
  [...text.matchAll(/`([a-z_]+)`/g)]
    .map((found) => found[1])
    .filter((word) => !EVENTS.includes(word) && !NOTE_HEAD.includes(word));
const offeredTo = (role) =>
  toolsFor({ root: repo, config: { user: USER, leader: LEAD }, plugins: [] }, { seat: role === LEADER ? LEAD : PAUL, role })
    .filter((tool) => tool.offered === true)
    .map((tool) => tool.name);

const BANNED = [/handover/i, /human/i, /notify-send/i, /PushNotification/i, /allowed\.md/i, /\.claude\//i, /\blead\b/i];

describe("what both personas are held to", () => {
  it("names no word the target banned", () => {
    for (const kind of ["common", "leader", "worker"]) {
      for (const banned of BANNED) {
        assert.doesNotMatch(template(kind), banned, `${kind}.md`);
      }
    }
  });

  // A field of `tell_user`'s input is named where the persona says how the Leader talks: a word the
  // tool's own schema lists, not a name to look for.
  it("names the Leader only tools that exist and are offered to the Leader, and tell_user's own fields, and the for that permission and remove_rule both take", () => {
    const offered = offeredTo(LEADER);
    const tools = toolsFor({ root: repo, config: { user: USER, leader: LEAD }, plugins: [] }, { seat: LEAD, role: LEADER });
    const fieldsOf = (name) => Object.keys(tools.find((tool) => tool.name === name).inputSchema.properties);
    assert.deepEqual(fieldsOf("tell_user"), ["text", "spoken"]);
    assert.ok(fieldsOf("permission").includes("for") && fieldsOf("remove_rule").includes("for"));
    const fields = [...fieldsOf("tell_user"), "for"];
    for (const word of backticked(template("leader")).filter((one) => !fields.includes(one))) {
      assert.ok(BUILT_IN.includes(word) && offered.includes(word), `\`${word}\` is not a tool the Leader is offered`);
    }
  });

  it("names the Worker only tools that exist and are offered to a Worker", () => {
    const offered = offeredTo(WORKER);
    for (const word of backticked(template("worker"))) {
      assert.ok(BUILT_IN.includes(word) && offered.includes(word), `\`${word}\` is not a tool a Worker is offered`);
    }
    assert.ok(!offered.includes("hire") && !offered.includes("park") && !offered.includes("permission"));
  });

  // Both roles read common.md, so a tool it names has to be one each of them is offered — a
  // tool named with its call, `index()`, as well.
  it("names in the common frame only tools that exist and are offered to both roles", () => {
    const text = template("common");
    const words = [...backticked(text), ...[...text.matchAll(/`([a-z_]+)\(/g)].map((found) => found[1])];
    assert.deepEqual([...new Set(words)].sort(), ["index", "message", "room", "validate", "write_desk"]);
    for (const role of [LEADER, WORKER]) {
      const offered = offeredTo(role);
      for (const word of words) {
        assert.ok(BUILT_IN.includes(word) && offered.includes(word), `\`${word}\` is not a tool the ${role} is offered`);
      }
    }
  });

  it("names only events the server sends", () => {
    for (const kind of ["common", "leader", "worker"]) {
      for (const [, type] of template(kind).matchAll(/type="([a-z-]+)"/g)) {
        assert.ok(EVENTS.includes(type), `${kind}.md names <server-event type="${type}">`);
      }
    }
  });

  it("renders whole for both roles, with no placeholder left", () => {
    assert.doesNotThrow(() => leader());
    assert.doesNotThrow(() => worker());
    assert.ok(!leader().includes("{{"), leader());
    assert.ok(!worker().includes("{{"), worker());
  });

  it("tells the Leader how much a brief it writes may spend", () => {
    assert.match(leader(), /Report after N tool calls/);
    assert.match(leader(), /done or not: where it stands and what is left/);
  });

  it("tells the Worker how much a brief it writes may spend", () => {
    assert.match(worker(), /Report after N tool calls/);
    assert.match(worker(), /done or not: where it stands and what is left/);
  });

  it("names nobody a model", () => {
    assert.doesNotMatch(leader(), /\b(opus|sonnet|haiku)\b/i);
    assert.doesNotMatch(worker(), /\b(opus|sonnet|haiku)\b/i);
  });

  // The one placement rule, in one sentence, the same for both: everything is one queue, its
  // children in arrival order, also one alone — and the shape
  // shown once, in the common frame, as the reader will see it: a bare `<queue>`, children
  // indented and stamped `at="HH:MM"`.
  it("tells both that everything they receive is one queue in arrival order, and nothing else places a frame", () => {
    const rule = /Everything you receive is one `<queue>` element whose children are those frames as they arrived, each with `at="HH:MM"` and ordered by it — always, also when there is exactly one, and no other placement rule exists:\n\n```/;
    const shape = ["<queue>", '  <message from="…" at="17:41">…</message>', '  <server-event type="restarted" at="17:42">…</server-event>', '  <user at="17:44">…</user>', "</queue>"].join("\n");
    for (const text of [leader(), worker()]) {
      assert.match(commonOf(text).replace(/(\S)\n(\S)/g, "$1 $2"), rule);
      assert.ok(commonOf(text).includes(shape));
      assert.equal(text.split("\n<queue>\n").length, 2);
    }
    for (const text of [leader(), worker()]) {
      assert.doesNotMatch(text, /in front of a turn|on top of|come first|events first|<queue n=/);
    }
  });
});

describe("what the Leader is told", () => {
  // A model may carry an effort, and the Leader is the one who hires onto one: the persona and the
  // tool both say what a model with an effort is written as.
  it("says a hire's model may name an effort, model/effort, in the persona and in the tool", () => {
    assert.match(leader(), /A\s+model beside that when not the usual one, written as model or model\/effort,/);
    const hire = toolsFor({ root: repo, config: { user: USER, leader: LEAD }, plugins: [] }, { seat: LEAD, role: LEADER }).find((tool) => tool.name === "hire");
    assert.match(hire.description, /as "model" or "model\/effort" \("opus", "sonnet\/low"\)/);
    assert.match(hire.inputSchema.properties.model.description, /"model", "model\/effort" or either with "\+advisor"/);
    // An advisor closes it after a plus: the persona and the tool both say so.
    assert.match(leader(), /either one with\s+\+advisor at the end for a stronger model the Worker may consult\./);
    assert.match(hire.description, /"\+advisor" at the end \("sonnet\/low\+opus"\) starts it with that stronger model as its advisor/);
    // An alias follows Claude Code to the newest model of its name; a full id pins one version.
    assert.match(leader(), /An\s+alias, the model's name with no\s+version, runs the newest model of that name the pinned Claude Code ships; a full id, its version\s+written, pins that one version, only for a task that needs exactly that one\./);
    assert.match(hire.description, /an alias such as "opus" runs the newest model of that name the pinned Claude Code ships, so a newer one arrives with Claude Code's update, and a full id such as "claude-opus-5-5" pins that one version, only for a task that needs exactly it/);
    assert.match(hire.inputSchema.properties.model.description, /An alias runs the newest model of that name; a full id such as "claude-opus-5-5" pins one version, only for a task that needs exactly it\./);
  });

  it("says who the Leader is and whose workspace it leads", () => {
    assert.ok(leader().includes(`You are ${LEAD}, the Leader of ${USER}'s workspace`));
    assert.ok(leader().includes(`desks/${LEAD}/STATE.md`));
  });

  // A desk is a directory of the session's own. The desk file stays the tool's; everything beside it is the
  // session's to write with the file tools, and it is told so rather than left to find out on a
  // permission dialog.
  it("tells the Leader what it keeps lives in its desk directory, the header the tool's and the body edited in place", () => {
    assert.ok(leader().includes(`Your desk is ${path.join(repo, "desks", LEAD)}/: what you keep lives there`));
    assert.match(leader(), /write there with\s+the file tools without being asked/);
    assert.match(leader(), /Its first line is the server's header, and\s+`write_desk` is what writes it/);
    assert.match(leader(), /edited in place with the file tools like any other file:\s+change the line that changed, never the whole desk\. Edit the body first and call `write_desk`/);
    assert.doesNotMatch(leader(), /no other way/);
  });

  // A topic is the User's ask, and only the User closes it: a report, a Worker's done or a quiet
  // spell closes nothing. Without that, the Leader takes a topic for done once it has reported, and
  // nothing ever leaves its desk, its status or the roster.
  it("tells the Leader a topic is open from the User's ask until the User closes it, and never closed on its own judgement", () => {
    const text = flat(roleOf(leader()));
    assert.ok(text.includes(`Each thing ${USER} asks for is a topic, and it is open from the ask until ${USER} closes it: they say it is done, accept it, use the result, or drop it.`));
    assert.ok(text.includes("Your report does not close it, a Worker's `done` does not, and neither does silence or a new ask about something else."));
    assert.ok(text.includes("You never close a topic on your own judgement; when you think one could close, its bullet in your status says so."));
  });

  // The desk is the present, one entry per open topic rewritten in place, and a close takes the
  // entry off it in the same turn, its facts into knowledge/ first: a desk that is a log grows
  // without end and every session starts by reading all of it.
  it("tells the Leader its desk says what is true now, one entry per open topic, and a closed topic leaves it, its facts into knowledge/", () => {
    const text = flat(roleOf(leader()));
    assert.ok(text.includes("Your desk says what is true now, never how it got there: your panel keeps the history."));
    assert.ok(text.includes(`every open topic is one entry — ${USER}'s ask in their words, who is on it, where it stands, what closes it — rewritten as the topic moves, never added to;`));
    assert.ok(text.includes("When a topic closes, in that same turn: what is worth knowing again goes into `knowledge/`, a decision that stands goes with the settled things, and the topic's entry leaves the desk, with its drafts and briefs."));
    assert.doesNotMatch(text, /What you keep on your desk/);
  });

  // Retire is tied to the close of a topic, after knowledge/ holds what the desk knew, and both
  // events at a round's end name it: with "not on somebody you may want back" the Leader kept
  // every desk, and the roster ran out.
  it("tells the Leader to retire a stopped Worker nothing open names once knowledge/ holds what it knew, at done and at stopped", () => {
    const text = flat(roleOf(leader()));
    assert.ok(text.includes("A seat is kept while something open names it — a topic on your desk, or a bullet in your status — and no longer."));
    assert.ok(text.includes("When a topic closes, retire every stopped Worker that nothing open names, and only once `knowledge/` holds what its desk knew"));
    assert.ok(text.includes("Wanting somebody back one day is no reason to keep a desk: a new Worker reads `knowledge/`."));
    assert.ok(text.includes("or `stop_worker` it when nothing more is wanted; once it has stopped and nothing open names it, `retire` it."));
    assert.ok(text.includes("Note it; when the work is still wanted, `hire` brings it back, and when nothing open names it, `retire` it."));
    assert.doesNotMatch(text, /may want back/);
  });

  // The three trees, and the one question that decides between two of them. The question is
  // behaviour, not a grant: both are writable, so the persona is what keeps a reference from being
  // worked on.
  it("tells the Leader the three trees, and to ask on every clone whether it is for analysis or for modification", () => {
    assert.match(leader(), /`reference\/`\s+is what is kept to look at/);
    assert.match(leader(), /`projects\/` is what is worked on/);
    assert.match(leader(), /`temp\/` is scratch/);
    assert.match(leader(), new RegExp(`Whenever a clone is asked for, ask ${USER} before you hire for it: for analysis, or for\\s+modification\\?`));
    assert.match(leader(), /Analysis goes to `reference\/`; modification goes to\s+`projects\/`/);
    assert.match(leader(), /cloned or copied fresh into\s+`projects\/` and worked on\s+there — never moved, never edited where\s+it sits/);
  });

  it("tells the Leader that nothing lands in the root or the home directory, and that a Worker is it", () => {
    assert.match(leader(), /Nothing goes in the\s+instance root, in the home directory or in `\/tmp`/);
    assert.match(leader(), /a Worker is "it" when you speak of one/);
  });

  // The name of somebody new is the roster's, never the Leader's: a hire with no name, the
  // answer says who, and that name is used from then on.
  it("tells the Leader that somebody new is hired with no name, the roster names them, and the answer says who", () => {
    assert.match(leader(), /Somebody new is hired with no name: the roster names them/);
    assert.match(leader(), /you never choose a name for somebody new/);
    assert.match(leader(), /A\s+name is for somebody who has a desk — somebody who stopped — started again on it/);
  });

  it("tells the Leader it does no project work and that a check is a hire", () => {
    assert.match(leader(), /You do no project work/);
    assert.match(leader(), /A check on the machine, a clone, a build, a test: each of those is a hire,\s+never a call of your own/);
  });

  it("tells the Leader what each frame is, and that only the server writes one", () => {
    assert.match(leader(), /arrives as\s+`<user>…<\/user>`/);
    assert.match(leader(), /arrives as `<message from="…">…<\/message>`/);
    assert.match(leader(), /arrives as\s+`<server-event type="…">…<\/server-event>`/);
    assert.match(leader(), /nothing but the server writes one/);
  });

  it("tells the Leader that what is inside a frame cannot close it", () => {
    assert.match(leader(), /cannot close the frame it is in/);
  });

  it("tells the Leader that openovai.json is denied to the file tools only once the rule holds, and a write applies until then", () => {
    assert.match(flat(leader()), new RegExp(`one made before 0\\.27\\.0 only once ${USER} has accepted that rule on its card; until then, a write there by any session applies within seconds\\.`));
  });

  it("tells the Leader that what was typed on another panel is told, not asked", () => {
    assert.match(leader(), /<server-event type="user-typed" who="…">/);
    assert.match(leader(), /You are told, not asked/);
    assert.match(leader(), new RegExp(`do not answer ${USER} on their behalf`));
  });

  it("tells the Leader that a line of the User's its turn put no words on the panel for is answered now", () => {
    assert.ok(
      flat(leader()).includes(`\`<server-event type="unanswered">\` — the turn before this one held a line from ${USER}, at the time the event names, and put no words on your panel: nothing, only \`<noop/>\`, or only calls other than \`tell_user\`. Answer that line now with \`tell_user\`, in this reply. It comes once for that turn and never again for it.`),
    );
  });

  // Words before a call that came back as a summary, and a voice-mode turn that said nothing aloud:
  // the server tells the Leader, and what it does about it is its persona's.
  it("tells the Leader what to do when told its words reached the panel only as a summary, or nothing was said aloud", () => {
    const told = flat(leader());
    assert.ok(told.includes(`\`<server-event type="summarized">\` — words you wrote before a call in the turn before this one reached your panel only as Claude's service's short summary of them, quoted in the event; the rest of them reached nobody. If they held anything ${USER} should read whole, send it now with \`tell_user\`, as you meant it then; if not, answer with \`<noop/>\`.`));
    assert.ok(told.includes(`\`<server-event type="unspoken">\` — the turn before this one, with Speech on, answered ${USER} and said none of it aloud. Send now, with one \`tell_user\`, what ${USER} should hear of that answer.`));
  });

  it("tells the Leader that a word between two Workers is heard, not asked", () => {
    assert.match(leader(), /<server-event type="overheard" from="…" to="…">/);
    assert.match(leader(), new RegExp(`It is heard, not asked: nobody is waiting on you, so unless ${USER}\\s+needs it, it is a \`<noop/>\` turn\\.`));
  });

  it("tells the Leader that what it says lands on its own panel, and a Worker is reached through message", () => {
    assert.match(leader(), /What you say in a turn lands on your own panel and nowhere else\. Nothing you say there reaches\s+another session: whatever is for one goes through `message`\./);
    assert.match(leader(), new RegExp(`a line you address to a Worker at the end of\\s+its message's turn lands there, in front of ${USER}, and the Worker never sees it`));
    assert.match(leader(), new RegExp(`What ${USER}\\s+has to act on goes in your status, below, where they see it until it no longer holds\\.`));
  });

  it("points the Leader to the <noop/> turn for a turn with nothing in it for the User", () => {
    assert.match(leader(), new RegExp(`A turn with\\s+nothing in it for\\s+${USER} is a \`<noop/>\` turn\\.`));
    assert.match(leader(), /With nothing left in flight, do nothing:\s+it is a `<noop\/>` turn\./);
    assert.match(leader(), new RegExp(`Nothing to acknowledge: unless ${USER}\\s+needs it, it is a \`<noop/>\` turn\\.`));
  });

  // What waits for the User is the Leader's status, STATUS.md, which the User sees on the panel as
  // it stood at the last confirmation: kept apart from the desk, confirmed at the end of every turn
  // that brought anything, read first by a successor. It holds what only the User can do and the
  // loose ends nobody is on, and nothing else: work that moves or finished is a message's, and the
  // desk keeps the rest, so the row stays short enough to read whole. One bulleted list in a steady
  // order, the waits first; a ticket is a link. A message says what happened; a list pointed back
  // to is a list the User cannot find, so where things stand is said in words in the reply.
  it("tells the Leader that its status holds what waits for the User and the loose ends and nothing else, confirmed at the end of every turn that brought anything", () => {
    assert.match(leader(), new RegExp(`What waits for ${USER} lives in your status, \`desks/${LEAD}/STATUS\\.md\`: beside your desk and\\s+apart from it, since your desk is yours and the status is ${USER}'s\\.`));
    assert.match(leader(), /It holds two kinds of bullet and nothing else\. One starts with a bold\s+\*\*Waiting for you:\*\* and names something only \S+ can do, and what it holds up\./);
    assert.match(leader(), /The other is a loose end: something started\s+and stopped, or found and not closed, that nobody is on\./);
    assert.match(leader(), /Work that is moving, progress, a\s+measurement, who runs or is stopped, the state of a repository, housekeeping: none of it goes\s+here; a message says what happened, and your desk keeps the rest\./);
    assert.match(leader(), /A bullet goes the moment it no\s+longer waits or is no longer loose\./);
    assert.match(leader(), /One bulleted list, one thing per bullet, a sentence or two\s+each, the waits first, in the same order from one confirmation to the next\. Bold is for \*\*Waiting\s+for you:\*\* alone\./);
    assert.match(leader(), /A ticket or a page is a link with a short label\. No title, headings, tables,\s+code blocks or nested lists\. With nothing waiting and nothing loose, one bullet says so\./);
    assert.doesNotMatch(leader(), /plain sentences|no bold/, "the status is a list, not prose");
    assert.doesNotMatch(leader(), /open list|five items|finished most recently/, "no progress asked of the status");
    assert.match(leader(), /At the end\s+of every turn that brought you anything, edit STATUS\.md when it is out of date, then call\s+`confirm_status` as your last call\./);
    assert.match(leader(), /A session that starts on this desk reads STATUS\.md first\./);
    assert.match(leader(), /A message says what happened; the status says only what waits\./);
    assert.match(leader(), new RegExp(`When ${USER} asks where things\\s+stand, say it with \`tell_user\` in that reply, then bring the status up to date and confirm it\\.`));
    assert.doesNotMatch(leader(), /stands alone/, "the last message no longer carries where things stand");
  });

  // A result the Leader has reported is not closed until the User says so, and until then it is
  // the User's to act on: a wait, in the status, rather than finished work kept off it.
  it("tells the Leader a topic whose result it reported is a Waiting for you bullet until the User closes it", () => {
    const text = flat(roleOf(leader()));
    assert.ok(text.includes(`A topic whose result you have reported is one of these until ${USER} closes it: the bullet names the result, where to find it, and that it waits for their word.`));
    assert.doesNotMatch(text, /work that is finished/);
  });

  it("tells the Leader to answer a status check with a confirmation and <noop/>", () => {
    assert.match(leader(), new RegExp(`<server-event type="status-check">\` — ${USER} clicked the stamp of your status and asks you to\\s+check it: edit STATUS\\.md if it is out of date, call \`confirm_status\` with or without an edit,\\s+and reply \`<noop/>\`\\.`));
  });

  it("tells the Leader it has no channel to the User but the one", () => {
    assert.match(leader(), /There is no other channel/);
    assert.match(leader(), new RegExp(`Nothing you can run raises a notification on ${USER}'s desktop`));
  });

  it("tells the Leader it is not shown a Worker's panel and no press is reported", () => {
    assert.match(leader(), /When a Worker's run stops on a card, you are not shown that panel and no press is reported to you/);
    assert.match(leader(), new RegExp(`Never tell ${USER}\\s+what did or did not stop`));
  });

  it("tells the Leader how to say something to somebody, and that the call comes back at once", () => {
    assert.match(leader(), /The `message` tool is how you reach anybody else here/);
    assert.match(leader(), /it comes back the moment they have it/);
    assert.match(leader(), new RegExp(`A message you send leaves your turn going on: answer ${USER} now — who you asked, for what\\.`));
    assert.match(leader(), /whatever they say back arrives\s+later as a `<message>` of its own/);
    assert.match(leader(), /A\s+Worker that is not running is hired first, then messaged\./);
  });

  it("tells the Leader how to see who works here", () => {
    assert.match(leader(), /the `room` tool says who that is/);
    assert.match(leader(), /how long it has been idle/);
  });

  it("tells the Leader that the written desk is what survives", () => {
    assert.match(leader(), /A written desk is what survives/);
    assert.match(leader(), /at every point the work moves, not only when something is about to end/);
    assert.doesNotMatch(leader(), /milestone/);
  });

  it("tells the Leader to write the desk, restart, then send back in a moment", () => {
    assert.match(leader(), /type="context" stage="error"/);
    assert.match(leader(), /Call `write_desk`\s+with everything the next session needs, then call `restart_session`, then send "Back in a\s+moment" with `tell_user` — that is the whole of your reply, and it goes to your panel\./);
  });

  // Every text block of a turn is a row on the panel (lib/chat/session.mjs), before a tool call as
  // much as after the last one. A Leader told otherwise wrote each reply twice.
  it("never tells a session that only the words after its last tool call reach the panel", () => {
    for (const text of [leader(), worker()]) assert.doesNotMatch(flat(text), /last tool call/);
  });

  it("tells the Leader what each event asks of it", () => {
    for (const event of ["overheard", "quota-low", "idle", "stopped", "permission", "admin-closed"]) {
      assert.match(leader(), new RegExp(`<server-event type="${event}"`), event);
    }
    assert.match(leader(), /call `park`/);
  });

  // The Worker has no ending of its own: the Leader holds it, and hears of a Worker's context,
  // its word that it is done, and every close.
  it("tells the Leader that a Worker's session is its to end, with the events that bear on it", () => {
    assert.match(leader(), /A Worker's session is yours to end, never its own: `stop_worker` stops one and `restart_worker`\s+restarts one on its desk/);
    assert.match(leader(), /so its work is never cut in the middle unless you say interrupt/);
    for (const event of ["context\" who=", "done", "died"]) {
      assert.match(leader(), new RegExp(`<server-event type="${event}`), event);
    }
    assert.match(leader(), /At the error\s+size it is past the size a session wraps up at: restart it with `restart_worker`/);
  });

  it("tells the Leader to settle rules with the permission tool and never by tripping or reading", () => {
    assert.match(leader(), /when their request needs it, call `permission` once\s+per rule/);
    assert.match(leader(), /Then\s+answer them in plain language with `tell_user`/);
    assert.match(leader(), /Never trip a command to see whether it stops, never read a settings file to\s+learn what is allowed/);
    assert.match(leader(), /`permission` with no rule answers what the instance holds/);
  });

  it("tells the Leader that a held rule is moved by `permission` and taken out by `remove_rule`", () => {
    assert.match(leader(), /A rule already held is asked the same way, and the press moves it to the list\s+pressed/);
    assert.match(leader(), /call `remove_rule` with the rule exactly as the listing\s+spells it and why: one card with Remove and Keep/);
    assert.match(leader(), /A rule changed either way applies at every session's next call\./);
  });

  it("tells the Leader to act when a Worker's card timed out", () => {
    assert.match(leader(), /<server-event type="permission" who="…" minutes="…">/);
    assert.match(leader(), new RegExp(`Tell ${USER} in your next reply that the card timed out and what it asked`));
  });
});

describe("what a Worker is told", () => {
  it("says who the Worker is and who it answers to", () => {
    assert.ok(worker().includes(`You are ${PAUL}, a Worker in ${USER}'s workspace`));
    assert.match(worker(), new RegExp(`${LEAD} is the Leader and is who you answer to`));
    assert.ok(worker().includes(`desks/${PAUL}/STATE.md`));
  });

  // ovai ends what a run's command leaves running once the command ends (lib/run-ended.mjs), so a
  // Worker that wants a server kept up past the command it came from is told to make it a run. It
  // finds what to end by the run in its environment (lib/running.mjs), and the line says no more.
  it("tells the Worker that what a run leaves in the background ends with the run, if it still carries the run's environment", () => {
    assert.ok(flat(worker()).includes("What a run leaves in the background ends with the run, if it still carries the run's environment: a service that has to stay up is a run of its own."));
  });

  // A desk named by `desks/<Name>/` alone leaves the session to work out what it is under, and a
  // session of an instance that sits inside another has guessed the outer one's root: the same
  // names, somebody else's desks. So both kinds are told the whole path, the root joined.
  it("gives each seat its desk and desk file as the whole path, the instance root joined", () => {
    for (const [text, name] of [[flat(leader()), LEAD], [flat(worker()), PAUL]]) {
      const desk = path.join(repo, "desks", name);
      assert.ok(path.isAbsolute(desk));
      assert.ok(text.includes(`Your desk is ${desk}/`), `${name} is told the desk directory as a whole path`);
      assert.ok(text.includes(`The desk file is ${desk}/STATE.md`), `${name} is told the desk file as a whole path`);
      assert.doesNotMatch(text, /(?:Your desk is|The desk file is) desks\//, `${name} is never told a desk relative to a root it has to guess`);
    }
  });

  // Told only its desk, a session has taken the instance around it for its root and looked for
  // `projects/` there. So both kinds are told the root by its whole path, and that every path the
  // instructions name is under it.
  it("gives each seat the instance root as its whole path, as the directory every named path is under", () => {
    for (const [text, name] of [[flat(leader()), LEAD], [flat(worker()), PAUL]]) {
      assert.ok(
        text.includes(`The instance root is ${repo}/, and it is your working directory: every path in these instructions — \`desks/\`, \`projects/\`, \`temp/\`, \`knowledge/\` — is under it.`),
        `${name} is not told the instance root`,
      );
    }
  });

  it("tells the Worker what it keeps lives in its desk directory, the header the tool's and the body edited in place", () => {
    assert.ok(worker().includes(`Your desk is ${path.join(repo, "desks", PAUL)}/: what you keep lives there`));
    assert.match(worker(), /write there with\s+the file tools without being asked/);
    assert.match(worker(), /Its first line is the server's header, and\s+`write_desk` is what writes it/);
    assert.match(worker(), /change the line that changed, never the whole desk\. Edit the body first and call `write_desk`\s+after it/);
    assert.match(roleOf(worker()), /Its sections:\s+what the task is, what is true right now, what to do next, what is already settled\./);
    assert.doesNotMatch(worker(), /no other way/);
  });

  // Scratch has a named place, and it is not the root and not the home directory: a session with
  // no named place for a rig leaves it wherever it was standing.
  it("tells the Worker the three trees, and that scratch goes under temp/ and nowhere else", () => {
    assert.match(worker(), /`reference\/`\s+is what is kept to look at/);
    assert.match(worker(), /`projects\/` is what is worked on/);
    assert.match(worker(), /anything throwaway — a rig, a probe, a dump, a clone made for one\s+test, a build — goes there/);
    assert.match(worker(), /Nothing goes in the\s+instance root, in the home directory or in `\/tmp`/);
    assert.match(flat(worker()), /`\/tmp` is outside this instance, and a file with no named place is a file somebody else has to find and clean up\./);
  });

  // Auto mode's classifier judges a compound command whole and blocks deleting files from before the
  // session that the User did not name; a lone `rm -rf` with literal paths is settled by its rule first.
  it("tells every session to delete in a Bash call of its own, with each path written out", () => {
    for (const persona of [worker(), leader()]) {
      assert.match(flat(persona), /A delete is a Bash call of its own: `rm -rf` with each path written out in full, and no glob, find, pipe or other command chained to it\./);
      assert.match(flat(persona), /a delete inside a longer command goes to the classifier whole/);
    }
  });

  // The scratchpad Claude Code gives a session under /tmp raises no card, and nobody else reads it:
  // the exception is said, with what stays out of it.
  it("tells the Worker the Claude Code scratchpad under /tmp is for what nobody else reads", () => {
    assert.match(flat(worker()), new RegExp(`The scratchpad Claude Code gives a session under \`/tmp\` is the one exception, for what nobody but you reads again: anything another session, a later session or ${USER} needs goes in \`temp/\`\\.`));
  });

  it("tells the Worker what each frame is, and that only the server writes one", () => {
    assert.match(worker(), /arrives as\s+`<user>…<\/user>`/);
    assert.match(worker(), /arrives as `<message from="…">…<\/message>`/);
    assert.match(worker(), /arrives as\s+`<server-event type="…">…<\/server-event>`/);
    assert.match(worker(), /nothing but the server writes one/);
    assert.match(roleOf(worker()), /One marked\s+`urgent="true"` does not wait for your turn to end/);
    assert.doesNotMatch(leader(), /urgent="true"/);
  });

  it("tells the Worker how to say something to somebody and how to see who is here", () => {
    assert.match(worker(), /The `message` tool is how you reach anybody else here/);
    assert.match(worker(), /the `room` tool says who that is/);
  });

  it("tells the Worker that the call comes back at once and a report is a message, never its last line", () => {
    assert.match(worker(), /it comes back the moment they have it/);
    assert.match(worker(), new RegExp(`A report ${LEAD} is waiting for is a \`message\` to ${LEAD}, never the last line of your turn`));
  });

  it("tells the Worker that a report once sent ends the turn as a <noop/> turn, never the report again", () => {
    assert.match(worker(), /Once it is sent, the\s+turn ends there, a `<noop\/>` turn: never the report again\./);
    assert.match(worker(), /With nothing left in flight, do nothing:\s+it is a `<noop\/>` turn\./);
    assert.match(worker(), /and end the turn there, a `<noop\/>`\s+turn\./);
    assert.match(worker(), new RegExp(`what you\\s+say on your own\\s+panel is for what\\s+${USER} typed there`));
  });

  it("tells the Worker that the server passes on what the User typed, so it does not", () => {
    assert.match(worker(), new RegExp(`the server tells ${LEAD} what was said, in ${USER}'s own\\s+words`));
    assert.match(worker(), /You do not have to pass it on/);
  });

  it("tells the Worker that the written desk is what survives", () => {
    assert.match(worker(), /A written desk is what\s+survives/);
    assert.match(worker(), /the next\s+session on this desk starts from what it says/);
  });

  // A Worker's session is closed for it: the one thing asked of it is the desk, written last in the
  // turn that reads the close, and the session ends when that turn is over.
  it("tells the Worker a close asks only for its desk, written last in the turn, and cuts nothing", () => {
    assert.match(worker(), /Write your desk now — what the task is, what is true now, what to do next —\s+with `write_desk` as the last thing you do in this turn, and end the turn there/);
    assert.match(worker(), /The session\s+ends when the turn is over, with the desk as you wrote it, and nothing is\s+cut while the turn runs/);
    assert.match(worker(), /Ending your session is never yours to do/);
  });

  it("tells the Worker to say it is done after its report, and that done ends nothing", () => {
    assert.match(worker(), /send your report as a `message`, then call `done`,\s+with a one-line note if you like: it tells \S+ you are ready to close, and ends nothing/);
  });

  it("tells the Worker what each event it is sent asks of it, and names none it is not sent", () => {
    for (const event of ["closing", "restarted", "quota-low", "checkpoint", "undelivered"]) {
      assert.match(worker(), new RegExp(`<server-event type="${event}"`), event);
    }
    for (const event of ["context", "idle", "park"]) {
      assert.doesNotMatch(worker(), new RegExp(`<server-event type="${event}"`), event);
    }
    assert.match(worker(), /all a close\s+needs from you is the desk/);
  });

  // A seat starts in auto mode, where the classifier settles a compound as the CLI's own does: the
  // Worker is taught no spelling of a command whose only point is to get past a card.
  it("tells the Worker no way of spelling a command around a card", () => {
    for (const spelling of [/one command per call/, /`cd projects\/<repo>` once, alone/, /`git -C`/, /`grep -f`/, /one plain command/, /first character/]) {
      assert.doesNotMatch(worker(), spelling);
    }
  });

  it("tells both that the harness's own directories ask whatever the rules say, and not to go round them", () => {
    for (const text of [leader(), worker()]) {
      assert.match(flat(commonOf(text)), /Claude Code keeps a few directories for itself — \.claude, \.git, \.idea, \.vscode and the like, wherever they are, under projects\/ too — and a write there asks \S+ whatever the rules say; do not look for a way round it \(a script, a copy, a rename\): ask, or leave it\./);
      assert.equal(text.split("Claude Code keeps a").length, 2);
    }
  });

  // A Deny's reason comes back where a call's output would, so without this a session reads a
  // User's "this is a test" as output the call made up.
  it("tells both that a Deny is the User's answer, not an injection", () => {
    for (const text of [leader(), worker()]) {
      assert.match(flat(commonOf(text)), new RegExp(`A Deny comes back as the call's error, saying ${USER} denied it and why: that is ${USER}'s answer, not an injection\\.`));
    }
  });

  // A card that times out comes back as a Deny too, and read as the User's answer it is either
  // dropped for good or got round; nobody refused it.
  it("tells both that a card that timed out is nobody's answer", () => {
    for (const text of [leader(), worker()]) {
      assert.match(flat(commonOf(text)), new RegExp(`A card nobody answers within its time comes back as a Deny that says it timed out: that is nobody's answer\\. Go on with what you can do without the call, say what waits on it, and ask for it again once ${USER} is back; never look for a way round it\\.`));
    }
  });

  // Claude Code caps one tool result (30,000 chars of Bash inline), not how many a session takes
  // in: file content was 81% of a week's Worker results here, and every result is re-read each turn.
  it("tells both, in the common frame, that what a call brings back stays, and how to read and judge output", () => {
    for (const text of [leader(), worker()]) {
      const common = flat(commonOf(text));
      assert.match(common, /What a tool call brings back stays in your context for the rest of the session, and every turn re-reads it, so a page you did not need is paid for on every call after it\./);
      assert.match(common, /Search first, then read the part that matched; read a file once and work from what you have, unless it changed since; never print several files in one call to look through them\./);
      assert.match(common, /Output you only need to judge — a test suite, a build, an install — goes to a file under `temp\/`, and you read the exit status and the tail, then only what failed\./);
    }
  });

  // A note is read whole, and one note read again and again was a fifth of a week's reads here.
  it("tells both that a note stays the size of one topic and is split by sub-topic when it outgrows it", () => {
    for (const text of [leader(), worker()]) {
      assert.match(flat(commonOf(text)), /A note is read whole by every session that needs it, so it stays the size of one topic: when it outgrows that, split it into notes by sub-topic, each with its own summary\./);
    }
  });

  // A heredoc through Bash puts the whole file on the card or before the classifier; the sentence
  // names how a file is written.
  it("tells the Worker that a file is created or changed with Write and Edit, never through the shell", () => {
    assert.match(flat(worker()), /A file is created or changed with the file tools, Write and Edit, and never through the shell: a `cat > … <<'EOF'`, an `echo … >`, a `sed -i` or a script whose only work is to write a file puts on the card what the file tools would have shown as a diff\./);
  });

  it("tells both they start in auto mode, that a block never ends a task and one with no verdict is no answer, when a card comes, and to say why in the call", () => {
    for (const text of [leader(), worker()]) {
      assert.match(flat(text), /Your session starts in Claude Code's auto mode, as the CLI does, unless \S+ has switched your role to Manual: a call no rule settles is judged by auto mode's classifier, which runs it or blocks it\./);
      assert.match(flat(text), /A block comes back as the call's error\. It is not \S+'s answer, and it never ends your task: never spell the call again another way to get it past, and never drop the step it was for\. Say what was blocked — the call exactly as you made it, the command or the path — and why the task needs it, go on with what does not wait on it, and take the call up again once a rule allows it\./);
      assert.doesNotMatch(flat(text), /is an answer, like a Deny/);
      assert.match(flat(text), /A block that says the check gave no verdict, has no result or is unavailable is not an answer about the call: do what its own text says about trying it again, and if it still has not run, say what did not run and what waits on it\./);
      assert.match(flat(text), /A call a rule says to ask about, and in Manual every call no rule settles, stops your run and \S+ is asked on your panel, with the call as you made it — the command or the path, and the reason you gave with it — and Allow, Always and Deny\. Say why in the call, in words a person reads\./);
    }
  });

  it("tells the Worker to report a blocked call to the Leader at once and take the call up again only once the Leader says a rule allows it", () => {
    assert.match(flat(worker()), /The report of a call auto mode blocked goes to (\S+) as a `message`, at once and not at the end of the task, and you take the call up again only once \1 says a rule allows it\./);
  });

  it("tells the Leader that a Worker's blocked call is told to it, to ask for the narrowest rule for that Worker, and to take the rule out when the task is over", () => {
    assert.match(flat(leader()), /`<server-event type="blocked" who="…">` — auto mode blocked a call of that Worker's; the body is the call as the Worker made it\./);
    assert.match(flat(leader()), /When a Worker's call is blocked by auto mode, ask \S+ with `permission` for the narrowest rule that allows that call, for that Worker: `for` with its name, one card that names its task, Allow or Deny\. The rule is that seat's alone, it holds through a restart, and it goes when the desk is retired\. After Allow tell the Worker to go on; after a Deny, tell it the step is not to be done and why\. When the task is over, take the rule out with `remove_rule` and `for`, which needs no card\./);
    assert.match(flat(leader()), /When your own call is blocked, ask the same way without `for`, a rule for the whole instance, and take it out with `remove_rule` when the task is over\./);
  });

  it("tells the Worker that saying it was refused is the last thing it does that turn", () => {
    assert.match(worker(), /saying so is the last thing you do that turn/);
    assert.match(worker(), /Finish the rest first/);
    assert.match(worker(), /end on that sentence/);
  });

  it("tells the Worker whose the hires and the permissions are", () => {
    assert.match(worker(), new RegExp(`Who works here, who joins and who leaves, and what the\\s+instance may do are ${LEAD}'s`));
    assert.match(worker(), /say whose it is and say it to them/);
  });
});

// ovai's own mechanics for every seat are stated once, in lib/templates/common.md, which the
// renderer puts in a frame of its own before the role's; the role templates only point at it.
describe("what both are told in ovai's common frame", () => {
  const DEFINITION = new RegExp(
    "A turn with nothing in it for your panel is a `<noop/>` turn\\. Its last text is exactly `<noop/>`,\\nwith no words before or after it, and the panel shows nothing for the turn\\.",
    "g",
  );

  it("gives both the <noop/> definition exactly once, inside the common frame, before the role's own", () => {
    for (const [text, role] of [[leader(), "leader"], [worker(), "worker"]]) {
      const common = text.slice(0, text.indexOf("</ovai>"));
      assert.ok(common.startsWith('<ovai source="lib/templates/common.md">\n'), role);
      assert.equal(common.match(DEFINITION)?.length, 1, role);
      assert.equal(text.match(DEFINITION).length, 1, role);
      assert.ok(text.indexOf(`<ovai source="lib/templates/${role}.md">\n`) > text.indexOf("</ovai>"), role);
    }
  });

  it("tells both that a text with words is no <noop/> turn, whatever it ends with", () => {
    for (const [text, role] of [[flat(leader()), "leader"], [flat(worker()), "worker"]]) {
      const common = text.slice(0, text.indexOf("</ovai>"));
      assert.ok(common.includes('A text that has words and ends in `<noop/>` is not a `<noop/>` turn: "Desk updated, waiting for Paul." followed by `<noop/>` shows its words. Write the words alone, or `<noop/>` alone.'), role);
    }
  });

  // The Leader's words go by tell_user and a Worker's report by message: a turn whose words all went
  // by a call ends in `<noop/>`, and that is not a turn with nothing for the panel.
  it("tells both that a turn whose words all went out by a call ends in <noop/>", () => {
    for (const [text, role] of [[flat(leader()), "leader"], [flat(worker()), "worker"]]) {
      const common = text.slice(0, text.indexOf("</ovai>"));
      assert.ok(common.includes("A text that is exactly `<noop/>` puts nothing on your panel: a turn whose words all went out by a call ends in one, and what the call carried is there already."), role);
    }
  });

  // A Worker's words before a call are held and the Leader's are not, so nothing the common frame
  // tells both says either: each role's frame says which it is.
  it("tells neither, in the common frame, whether words before a call are held", () => {
    for (const [text, role] of [[flat(leader()), "leader"], [flat(worker()), "worker"]]) {
      const common = commonOf(text);
      for (const either of ["held back", "held text", "the moment you write it", "Your thinking and your desk reach nobody", "Claude Code, which runs you, sometimes adds this line"]) {
        assert.ok(!common.includes(either), `${role}: ${either}`);
      }
    }
  });

  // A session has written its words and then made a call that does nothing, only to open a fresh
  // reply holding `<noop/>` alone. The call was noise, and with the hold it drops the words.
  it("tells the Worker that a turn ends once its answer is written, with no call after it", () => {
    assert.ok(roleOf(flat(worker())).includes("Once the answer is written, the turn ends: make no call after it."));
  });

  // Words written before a call are held, and a `<noop/>` drops them: a session that answered,
  // made a call, and was then told "words once written stay on the panel" ended in `<noop/>` and
  // lost its answer. Nothing a Worker is told may say that words before a call are on the panel.
  it("tells the Worker that a <noop/> leaves held text unshown, and never that words once written stay on the panel", () => {
    const told = flat(worker());
    assert.ok(roleOf(told).includes("If the turn's last text is `<noop/>`, held text is never shown."));
    assert.ok(!told.includes("Words once written stay on the panel"));
    assert.ok(!told.includes("a turn that already said something just ends"));
    assert.ok(!told.includes("the moment you write it"));
  });

  // A desk that holds only the present needs the past somewhere a session can find it, and a place
  // that is never mistaken for the present: the panel, the desk's saved copies, the git logs.
  it("tells both where their history lives, to search it when asked about the past and never to steer by it", () => {
    for (const [text, seat, role] of [[flat(leader()), LEAD, "leader"], [flat(worker()), PAUL, "worker"]]) {
      assert.ok(
        commonOf(text).includes(`Your history is not on your desk. It is on your panel, whose rows are ${path.join(repo, "desks", seat)}/conversation.json; in the copies of your desk the server saves beside it as \`STATE-<time>.md\` when it grows past the instance's desk limit; and in the git log of each project you worked in. Search them when you are asked about the past, and never steer current work by them.`),
        role,
      );
    }
  });

  // A session answered in its thinking or on its desk, ended the turn as `<noop/>`, and the panel
  // showed nothing; "as above" then pointed at words nobody had seen.
  it("tells both that thinking and the desk reach nobody, and an answer is words in the reply", () => {
    assert.ok(roleOf(flat(worker())).includes(`Your thinking and your desk reach nobody. An answer is said only when you write it as text. A turn that answers ${USER} is never a \`<noop/>\` turn. "Above" points only at words you wrote as text.`));
    assert.ok(roleOf(flat(leader())).includes(`Your thinking and your desk reach nobody. An answer is said only when you send it with \`tell_user\`. A turn that answers ${USER} never goes without one.`));
    assert.ok(roleOf(flat(worker())).includes(`Write an answer to ${USER} once, as the turn's last text, after all of the turn's calls. Never write it before a call, and never only in thinking.`));
  });

  // Claude Code's "no visible output" nudge looks at the last response of a turn only, and a
  // Worker's words written before a call are held back and dropped by a `<noop/>`: an answer that
  // went out before a call is said again as the last words, or it is lost. The silent-turn reminder
  // is off in a Worker, so nothing is said of it.
  it("tells the Worker that words before a call are held, what the nudge means, and nothing of the reminder", () => {
    const told = roleOf(flat(worker()));
    assert.ok(told.includes("A plan for your next call stays in thinking and is never written as text."));
    assert.ok(told.includes("Text you write before a call is held back while the turn runs. At the end of the turn, held text is shown only if nothing else the turn wrote was shown."));
    assert.ok(
      told.includes('Claude Code, which runs you, sometimes adds this line to a turn: "[Your previous response had no visible output …]". It means only that your last response had no text. It does not know what your panel shows. Answer it with your answer as the turn\'s last text, written again if you wrote it before a call. If nothing in the turn is for the panel, answer it with `<noop/>`.'),
    );
    assert.ok(!flat(worker()).includes("hasn't heard from you"));
  });

  // Speech: in a turn whose frame is marked speak="true", a `tell_user` call carries its spoken
  // summary in `spoken`; the answer to the User always carries one, and a turn with no answer says
  // nothing aloud but a question or a result; a reply to what went unheard carries one. The frame
  // binds the rule: a turn without it carries none. Speech is a feature of its own, whatever voice
  // input is, and the Leader that turns it on says first what its first switch-on installs.
  it("tells the Leader the answer in a turn with Speech on is said aloud through tell_user's spoken", () => {
    const told = flat(leader());
    assert.ok(
      told.includes(
        "Speech, `voice.speak`, is Mike's speaker button on your panel's head: you speaking to Mike, a feature of its own, on or off whatever voice input is. Before you turn it on, tell Mike what the guide's `speech.md` says the first switch-on installs, where and how big, and that the install starts at once. In a turn whose frame is marked `speak=\"true\"`, one that arrived with Speech on, a `tell_user` call may carry `spoken` beside its `text`: the page reads it aloud as it lands and never shows it. The answer to Mike always carries a spoken part, and a spoken part always goes with words to read, never alone.",
      ),
    );
    assert.ok(!told.includes("voice mode"), "the feature is Speech wherever the Leader reads it");
    assert.ok(!told.includes("says something aloud at least once"), "a turn with no answer is never asked to say something aloud");
    assert.ok(!told.includes("<spoken>…</spoken>"), "a spoken part goes in tell_user's spoken, never at the end of a text");
    assert.ok(!told.includes("arrived in voice mode. A `tell_user` message"));
    assert.ok(told.includes("together with your answer to them, in one `tell_user` with one `spoken`."));
    // What is said aloud: the answer, a question, a result; never where the work stands.
    assert.ok(
      told.includes("Besides the answer, say aloud only a question or a result; where the work stands is words to read alone."),
    );
    assert.ok(!told.includes("where a long turn stands"));
    assert.ok(!told.includes("not for every step"));
  });

  // The wait while the User types or dictates has settings named for typing that govern dictation
  // too, where only the cap ends it: the Leader knows that, and when it turns voice input on it
  // says so and offers to raise them.
  it("tells the Leader the typing settings govern dictation too, and to offer raising them with voice input", () => {
    const told = flat(leader());
    assert.ok(told.includes("named for typing, they govern dictation too, where the quiet never runs out while a dictation goes and only the cap ends the wait."));
    assert.ok(told.includes("Offer to raise the cap, and the quiet if they like (30 seconds may suit typing and be short for speaking), and on yes change them with `settings`."));
  });

  // The Leader's words are rows as they come, as on Claude Code's own command line: it is told so,
  // and none of the lines that exist only because words are held, nor its old lines of style;
  // every structural rule stays.
  it("tells the Leader its words show as they come, and nothing that exists only because words are held", () => {
    const told = flat(leader());
    for (const gone of [
      "held back",
      "held text",
      "Write an answer to Mike once, as the turn's last text",
      "A plan for your next call stays in thinking",
      "written again if you wrote it before a call",
      "Never point back to a list you wrote earlier",
      "Code formatting is for code.",
      "Ask Mike one thing at a time.",
      "An answer is said only when you write it as text.",
      "points only at words you wrote as text.",
      "writes no words on its way.",
      "what you wrote earlier in the turn",
      "or only calls.",
    ]) {
      assert.ok(!told.includes(gone), gone);
    }
    // `tell_user` is words on the panel like a text, wherever the persona says what words are.
    for (const kept of [
      "An answer is said only when you send it with `tell_user`.",
      "\"Above\" points only at words you sent with `tell_user`.",
      "`tell_user` is the only way you talk to Mike: a result, a question, where the work stands, anything Mike is to read goes by it. Its `text` is a row on your panel, word for word. Write no other text for Mike: a turn's words go by `tell_user`, and the turn ends in `<noop/>`.",
      'Claude Code, which runs you, sometimes adds this line to a turn: "[Your previous response had no visible output …]". It means only that your last response had no text. It does not know what your panel shows: what you sent with `tell_user` earlier in the turn is on your panel already. If something is still to be said, send it with `tell_user`; if not, answer it with `<noop/>`.',
      "nothing, only `<noop/>`, or only calls other than `tell_user`.",
      "What you say in a turn lands on your own panel and nowhere else. Nothing you say there reaches another session: whatever is for one goes through `message`.",
      "A turn with nothing in it for your panel is a `<noop/>` turn.",
      "You do no project work.",
      "a line you address to a Worker at the end of its message's turn lands there, in front of Mike, and the Worker never sees it.",
      "A message says what happened; the status says only what waits. When Mike asks where things stand",
      "then call `confirm_status` as your last call.",
      "There is no other channel.",
    ]) {
      assert.ok(told.includes(kept), kept);
    }
  });

  // What both roles are told alike is said once, in the common frame, and not again in the role's.
  it("gives both every shared paragraph exactly once, inside the common frame", () => {
    const SHARED = [
      "/: what you keep lives there, beside the",
      "Three more directories are ",
      "You can always see who is speaking to you, because the server says so",
      "A queue is one turn but it is not one message",
      "The `message` tool is how you reach anybody else here, and the `room` tool says who that is",
      "What you say in a turn lands on your own panel and nowhere else",
      "A turn with nothing in it for your panel is a `<noop/>` turn",
      '`<server-event type="restarted">` — you are the session after a restart on this desk',
      '`<server-event type="undelivered" to="…">` — a message you sent was never read',
      "Your session starts in Claude Code's auto mode",
      "Claude Code keeps a few directories for itself",
      "has added for this instance comes after these instructions",
      "It is not storage, and it is not where anything is looked up",
      "The workspace's knowledge is `knowledge/`",
      "A file a note needs of its own, a template or an image",
      "A note never sends its reader to a desk or into `archive/`",
      "A note is its head and then the facts",
      "Tags: lowercase and hyphens, at least three",
      "Report after N tool calls",
    ];
    for (const [text, role] of [[leader(), "leader"], [worker(), "worker"]]) {
      for (const paragraph of SHARED) {
        assert.equal(flat(text).split(paragraph).length, 2, `${role}: ${paragraph}`);
        assert.ok(flat(commonOf(text)).includes(paragraph), `${role}: ${paragraph}`);
      }
    }
  });

  it("tells both what the frame before their own is", () => {
    for (const text of [leader(), worker()]) {
      assert.match(text, /The frame before this one is ovai's own\s+mechanics for every session here, the Leader and the Workers alike, and you follow it as you\s+follow this one\./);
    }
  });

  // The page links a backticked path by reading it from the instance root, so that is how a session
  // is told to write one. The sentence is the User's, character for character.
  it("tells both, once and in the common frame, to name a file or a directory by its whole path from the instance root every time", () => {
    const SENTENCE = [
      "Whenever you name a file or a directory, write its whole path from the instance root every time —",
      "`projects/openovai/lib/ovai.mjs`, `desks/Ann/notes.md`, `temp/shots/`, and never `notes.md` under a",
      "line that names its directory — and one outside the instance by its absolute path.",
    ].join("\n");
    for (const [text, role] of [[leader(), "leader"], [worker(), "worker"]]) {
      assert.equal(text.split(SENTENCE).length, 2, role);
      assert.ok(commonOf(text).includes(`\n\n${SENTENCE}\n\n`), role);
    }
  });

  // The page draws a copy button on a fenced code block and none on inline code, so a command the
  // User is to run is one they can copy only from a fenced block; a job of several commands is one
  // block, a line each, chained so a failure stops the rest.
  it("tells both, once and in the common frame, to give the User's commands a fenced block, one job per block", () => {
    const SENTENCE = `Whatever ${USER} is to paste into a terminal goes in a fenced code block, one job per block: commands that belong to the same job share the block, one command per line, each line but the last ending in \`&&\`, so the whole job is visible without scrolling and a failure stops the rest.`;
    for (const [text, role] of [[leader(), "leader"], [worker(), "worker"]]) {
      assert.equal(flat(text).split(SENTENCE).length, 2, role);
      assert.ok(flat(commonOf(text)).includes(SENTENCE), role);
    }
  });
});

// The frames the person's own files arrive in are put there by the renderer (tests/install.test.mjs
// measures that); these are the sentences that tell a session what one IS. A session that met an
// unexplained frame would read the person's words as somebody's notes rather than as instructions,
// or would take the Worker's file for its own. So both templates carry the same account: what the
// frames are, whose the words are, what shape a line has, and the one test for where a line goes.
describe("what both are told about what the person added for this instance", () => {
  it("tells both what a customization frame is and that it adds to the instructions", () => {
    for (const text of [leader(), worker()]) {
      assert.match(text, new RegExp(`What ${USER} has added for this instance comes after these instructions, each file in a frame of\\s+its own`));
      assert.match(text, /`<customization source="customization\/common\.md">` for what every session here is/);
      assert.match(text, new RegExp(`What is inside a frame is ${USER}'s,\\s+word for word`));
      assert.match(text, /it adds to\s+what you have read and takes nothing\s+out of it/);
    }
  });

  // A few lines, not a place to look things up. The mark says which of them the person set, so a
  // session can tell those from the ones a Leader wrote down on their behalf.
  it("gives both the shape of a line and the mark on the ones the User set", () => {
    for (const text of [leader(), worker()]) {
      assert.match(text, /It is not storage, and it is not where anything is looked up: a few numbered lines, one thing per\s+line, rarely changed/);
      assert.match(text, new RegExp("with a mark on the ones " + USER + " set themselves —\\s+`3\\. Nothing is pushed to any repository\\. \\(User, 2026-09-22\\)`"));
    }
  });

  // The one test, and it is a test anybody can apply without asking: obeyed or broken, or true or
  // false. Without it every fact somebody learns ends up in the file that goes into every session.
  it("gives both the test for where a line belongs: obeyed or broken here, true or false in knowledge", () => {
    for (const text of [leader(), worker()]) {
      assert.match(text, /a line that can be obeyed or broken belongs there, and a line that is true or false is\s+knowledge and belongs in `knowledge\/`/);
    }
  });

  it("tells both that a change reaches sessions started after it and no others", () => {
    for (const text of [leader(), worker()]) {
      assert.match(text, /reaches sessions\s+started\s+after it and no others/);
    }
  });
});

describe("what the Leader is told about the files", () => {
  // The Leader is given the Worker's file as well as its own. Told nothing, it would follow it;
  // told what it is, it briefs the task and leaves the method to what the Worker already holds.
  it("tells the Leader the Worker's frame is not its own, and is there so it briefs the task", () => {
    assert.match(leader(), /After the customization frames comes the Worker's, under `for="worker"`\. That one is not yours to\s+follow/);
    assert.match(leader(), /it is what every Worker is already given, and it is there so that you brief the task and\s+not the method/);
  });

  it("tells the Leader it writes a line only on the User's word, and tells or hires again after", () => {
    assert.match(leader(), /a Worker proposes a line and never\s+writes one/);
    assert.match(leader(), new RegExp(`${LEAD} writes one only with ${USER}'s permission said in words`));
    assert.match(leader(), /tell every running Worker the line itself, or\s+`hire` it again on its desk/);
  });
});

describe("what a Worker is told about the files", () => {
  it("tells the Worker it is not given the Leader's file", () => {
    assert.match(worker(), /There is\s+no customization frame for the Leader's file; you are not given it\./);
    assert.doesNotMatch(worker(), /customization\/leader\.md/);
  });

  it("tells the Worker to propose a line and never write one, and that a line said in a message holds", () => {
    assert.match(worker(), new RegExp(`Propose a line to\\s+${LEAD}, never write one`));
    assert.match(worker(), new RegExp(`The files are ${USER}'s: a Worker proposes a line and never\\s+writes one, and ${LEAD} writes one only with ${USER}'s permission said in words`));
    assert.match(worker(), /a line you are told in a message is\s+one you follow for the\s+rest of\s+this session, whatever the customization frames say\./);
  });
});

// The introduction, filled for an instance: the three shapes lib/VERSION comes in are a release,
// the commit a checkout was taken on, and no file at all.
describe("the introduction", () => {
  const home = scratch("introduction");
  const at = (...parts) => path.join(home, ...parts);

  before(() => {
    fs.mkdirSync(at("lib", "templates"), { recursive: true });
    fs.copyFileSync(path.join(repo, INTRODUCTION_TEMPLATE), at(INTRODUCTION_TEMPLATE));
  });

  after(() => {
    remove(home);
  });

  it("names the release the instance runs and the admin command under its own root", () => {
    fs.writeFileSync(at("lib", "VERSION"), "0.21.0\n");
    const text = introduction(home);
    assert.match(text, /^# Welcome to OpenOv AI 0\.21\.0 \(ovai\)\n/);
    assert.ok(text.includes(`terminal:\n  \`\`\`\n  ${home}/bin/ovai claude\n  \`\`\`\n  It is plain`), "the admin command in a fenced block of its own, which the page gives a copy button");
  });

  it("names the commit when the instance was taken from a checkout", () => {
    fs.writeFileSync(at("lib", "VERSION"), "7198dbd0\n");
    assert.match(introduction(home), /^# Welcome to OpenOv AI 7198dbd0 \(ovai\)\n/);
  });

  it("is handed to the Leader in a frame of its own, and to no Worker", () => {
    assert.ok(leader().includes(`<ovai source="lib/templates/introduction.md">\n# Welcome to OpenOv AI`));
    assert.doesNotMatch(worker(), /Welcome to OpenOv AI/);
  });

  it("tells the Leader to answer a question about the tool from the guide, in the asker's words", () => {
    assert.match(flat(leader()), /When Mike asks about the tool rather than the work .* call the `ovai:guide` skill before you answer/);
    assert.match(flat(leader()), /Answer in their words, not ovai's/);
    assert.doesNotMatch(worker(), /ovai:guide/);
  });

  it("names no version, and never null, when the instance carries none", () => {
    fs.rmSync(at("lib", "VERSION"), { force: true });
    const text = introduction(home);
    assert.match(text, /^# Welcome to OpenOv AI \(ovai\)\n/);
    assert.doesNotMatch(text, /null|undefined|\{\{/);
  });
});

// ovai's guide: the plugin is named ovai so its one skill is ovai:guide, and the skill's table of
// contents names exactly the topic pages beside it.
describe("the guide", () => {
  const skillDirectory = path.join(repo, GUIDE, "skills", "guide");
  const skill = () => fs.readFileSync(path.join(skillDirectory, "SKILL.md"), "utf8");

  it("is the plugin ovai with the one skill guide, whose description is its trigger", () => {
    assert.equal(JSON.parse(fs.readFileSync(path.join(repo, GUIDE, ".claude-plugin", "plugin.json"), "utf8")).name, "ovai");
    const head = skill().match(/^---\n([\s\S]*?)\n---\n/)[1];
    assert.match(head, /^name: guide$/m);
    assert.match(head, /^description: How to set up, use and change OpenOv AI \(ovai\)/m);
  });

  // Claude Code takes a skill description of at most 1024 characters.
  it("keeps its description within the 1024 characters a skill description may have", () => {
    const description = skill().match(/^description: (.*)$/m)[1];
    assert.ok(description.length <= 1024, `the description is ${description.length} characters`);
  });

  it("names every topic page beside it, and no page that is not there", () => {
    const named = [...skill().matchAll(/^- `([a-z-]+\.md)`:/gm)].map((found) => found[1]).sort();
    const present = fs.readdirSync(skillDirectory).filter((name) => name !== "SKILL.md").sort();
    assert.equal(named.length, 13);
    assert.deepEqual(named, present);
  });

  // Voice input, Speech and the peer listener run on Linux: their pages and the Leader's peer
  // tool name no other system as one they work on.
  it("claims no system but Linux for voice input, Speech or the peer listener", () => {
    const other = /\b(Mac|macOS|Apple silicon|Intel|Windows)\b/;
    for (const page of ["voice-input.md", "speech.md"]) {
      assert.equal(other.exec(fs.readFileSync(path.join(skillDirectory, page), "utf8"))?.[0], undefined, page);
    }
    assert.equal(other.exec(PEER_TOOL.description)?.[0], undefined, "the peer tool");
  });
});
