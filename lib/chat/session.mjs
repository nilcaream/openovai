// One process per seat, and the one writer of its stdin.
//
// A seat is a desk with a name. When a seat starts, this module spawns one Claude Code process for
// it and keeps it: the process reads turn after turn from its stdin, in one conversation, until
// the seat is ended. Nothing else in the toolkit holds a child or writes to one. Text reaches a
// session in exactly one way — `tell(seat, frame)` — and only with a frame built by
// `frames.mjs`, so a body is neutralised before it can get anywhere near a process.
//
// Identity travels with the process. Before the child exists a secret is minted and issued for the
// seat and its role (`secrets.mjs`); the child is spawned with an MCP address that names it, and
// the server knows every call from that process by the secret alone. When the child ends, the
// secret is revoked with it.
//
// A turn is one write of one line, answered by one `result` line. A seat has a queue of frames;
// it is written only when the previous turn has ended, and then the whole of it at once — one
// frame as itself, several inside one queue frame — so a session never has two turns in flight,
// every answer belongs to the writes of its turn, and a seat that was busy reads everything that
// came while it was, together and in order, rather than one turn at a time. The one exception is
// the User's words: they go into the turn under way while one of its calls is out, and that
// turn's `result` answers them too (`joined`).

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { environment } from "../claude.mjs";
import { descendants } from "../processes.mjs";
import { endLeftovers } from "../running.mjs";
import { claudeCommand } from "../runtime.mjs";
import { listening } from "./runtime.mjs";
import { GUIDE, LEADER, WORKER, desks, modelFor, persona, personaFile, readDesk, splitModel, toolsFile } from "../desks.mjs";
import { instructionsWith, ownInstructions } from "../instructions.mjs";
import { isFrame, queueFrame } from "./frames.mjs";
import { log } from "./log.mjs";
import { issue, revoke } from "./secrets.mjs";
import { saw as sawQuota } from "./quota.mjs";

// How long a tool call may take over the MCP connection. The park waits for every Worker to end
// its turn, which Claude Code's own default would give up on.
export const A_WHOLE_TURN = 30 * 60 * 1000;

// How long an interrupted turn is given to say so. Measured 2026-09-12 on claude 2.1.270: the
// control_response came 5 ms after the interrupt and the turn's `result` (subtype
// error_during_execution) 13 ms after it, and the run went on answering the next question. The
// bound is a net over that, not a stopwatch: with or without the result the turn is over when it
// runs out.
export const INTERRUPT_PATIENCE = 2000;

// How long a session that asked to restart or stop is given to end its own turn once its stdin
// is closed, before it is taken down. Long enough for a closing sentence to stream, short enough
// that nothing else gets done — a guess, not a measurement: no real restart has been timed yet.
export const TURN_PATIENCE = 10_000;

export function roleOf(instance, seat) {
  return seat === instance.config.leader ? LEADER : WORKER;
}

// The role a seat is: the one its process was issued, for as long as that process runs, and
// otherwise the one the configuration would issue it now. A process is one role for its whole
// life; what the configuration says is what its next process will be.
function roleNow(instance, seat) {
  return processes.get(seat)?.role ?? roleOf(instance, seat);
}

// Everybody who works here: the Leader first, then every desk. Read from desks/ each time it is
// asked, so a desk opened while the server runs is a seat from that moment on. The Leader is a
// seat whether or not a desk exists for it.
export function seats(instance) {
  const leader = instance.config.leader;
  const rest = desks(instance.root).filter((name) => name !== leader);
  return [leader, ...rest].map((name) => ({
    name,
    role: roleNow(instance, name),
    model: modelFor(instance.root, name, instance.config),
  }));
}

export function isSeat(instance, seat) {
  return seats(instance).some((one) => one.name === seat);
}

// Rendered on every start: a process is one conversation, and the persona it opens with is the one
// the instance renders now, and after it the seat's desk as it stands, so a successor starts from
// it without spending a turn reading it. Answers the file.
export const DESK_OPENS = (seat) => `Your desk, desks/${seat}/STATE.md, as it stands at this start:`;

function personaFor(instance, seat) {
  const file = personaFile(instance.root, seat);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const text = persona(instance.root, seat, instance.config);
  const desk = readDesk(instance.root, seat);
  fs.writeFileSync(file, desk === null ? text : `${text}\n${DESK_OPENS(seat)}\n\n${desk}\n`);
  return { file };
}

// How much of the model's context the last request of a turn took: the last iteration's input,
// cached and fresh, as the `usage` on a result frame says it. Null when the frame did not say —
// a refused turn carries `iterations: null`.
export function contextOf(usage) {
  const last = Array.isArray(usage?.iterations) ? usage.iterations.at(-1) : undefined;
  if (last === undefined || last === null) {
    return null;
  }
  return inputOf(last);
}

// What one request took of the context: its input, cached and fresh. Null when nothing was said.
function inputOf(request) {
  if (request === undefined || request === null) {
    return null;
  }
  return (request.input_tokens ?? 0) + (request.cache_read_input_tokens ?? 0) + (request.cache_creation_input_tokens ?? 0);
}

// The MCP server a session reaches the toolkit through. The address names the process by its
// secret, the one thing a session is handed that says who it is. It is handed over in a file
// only this user can read, named on the command line by its path and removed the first time the
// secret comes back in a call: Claude Code reads the file and connects as it starts, before its
// first question (measured on 2.1.285), and its first `system/init` comes only with that question,
// which a seat started with nothing queued may wait on for as long as it sits. Not in argv, which
// every user on the machine can read, and not in the environment, which every process of this
// user can read for as long as the session lives, and every command the session runs inherits.
// What is left is the moment between the spawn and the first call — about a quarter of a second,
// measured on 2.1.285 — and the process's memory.
function toolsIn(root, secret) {
  const chat = listening(root);
  if (chat === null) {
    return null;
  }
  return JSON.stringify({
    mcpServers: {
      openovai: {
        type: "http",
        url: `${chat}/mcp/${secret}`,
        timeout: A_WHOLE_TURN,
      },
    },
  });
}

// Removed first and created afresh: `wx` refuses whatever is found there, a link planted to send
// the secret somewhere else included.
function handOver(file, tools) {
  fs.rmSync(file, { force: true });
  fs.writeFileSync(file, tools, { flag: "wx", mode: 0o600 });
}

// Once read, or once the process is gone, the file is not left for anyone else to read.
function takeBack(record) {
  if (record.tools !== null) {
    fs.rmSync(record.tools, { force: true });
    record.tools = null;
  }
}

// ------------------------------------------------------------------------------ what a child says

// Everything Claude Code says comes back one JSON object per line. A line that is not JSON is
// skipped rather than fatal: stdout is the protocol, but a stray warning on it should not lose an
// answer that arrived beside it.
function frames(chunk, rest, saw) {
  const lines = (rest + chunk).split("\n");
  const left = lines.pop();
  for (const line of lines) {
    if (line.trim() === "") {
      continue;
    }
    try {
      saw(JSON.parse(line));
    } catch {
      // Not a frame. Nothing on this line is ours to act on.
    }
  }
  return left;
}

// The content blocks of a message frame; a message whose content is a string has none.
function blocksOf(frame) {
  const content = frame.message?.content;
  return Array.isArray(content) ? content.filter((block) => block !== null && typeof block === "object") : [];
}

// What Claude Code puts in a thinking block when the output limit cut the note off.
const INTERRUPTED = "This part of the response was interrupted before it finished.";

// The progress notes of an assistant frame: the thinking blocks the frame lists by index in its
// own `narration_block_indexes` (measured on 2.1.289). A note is words the model wrote to the
// reader between its calls and arrives as a thinking block; a reasoning summary is the same block
// type with no index, and is not shown. A listed block that is empty or is the interrupted
// sentinel says nothing.
function notesOf(frame) {
  const content = frame.message?.content;
  const listed = frame.narration_block_indexes;
  if (!Array.isArray(content) || !Array.isArray(listed)) {
    return new Set();
  }
  return new Set(
    listed
      .map((index) => content[index])
      .filter((block) => block?.type === "thinking" && typeof block.thinking === "string" && block.thinking.trim() !== "" && block.thinking.trim() !== INTERRUPTED),
  );
}

// The one line a failed call is explained by: the first line with anything on it of what its
// result said — the words of a tool result come as a string or as text blocks — cut to fit a
// tooltip. A result that said nothing explains nothing.
const WHY_WIDTH = 200;

function firstLineOf(content) {
  const text = typeof content === "string" ? content : Array.isArray(content) ? content.map((block) => (typeof block?.text === "string" ? block.text : "")).join("\n") : "";
  const line = text.split("\n").map((one) => one.trim()).find((one) => one !== "") ?? "";
  return line.length > WHY_WIDTH ? `${line.slice(0, WHY_WIDTH - 3)}...` : line;
}

// The category the classifier gave a block, without its brackets: `[Credential Exploration]` is
// `Credential Exploration`. A reason in any other shape is said as it is, on one line.
function categoryOf(reason) {
  const text = typeof reason === "string" ? reason.split("\n")[0].trim() : "";
  return /^\[.*\]$/.test(text) ? text.slice(1, -1).trim() : text;
}

// Being asked whether the run may use a tool, and saying. Only tool calls the instance's own
// settings leave undecided ever get here. The request id goes back exactly as it came, nothing
// else about the tool is named beside it, and one request is answered once: get any of that
// wrong and the run hangs for good. Beside the tool and its input, the frame carries the rules
// Claude Code would itself save for "don't ask again" on this call, as `permission_suggestions`
// (measured: a list, one entry per rule, beside a mode and a directory for the session); they
// go along as `suggestions`, for the button permissions.mjs composes when it has nothing of its own.
// A call a subagent made carries that subagent's `agent_id` (measured on 2.1.280, and nothing
// else about it); it goes along as `agent`, with the type and description the subagent was
// started with where its start was seen, so the card can say whose call it is.
// A frame that says `suppress_always_allow_rule: true` (measured on 2.1.285: an MCP tool marked as
// needing the person, and `rm -rf ~`, both with an empty suggestion list) is one Claude Code does
// not offer a "don't ask again" row on, because it would save a rule broader than the ask. It goes
// along as `suppressAlwaysAllowRule` and permissions.mjs offers no Always button for it. So does the
// frame's `decision_reason_type` (measured: "safetyCheck" on a write to a settings file or under
// `.git`), as `decisionReasonType`, for the same reason: a stop on Claude Code's safety check that
// it suggests no rule for is one no rule is honoured on.
function agentOf(id, agents) {
  if (typeof id !== "string" || id === "") {
    return null;
  }
  const { type, description } = agents.get(id) ?? {};
  return { id, ...(typeof type === "string" && type !== "" ? { type } : {}), ...(typeof description === "string" && description !== "" ? { description } : {}) };
}

function permission(child, frame, asked, agents) {
  const suggestions = frame.request.permission_suggestions;
  const agent = agentOf(frame.request.agent_id, agents);
  const request = {
    id: frame.request_id,
    tool: frame.request.tool_name,
    input: frame.request.input,
    ...(suggestions === undefined ? {} : { suggestions }),
    ...(frame.request.suppress_always_allow_rule === true ? { suppressAlwaysAllowRule: true } : {}),
    ...(typeof frame.request.decision_reason_type === "string" ? { decisionReasonType: frame.request.decision_reason_type } : {}),
    ...(agent === null ? {} : { agent }),
  };
  asked(request).then(
    (decision) => {
      child.stdin.write(
        `${JSON.stringify({
          type: "control_response",
          response: { subtype: "success", request_id: frame.request_id, response: decision },
        })}\n`,
      );
    },
    (error) => {
      // Nobody could be asked. Saying so is an answer; saying nothing leaves the run waiting for
      // one that is never coming.
      child.stdin.write(
        `${JSON.stringify({
          type: "control_response",
          response: {
            subtype: "success",
            request_id: frame.request_id,
            response: { behavior: "deny", message: `nobody could be asked: ${error.message}` },
          },
        })}\n`,
      );
    },
  );
}

// What a seat says when a turn has nothing in it for the panel. Claude Code will not let a turn end
// with no words at all — it asks the model, once, for a visible response — so a seat that has
// nothing to say says exactly this, alone: kept on the panel as a row marked as saying nothing and
// never drawn. It counts as said, so the turn gets no silent row either and the panel shows
// nothing. Among other words it is only words, except at their end, where a seat that said its
// words and then this has said the words: the row is those words, and the marker is not drawn.
export const NOOP = "<noop/>";

// The words of a text block as its row shows them: all of them, less a `<noop/>` they end in and
// less the spoken summary they end in (spokenOf).
function wordsOf(text) {
  const words = spokenOf(text).text;
  const end = words.trimEnd();
  return end.endsWith(NOOP) ? end.slice(0, -NOOP.length).trimEnd() : words;
}

// A text with Speech on may end in a spoken summary, `<spoken>…</spoken>`, which the page reads aloud
// (speech.mjs): `{ text, spoken }`, the text without it and what it says, or `spoken` null for a
// text that does not end in one. Only the last block is the summary, opened by the last `<spoken>`
// before the closing tag the text ends in, or ends in but for a `<noop/>`, which is no words; a block
// in the middle, or the tag named in prose, is words.
const OPEN = "<spoken>";
const CLOSE = /<\/spoken>\s*(?:<noop\/>\s*)?$/;

export function spokenOf(text) {
  const close = CLOSE.exec(text);
  const open = close === null ? -1 : text.lastIndexOf(OPEN, close.index);
  if (open === -1) return { text, spoken: null };
  const spoken = text.slice(open + OPEN.length, close.index).trim();
  return { text: text.slice(0, open).trimEnd(), spoken: spoken === "" ? null : spoken };
}

// What a turn came to, read off its result line. `result` is a plain string on success; a run
// that failed carries `errors` instead. A turn is silent when it said nothing at all — no text
// block in the whole of it — and not merely when its last words were none.
function answerIn(frame, said) {
  const failed = frame.is_error === true || typeof frame.result !== "string";
  const text =
    typeof frame.result === "string"
      ? frame.result
      : Array.isArray(frame.errors)
        ? frame.errors.join("\n")
        : JSON.stringify(frame);
  return { text, failed, silent: !failed && said === 0 };
}

// When the User's last line in a turn was told, if the turn put no words on the panel after it:
// nothing, only `<noop/>`, or only calls. Null for a turn that failed or was stopped from the page,
// each of which shows a row of its own, and for a turn that already holds an `unanswered` event,
// so the event is raised once for a line and never again for the turn that answers it. It catches a
// turn with no words, not a turn whose words answer something else.
function unansweredIn(turn, answer, record) {
  const line = turn.turns.findLast((one) => one.frame.kind === "user");
  if (line === undefined || answer.failed || record.interrupting !== null || record.worded > 0) {
    return null;
  }
  return turn.turns.some((one) => one.frame.event?.type === "unanswered") ? null : line.at;
}

// The progress notes the Leader's panel showed in a turn: what came back of words written before a
// call is Claude's service's short summary of them, and the rest reached no client. The seat is told
// them, and sends again what the User should read whole. None for a turn that failed or was stopped
// from the page, and none for a turn that already holds this event or the `unspoken` one: the three
// events go one way, unanswered, summarized, unspoken, so a turn that answers one raises only a later
// one, and the server asks at most three times in a row.
function summarizedIn(turn, answer, record) {
  if (answer.failed || record.interrupting !== null || turn.turns.some((one) => ["summarized", "unspoken"].includes(one.frame.event?.type))) {
    return [];
  }
  return record.summaries;
}

// When a turn with Speech on began, if it held a line from the User and put words on the panel without
// saying any of them aloud: the answer to the User always carries a spoken part, and where the work
// stands, in a turn with no line of the User's, is words to read alone. Null for any other turn, for
// one that failed or was stopped from the page, for one that ends with Speech off, and for one
// that already holds the event.
function unspokenIn(turn, answer, record) {
  const user = turn.turns.some((one) => one.frame.kind === "user");
  if (!turn.speak || !user || !record.speechOn() || answer.failed || record.interrupting !== null || record.shown === 0 || record.voiced > 0) {
    return null;
  }
  return turn.turns.some((one) => one.frame.event?.type === "unspoken") ? null : turn.at;
}

// ------------------------------------------------------------------------------------ processes

// Every seat with a process, by name. A seat is in here from the moment its child is spawned to
// the moment the child closes.
const processes = new Map();

// ------------------------------------------------------------------------------------ auto mode

// Whether the Leader's session and the Workers' sessions run in Claude Code's auto mode, where a
// classifier settles the calls no rule settles instead of a card. Two switches on the page, both
// on whenever the server starts, as the CLI starts in auto: a switch turned off is Manual for that
// role until the server stops, nothing here is written down, and nothing is kept per seat.
// They are asked for, not promised — a session whose model has no auto mode starts in the mode it
// can, silently, and keeps asking as before. Haiku 5.5 has auto mode (measured on 2.1.293), so a
// Haiku seat follows its switch like the others.
const auto = { leader: true, workers: true };

function autoKey(role) {
  return role === LEADER ? "leader" : "workers";
}

export function autoState() {
  return { ...auto };
}

// The mode a session of this role starts in.
function modeFor(role) {
  return auto[autoKey(role)] ? "auto" : "default";
}

// Flip a switch: new sessions of the role start in its mode, and every running one of them is
// switched now, over its pipe, with no restart (measured on 2.1.285: the mode holds for the
// process, and a call is settled in the new mode from the next one). Answers whether it changed.
export function setAuto(role, on) {
  const key = autoKey(role);
  if (auto[key] === on) {
    return false;
  }
  auto[key] = on;
  for (const [seat, record] of processes) {
    if (record.role === role && record.child.stdin.writable) {
      record.child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: `mode-${Date.now()}`, request: { subtype: "set_permission_mode", mode: modeFor(role) } })}\n`);
      log("mode", seat, null, modeFor(role));
    }
  }
  return true;
}

// Hand a running seat another output style, or none (null): over its pipe, into Claude Code's flag
// settings, with no restart. Measured on 2.1.329: the system prompt stays as it was, the style's
// text comes in as a message after the next turn's words, and the cached prompt is kept. Sent only
// when it differs from what the process holds, since each change is a message in its conversation.
// Answers whether it was sent; what Claude Code answered goes to the log. Anything but success puts
// back what the process held before, unless another style was sent since, so the next sync sends
// it again rather than taking a style the process never took as held.
const STYLE_PATIENCE = 10_000;
export function setStyle(seat, style) {
  const record = processes.get(seat);
  if (record === undefined || record.style === style || !record.child.stdin.writable) {
    return false;
  }
  const held = record.style;
  record.style = style;
  control(seat, { subtype: "apply_flag_settings", settings: { outputStyle: style } }, STYLE_PATIENCE).then((answer) => {
    log("style", seat, null, `${style ?? "none"}: ${answer?.subtype ?? "no answer"}`);
    if (answer?.subtype !== "success" && record.style === style) {
      record.style = held;
    }
  });
  return true;
}

// Hand a running seat its own rules (lib/desks.mjs, `seatRules`): the whole allow list, over its
// pipe into Claude Code's flag settings, since one apply replaces the list the last one sent
// (measured on 2.1.352). A rule there settles a call before auto mode's classifier, as an instance
// rule does. Answers whether it was sent; what Claude Code answered goes to the log.
export function setRules(seat, rules) {
  const record = processes.get(seat);
  if (record === undefined || !record.child.stdin.writable) {
    return false;
  }
  control(seat, { subtype: "apply_flag_settings", settings: { permissions: { allow: rules } } }, STYLE_PATIENCE).then((answer) => {
    log("rules", seat, null, `${rules.length}: ${answer?.subtype ?? "no answer"}`);
  });
  return true;
}

// Ask a running process one control request over its pipe — `{ subtype, … }` — and answer with
// what it said back: `{ subtype: "success", response }` or `{ subtype: "error", error }`. Null when
// the seat has no process, when the process went before answering, or after `patience` ms with
// no answer.
let controlCount = 0;
export async function control(seat, request, patience) {
  const record = processes.get(seat);
  if (record === undefined || !record.child.stdin.writable) {
    return null;
  }
  controlCount += 1;
  const id = `control-${controlCount}`;
  let waited = null;
  const answered = new Promise((resolve) => {
    record.controls.set(id, resolve);
    waited = setTimeout(() => {
      record.controls.delete(id);
      resolve(null);
    }, patience);
  });
  record.child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: id, request })}\n`);
  const response = await answered;
  clearTimeout(waited);
  return response;
}

function nobodyToAsk() {
  return Promise.reject(new Error("no way to ask anybody"));
}

function nothing() {}

export function running(seat) {
  return processes.has(seat);
}

export function runningSeats() {
  return [...processes.keys()];
}

// The process record of a seat, for whoever runs its lifecycle: what it is ending as, when it
// last turned, what it was asked. Undefined when the seat has no process.
export function recordOf(seat) {
  return processes.get(seat);
}

// Words a seat says by a call rather than as a text: said the moment the call is made, the same
// as a text a live seat writes (`say`) — one row, counted as the turn's words, with `spoken` as the
// row's spoken summary. A spoken summary never goes alone, and goes in `spoken` only: a text that
// ends in a `<spoken>` block is refused, so a call has one way to carry it. While the User types or
// dictates, a call that would be said is kept back instead (speaking): no row, nothing said aloud,
// not counted as the turn's words. A User line drops what was kept; once the typing stops with no
// line, it is shown as it was (showKept), before whatever the seat says next. Answers `{ refused }`
// with why not, `{ kept: true }`, or `{ said: true }`.
export function sayFor(seat, text, spoken) {
  const record = processes.get(seat);
  if (record === undefined) {
    return { refused: "no session is running for you" };
  }
  if (typeof text !== "string" || wordsOf(text).trim() === "") {
    return { refused: "the text has no words in it: a spoken part never goes alone" };
  }
  if (spokenOf(text).text !== text) {
    return { refused: "the text ends in a <spoken> block: put what is to be read aloud in `spoken`" };
  }
  if (speaking(seat)) {
    record.kept.push({ text, spoken: typeof spoken === "string" && spoken.trim() !== "" ? spoken.trim() : null });
    watchKept(record);
    return { kept: true };
  }
  showKept(record);
  record.say(text, typeof spoken === "string" && spoken.trim() !== "" ? spoken.trim() : null);
  return { said: true };
}

// Start a seat: one process, one secret, one conversation.
//
// `asked` is called with every permission request the run makes and answers with a decision;
// `turned` after every turn the process ends, with the record; `ended` once, when the process has
// closed, with what it was ending as, how the process went (`exit 0`, `SIGKILL`, `ENOENT`) and the
// turns it had not got to — so whoever started the seat can let go of what it was holding for it,
// or hand the turns to a successor. `queue` is turns a
// predecessor left, drained into this process from its first moment. `gate` is asked before every
// write, with the frame about to go in: null lets it through, anything else says why not (a
// window and when it resets); what it holds leaves the queue through `held`, each turn beside
// the answer that held it, for whoever gates to keep and bring back. `changed` is called whenever
// what the server knows about the process changes while it lives — a turn taken, a turn over —
// for whoever shows the process to the page. `called` is called with every tool the process
// itself calls — `{ id, name, input }`, the moment the call is made, and never a call a subagent
// of its makes — `failed` with `{ id, why }` once a call's result comes back as an error, `why`
// being the first line the result said (an exit code, a file that is not there), and then
// `returned` with `{ id }` once a call's result comes back, whatever it says. `died` is called
// with `{ text }` when a seat that has answered before has a turn come back an error, once for
// each run of such turns; a seat that never answered is ended instead. `said` is
// called with every text the process says, `{ text }`, the moment it is said — one call per text
// block, a block under a parent call being a subagent's and not this process's — so what a
// session says is on its panel as it says it, and not only once its turn is over. `shownKept` is
// called with how many `tell_user` calls kept back while the User typed went on the panel once the
// typing stopped with no line (showKept), through `said` like any other. `measured` is
// called with the record whenever a request of a turn under way puts the context at a new size.
// `blocked` is called with `{ tool, input, category }` when auto mode's classifier refuses a call —
// the call goes back to the session as an error and no card is raised, so this is the only word of
// it; `input` is the call's own where it was the process's, undefined for a subagent's.
// `retrying` is called with `{ attempt, of }` each time Claude Code tries a failed request again,
// and with null at the next frame that shows the turn moving.
// `wrote` is called with the frames of every queue written to the process, one per child, the
// moment they go in — at a turn's start and joining a turn under way alike.
export function start(instance, seat, { asked = nobodyToAsk, ended = nothing, turned = nothing, queue = [], spoke = false, gate = () => null, held = nothing, typing = () => ({ quiet: 0, cap: 0 }), speechOn = () => false, style = null, rules = [], changed = nothing, wrote = nothing, called = nothing, returned = nothing, failed = nothing, died = nothing, said = nothing, shownKept = nothing, measured = nothing, blocked = nothing, retrying = nothing } = {}) {
  if (!isSeat(instance, seat)) {
    throw new Error(`nobody called ${seat} works here`);
  }
  if (processes.has(seat)) {
    throw new Error(`${seat} is already running`);
  }

  const role = roleOf(instance, seat);
  // The file the secret is handed over in, while it is on disk: removed at the secret's first use.
  const handed = { tools: null };
  const secret = issue(seat, role, () => takeBack(handed));
  const { model, effort, advisor } = splitModel(modelFor(instance.root, seat, instance.config));
  // The Leader's words are rows as they come, as on Claude Code's own command line. A Worker's
  // words before a call are held.
  const live = role === LEADER;

  const args = [
    "--print",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    // Ask us rather than refusing on the spot. The literal is reserved: it means "over the pipes
    // to whoever started me".
    "--permission-prompt-tool",
    "stdio",
    // The mode the page's switch for this role is in, whatever a settings file or Claude Code's own
    // default names — that default is not the same from one version to the next: `default` asks
    // what no rule settles, `auto` has its classifier settle it.
    "--permission-mode",
    modeFor(role),
    "--model",
    model,
  ];
  // The effort only when one was written: with none, Claude Code picks its own for the model.
  if (effort !== null) {
    args.push("--effort", effort);
  }
  // The advisor only when one was written, and as a flag rather than the advisorModel setting: the
  // setting lives in the user settings every seat shares, the flag holds for this session alone.
  if (advisor !== null) {
    args.push("--advisor", advisor);
  }
  const tools = toolsIn(instance.root, secret);
  const toolsAt = tools === null ? null : toolsFile(instance.root, seat);
  if (toolsAt !== null) {
    args.push("--mcp-config", toolsAt);
  }
  // What is NOT to be read: the instructions of every directory above the instance. And the output
  // style, when the seat has one: Claude Code's flag settings, which win over the person's own
  // settings files, so the style a seat was handed is the one it runs.
  args.push("--settings", style === null ? ownInstructions(instance.root) : instructionsWith(instance.root, { outputStyle: style }));
  // ovai's guide, as a plugin of its own so its skill is `ovai:guide` beside whatever skills the
  // person has. The Leader's only: it is who the person asks about the tool.
  if (role === LEADER) {
    args.push("--plugin-dir", path.join(instance.root, GUIDE));
  }
  const rendered = personaFor(instance, seat);
  args.push("--append-system-prompt-file", rendered.file);

  // --print is load-bearing: it makes this a run rather than a conversation held on a terminal,
  // and it keeps Claude Code from arming its background-shell reaper, which is armed only for a
  // session it judged interactive. Every way this toolkit starts Claude Code is held to that
  // shape by a check in tests/ovai.test.mjs.
  if (toolsAt !== null) {
    handOver(toolsAt, tools);
    handed.tools = toolsAt;
  }
  let child;
  try {
    child = spawn(claudeCommand(instance.root), args, {
      cwd: instance.root,
      env: environment(instance.root, instance.config.auth, seat),
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (error) {
    takeBack(handed);
    throw error;
  }

  const clock = instance.clock ?? Date.now;
  const now = clock();
  const record = {
    seat,
    role,
    secret,
    child,
    queue: [...queue],
    turn: null,
    rest: "",
    err: "",
    root: instance.root,
    model: modelFor(instance.root, seat, instance.config),
    // The output style the process was handed, at its start or since (setStyle); null for none.
    style,
    clock,
    startedAt: now,
    gate,
    held,
    changed,
    wrote,
    // What a turn writes on its way is held back while it runs and is not a row: a progress note,
    // and a text a call follows in the same turn. The turn's words are the message; what was held
    // is written at the turn's end and only when the turn said none, and a
    // turn that ends in `<noop/>` has chosen to say nothing, so what it held is dropped. Nothing
    // held appears and then goes, and nothing held counts as said until it is written. `spoken` is
    // whether the turn said words; `earlier` how many of the withheld came before the User's last
    // line joined the turn, which they are no answer to.
    withheld: [],
    earlier: 0,
    spoken: false,
    // A text is not known to be followed by a call when it arrives, since each block is a frame
    // of its own: it waits in `pending` until a call comes, which holds it, or until the turn
    // ends, which says it as the turn's last words. The first text after a message joined the
    // turn is said at once: it answers what joined, and `fresh` says one is due.
    pending: [],
    fresh: false,
    // The Leader's: nothing is held, a text is said the moment it comes, and a progress note is
    // written as it comes, not counted as the turn's words, so a turn whose only words were a
    // note before its calls still leaves its User line unanswered.
    live,
    // `given` is the spoken summary a call passed beside its text (sayFor); a text carries its own
    // at its end (spokenOf). A text that is nothing but a spoken summary shows what it says, so no
    // row is a spoken summary with no words to read.
    say(text, given = null) {
      const noop = text.trim() === NOOP;
      const spoken = given ?? spokenOf(text).spoken;
      const words = wordsOf(text).trim() === "" && spoken !== null ? spoken : wordsOf(text);
      record.said += 1;
      if (words.trim() !== "") {
        record.worded += 1;
        record.shown += 1;
        record.spoken = true;
        if (spoken !== null) {
          record.voiced += 1;
        }
      } else if (noop) {
        record.lay("noop");
      }
      said(noop ? { text, noop: true } : { text: words, ...(spoken === null ? {} : { spoken }) });
    },
    // `ending` is how the held group ends: "end" at the turn's end, "noop" at a `<noop/>`, "join"
    // when a User line joins the turn. What was held stays held across a join, since what the run
    // says next answers the User.
    lay(ending = "end") {
      if (ending === "end") {
        const pending = record.pending;
        record.pending = [];
        for (const text of pending) {
          record.say(text);
        }
      }
      if (ending === "join") {
        record.earlier = record.withheld.length;
        return;
      }
      const held = record.withheld;
      const earlier = record.earlier;
      record.withheld = [];
      record.earlier = 0;
      if (ending === "end" && !record.spoken) {
        record.write(held.slice(0, earlier), false);
        record.write(held.slice(earlier));
      }
      record.spoken = false;
    },
    // Writes held words as rows, each `{ text }`, or `{ text, summary: true }` for a progress
    // note: its text is the server's short summary of what the model wrote, and its row says so.
    // Those held before the User's last line joined the turn are not an answer to it, and are not
    // counted as words said after it.
    write(held, worded = true) {
      for (const { text, summary } of held) {
        record.said += 1;
        if (worded) {
          record.worded += 1;
        }
        said(summary === true ? { text: wordsOf(text), summary: true } : { text: wordsOf(text) });
      }
    },
    // The typing hold: its settings, read at every drain; when a key last went into this seat's
    // box on the page; since when a turn waits for it, and the timer that looks again. When the
    // User's last line reached the seat, and since when what it says is kept back (speaking).
    typing,
    // Whether Speech is on, read as each turn is composed: its frames then say so (queueFrame).
    speechOn,
    typedAt: null,
    heldSince: null,
    holdTimer: null,
    lineAt: null,
    quietSince: null,
    // The `tell_user` calls kept back while the User types, each `{ text, spoken }`, and the timer
    // that shows them once the typing stops with no line (watchKept).
    kept: [],
    keptTimer: null,
    shownKept,
    // Rows for what was kept, written as the call would have written them, but never counted as
    // the words of the turn under way: they were said in another.
    show(text, spoken) {
      said(spoken === null ? { text } : { text, spoken });
    },
    // What the lifecycle knows about this process: when it last wrote its desk, what the turn it
    // is on asks of it and since when (an ask is an event that wants a stop for a reason; any
    // later turn is a reprieve and clears it), what it is ending as, when it last turned, what
    // it was told, and what it is at on the turn it is on — the call it has out, by id, and the
    // words its panel says for it.
    deskWrittenAt: null,
    askedAt: null,
    askedWhy: null,
    // How long a close may wait for its desk, in ms from the turn that read it; null for none.
    closeDeadline: null,
    turnBegan: null,
    ending: null,
    // Whether `end` was asked to take this process down: one that goes without it went on its own.
    endAsked: false,
    // Whether the session asked for that itself (stop_session, restart_session): the turn it asked
    // in is its last, and one taken down before it answered has not failed.
    endedItself: false,
    // Whether this seat has ever answered a turn, carried from a predecessor across a restart
    // the way the queue is. It is what tells a hire that never worked from a seat that stopped
    // working later: the first turn after a hire is the test of the hire.
    spoke,
    // What the service said when the turn that ends this seat died. Kept because the process is
    // gone by the time anybody is told, and its stderr says nothing about a turn.
    diedOf: null,
    // Whether the run of dead turns this seat is in has been told; cleared by an answered turn.
    deathTold: false,
    doing: null,
    lastCall: null,
    // The try Claude Code is on, `{ attempt, of }`, while it tries a failed request again and no
    // frame has shown the turn moving since, else null; `doing` as it was before the first of
    // those tries, for when it moves again.
    retry: null,
    beforeRetry: null,
    // The calls the running turn has made, each with when it was made: what a turn the service
    // cut had already done, for the row that says so.
    calls: [],
    // How many texts the running turn has said so far: a turn that said none is silent.
    said: 0,
    // How many texts with words in them the running turn has said since the User's last line went
    // into it: a `<noop/>` alone is said, but its words are none.
    worded: 0,
    // When the User's line was told that the turn just ended put no words on the panel for, in ms;
    // null for any other turn. Set at the turn's result, read by whoever `turned` calls.
    unanswered: null,
    // What the running turn put on the panel, for the checks at its result, whatever joined it:
    // how many rows with words it said, how many of them carried a spoken summary, and the text of
    // each progress note the Leader's panel showed — Claude's service's short summary of words the
    // seat wrote before a call, which reached no client whole.
    shown: 0,
    voiced: 0,
    summaries: [],
    // Set at the turn's result beside `unanswered`, read by whoever `turned` calls: the summaries
    // of the turn just ended, [] for a turn with none; and, for a turn with Speech on that put words
    // on the panel and said none of them aloud, when it began, in ms; null for any other turn.
    summarized: [],
    unspoken: null,
    // The calls of the turn that are out: ids of top-level tool_use blocks not yet back.
    open: new Set(),
    // What each of those calls was given, by id, for the word a block says of the call.
    inputs: new Map(),
    // The `system/init` frames seen, and what last joined a turn under way, until the next write.
    inits: 0,
    joinedLast: null,
    idleSince: now,
    idleTold: 0,
    // The idle clock as it stood when the Leader was last told every Worker was idle; null before.
    allIdleMark: null,
    context: null,
    // The highest context size this session has been told it passed; null until the first one.
    contextTold: null,
    interrupting: null,
    passedClosedGate: new Set(),
    // What the process left running, being ended: set when it closes, awaited by `end`.
    leftovers: null,
    // The subagents the process started, by the id a call of theirs is asked with: the type and
    // the description the session gave its Agent call. Kept for the life of the process.
    agents: new Map(),
    // The control requests written to the process and not yet answered, by request id: each
    // resolves with the `response` of its control_response, or null once the process is gone.
    controls: new Map(),
  };
  processes.set(seat, record);

  child.stdout.on("data", (chunk) => {
    record.rest = frames(String(chunk), record.rest, (frame) => {
      if (frame.type === "control_request" && frame.request?.subtype === "can_use_tool") {
        permission(child, frame, asked, record.agents);
        return;
      }
      // The answer to a control request this server wrote: `{ subtype, request_id, response, error }`
      // (measured on 2.1.322), the request's id inside it.
      if (frame.type === "control_response" && record.controls.has(frame.response?.request_id)) {
        const settled = record.controls.get(frame.response.request_id);
        record.controls.delete(frame.response.request_id);
        settled(frame.response);
        return;
      }
      // A subagent starting: its task id is the agent id its calls are asked with (read from the
      // 2.1.280 binary, where a subagent's task is made with its agent id as the task's own).
      if (frame.type === "system" && frame.subtype === "task_started" && typeof frame.task_id === "string") {
        record.agents.set(frame.task_id, { type: frame.subagent_type, description: frame.description });
        return;
      }
      if (frame.type === "rate_limit_event") {
        sawQuota(seat, record.model, frame.rate_limit_info);
        return;
      }
      // Auto mode's classifier refused a call (measured on 2.1.285): this frame comes before the
      // call's own error result, and its reason is a category in brackets, `[Credential
      // Exploration]`. A rule's refusal is the same frame with another reason type, and not this.
      if (frame.type === "system" && frame.subtype === "permission_denied" && frame.decision_reason_type === "classifier") {
        blocked({ tool: frame.tool_name, input: record.inputs.get(frame.tool_use_id), category: categoryOf(frame.decision_reason) });
        return;
      }
      // Every turn opens with one `system/init`, whoever began it (measured on 2.1.280). One that
      // finds no turn open, other than the process's first, is a turn the run began itself.
      if (frame.type === "system" && frame.subtype === "init") {
        record.inits += 1;
        if (record.inits > 1 && record.turn === null) {
          selfStarted(record);
        }
      }
      // Claude Code trying a failed request again by itself: one system/api_retry frame before
      // each try, `{ attempt, max_retries, retry_delay_ms, error_status, error }` (measured on
      // 2.1.322 for 500, 529, a dropped connection and a timeout: up to 10 tries over about three
      // minutes; a 403 is not tried again). The next assistant or user frame is the turn moving.
      // A try with no turn open belongs to a turn the seat was freed from (an interrupt nobody
      // heard), and says nothing about the next one.
      if (frame.type === "system" && frame.subtype === "api_retry") {
        if (record.turn !== null) {
          record.retry = { attempt: frame.attempt, of: frame.max_retries };
          retrying(record.retry);
        }
        return;
      }
      if (record.retry !== null && (frame.type === "assistant" || frame.type === "user")) {
        record.retry = null;
        retrying(null);
      }
      // What the process says and does: one assistant frame per content block, a text, a progress
      // note or a tool call; a frame under a parent call is a subagent's own and is not this
      // process's doing. Whether a note or a text is a row, and so words the turn said, is
      // `lay`'s. The result of a call comes back as the user's turn of the protocol, and what is
      // read off it is that the call is back, whether it failed and, then, the first line of what
      // it said.
      if (frame.type === "assistant") {
        if ((frame.parent_tool_use_id ?? null) === null) {
          // Every request's frames carry its usage as the turn runs (measured on 2.1.280), so the
          // context is known at each request and not only at the turn's result. A turn the service
          // refused says a request of none, which is not a size.
          const context = inputOf(frame.message?.usage);
          if (context !== null && context > 0 && context !== record.context) {
            record.context = context;
            measured(record);
          }
          const notes = notesOf(frame);
          for (const block of blocksOf(frame)) {
            if (notes.has(block)) {
              const note = { text: block.thinking.trim(), summary: true };
              if (record.live) {
                record.write([note], false);
                record.shown += 1;
                record.summaries.push(note.text);
              } else {
                record.withheld.push(note);
              }
            } else if (block.type === "tool_use") {
              record.withheld.push(...record.pending.filter((text) => wordsOf(text).trim() !== "").map((text) => ({ text })));
              record.pending = [];
              record.open.add(block.id);
              record.inputs.set(block.id, block.input);
              record.calls.push({ name: block.name, input: block.input, at: record.clock() });
              called({ id: block.id, name: block.name, input: block.input });
              drain(record);
            } else if (block.type === "server_tool_use" && block.name === "advisor") {
              // The advisor is a tool the service runs inside the same request: a frame of its
              // own when it is called, and another, with an `advisor_tool_result` block, when its
              // answer is back (measured on 2.1.329, about 38 s apart). It is called and returned
              // like any call, so the panel says what the seat is waiting on. It is not an open
              // call: nothing asks the model again when it is back, so a line written meanwhile
              // would not be read in this turn (`joined`).
              record.withheld.push(...record.pending.filter((text) => wordsOf(text).trim() !== "").map((text) => ({ text })));
              record.pending = [];
              called({ id: block.id, name: block.name, input: block.input });
            } else if (block.type === "advisor_tool_result") {
              // A failed consultation is the same block with an error in it: `{ type:
              // "advisor_tool_result_error", error_code }` (Claude Code 2.1.329's own reading).
              if (block.content?.type === "advisor_tool_result_error") {
                failed({ id: block.tool_use_id, why: String(block.content.error_code ?? "unknown") });
              }
              returned({ id: block.tool_use_id });
            } else if (block.type === "text" && typeof block.text === "string" && block.text.trim() !== "") {
              if (record.live || (wordsOf(block.text).trim() !== "" && record.fresh)) {
                record.fresh = false;
                record.say(block.text);
              } else {
                record.pending.push(block.text);
              }
            }
          }
        }
        return;
      }
      if (frame.type === "user") {
        for (const block of blocksOf(frame)) {
          if (block.type === "tool_result") {
            record.open.delete(block.tool_use_id);
            record.inputs.delete(block.tool_use_id);
            // failed before returned: the failed row is one of the call's, and returned is what
            // lets the call go.
            if (block.is_error === true) {
              failed({ id: block.tool_use_id, why: firstLineOf(block.content) });
            }
            returned({ id: block.tool_use_id });
          }
        }
        return;
      }
      if (frame.type === "result" && record.turn !== null) {
        const turn = record.turn;
        record.lay();
        const said_ = record.said;
        // What the turn came to, read before anything is reset. A turn the page stopped is the
        // seat's own ending and not a failure of the service's, so it is not a death here.
        const answer = answerIn(frame, said_);
        const dead = answer.failed && record.interrupting === null;
        if (dead && record.ending === null) {
          // A seat that has worked lives through a cut turn, and keeps what the turn was given and
          // what its calls returned (measured on 2.1.322: the next turn answers it): the panel can
          // say what was done and that the next line gets the reply. One that never answered, and
          // one asked to close, whose dead turn completes the close, are ended below (`stopped`),
          // and what they were given is gone with them.
          const closing = !record.child.stdin.writableEnded && closedBy(record, dead);
          answer.cut = { calls: record.calls, of: turn.turns.map(({ frame }) => ({ kind: frame.kind, from: frame.from, event: frame.event?.type ?? null })), stopped: !record.spoke || closing };
        }
        record.calls = [];
        record.retry = null;
        record.beforeRetry = null;
        record.unanswered = unansweredIn(turn, answer, record);
        record.summarized = summarizedIn(turn, answer, record);
        record.unspoken = unspokenIn(turn, answer, record);
        record.turn = null;
        record.said = 0;
        record.worded = 0;
        record.shown = 0;
        record.voiced = 0;
        record.summaries = [];
        record.open.clear();
        record.inputs.clear();
        if (!dead) {
          // A turn that died at the service is not a turn taken. The idle clock is the only one
          // that would ever notice a seat which can no longer work, so a death must not refresh
          // it: a seat whose turns all die drifts to the idle ending instead of sitting for ever.
          record.idleSince = clock();
          record.idleTold = 0;
        }
        if (!answer.failed) {
          record.spoke = true;
          record.deathTold = false;
        }
        const context = contextOf(frame.usage);
        if (context !== null) {
          record.context = context;
        }
        changed(record);
        if (record.interrupting !== null) {
          // The turn was interrupted from here; this is its ending, not an answer.
          turn.resolve({ interrupted: true, text: "interrupted" });
          record.interrupting();
          return;
        }
        if (dead) {
          // The service's own words, verbatim: the one time this happened they named the fix,
          // and nothing worked out here could have.
          log("died", seat, null, answer.text);
        }
        turn.resolve(answer);
        if (dead && !record.spoke) {
          // A seat that has never answered and whose turn died cannot work, and cannot ask to
          // stop either: the stop a session asks for wants a desk written since its turn began,
          // and a seat whose every turn dies has never had a turn it could write one in.
          record.ending = "first-turn-failed";
          record.diedOf = answer.text;
          end(seat);
          return;
        }
        // A process somebody is already ending (stdin closed) is not completing a close: its last
        // turn may come back failed on the way out, and that is not the close's doing.
        if (record.ending === null && !record.child.stdin.writableEnded && closedBy(record, dead)) {
          record.ending = closedAs(record.askedWhy);
          end(seat, TURN_PATIENCE);
          // What waits is not written now, and the log says so; a restart carries it.
          drain(record);
          return;
        }
        if (dead && !record.deathTold) {
          // A seat that has worked may be over a failure that passes, so it lives, and whoever
          // started it is told once for a run of deaths: the next answered turn ends the run.
          record.deathTold = true;
          died({ text: answer.text });
        }
        turned(record);
        drain(record);
      } else if (frame.type === "result") {
        // A result with no turn open and no init before it. Not expected; said, and nothing else.
        log("unpaired", seat, null, "a result with no turn open");
        const context = contextOf(frame.usage);
        if (context !== null) {
          record.context = context;
        }
      }
    });
  });
  child.stderr.on("data", (chunk) => {
    record.err += chunk;
  });
  child.stdin.on("error", () => {});

  let closed = false;
  const gone = (why, exit) => {
    if (closed) {
      return;
    }
    closed = true;
    clearTimeout(record.holdTimer);
    record.holdTimer = null;
    // What was kept back while the User typed is shown now: the rows need no process. Nobody is
    // left to be told it is there; a User line that came first dropped it, and nothing shows.
    showKept(record, { told: false });
    processes.delete(seat);
    revoke(secret);
    // A turn that ends with the process has no result to lay its held notes at.
    record.lay();
    // A process ending to restart hands the turns it had not got to on to its successor, which
    // whoever started this one spawns; any other ending answers them ended, and unread, since no
    // turn ever held them. The turn that was running is answered ended either way: its process is
    // gone, and what it said on stderr, if anything, goes with the answer — unless the session
    // ended itself in it: then it is answered `left`, which no panel draws as a failure.
    const running = record.turn;
    const carried = record.ending === "restart" ? record.queue : [];
    const left = [record.turn, ...(record.ending === "restart" ? [] : record.queue)].filter((turn) => turn !== null);
    record.turn = null;
    record.queue = [];
    if (record.interrupting !== null) {
      record.interrupting();
    }
    for (const settled of record.controls.values()) {
      settled(null);
    }
    record.controls.clear();
    for (const turn of left) {
      turn.resolve(turn !== running ? unread(seat, turn, why) : record.endedItself ? { left: true, text: why } : { ended: true, text: why, err: record.err.trim() });
    }
    // `context` is what the last result frame of this process measured, carried out with it: the
    // record goes when the process does, and the restart row is written after that.
    // `own`: nobody ended it — no ending of its own, and `end` never asked; it crashed or was
    // killed from outside.
    ended({ seat, role, ending: record.ending, own: record.ending === null && record.endAsked !== true, exit, carried, why, context: record.context, spoke: record.spoke });
  };

  // The command was there when it was resolved, a moment ago; gone between that and the spawn is
  // said with what brings it back, the same way it is said before the spawn.
  child.on("error", (error) => {
    takeBack(handed);
    gone(error.code === "ENOENT" ? `${error.path} is not there any more: run ${path.join(instance.root, "bin", "ovai")} start, which fetches it` : error.message, error.code ?? error.message);
  });
  child.on("close", (code, signal) => {
    takeBack(handed);
    // What the session started and did not end goes with it, whatever ended the session: listed
    // before anybody is told the seat is free, so a successor is never in the list, and awaited
    // by `end`, so a server that is parking is still there to take it down.
    record.leftovers = endLeftovers(instance.root, seat).then((found) => {
      if (found.length > 0) {
        log("leftovers", seat, null, `ended ${found.map(({ pid, command }) => `${command} (pid ${pid})`).join("; ")}`);
      }
    });
    gone(
      record.ending === "restart"
        ? `${seat} restarted`
        : record.diedOf !== null
          ? record.diedOf
          : record.err.trim() === ""
            ? `${seat} ended before answering`
            : record.err.trim(),
      signal ?? `exit ${code}`,
    );
  });

  // The seat's own rules, written ahead of its first turn: an apply written right before the first
  // message holds from the first call (measured on 2.1.352).
  if (rules.length > 0) {
    setRules(seat, rules);
  }
  drain(record);
  return { seat, role, pid: child.pid };
}

// Everything waiting goes in as one turn, and only when no turn is running: a queue frame, the
// envelope around every frame waiting, one or more, in arrival order and nothing else, so a seat
// that was busy reads all of what came while it was, at once, and decides for itself. The gate
// is read at the write, for every frame waiting, so a frame queued behind a turn before a window
// closed is held when its turn comes and not written into the closed window; what the gate holds
// leaves the queue in order, each turn keeping its arrival, and what it passes goes in.
//
// Every call with something waiting says in the log what it did with it — wrote, or why not —
// so a seat that stays busy reads there as what it is: one turn open since when, with what
// behind it. Nothing is said when nothing is waiting.
function drain(record) {
  if (record.queue.length === 0) {
    return;
  }
  // A process on its way out takes no new turn: what is queued waits for the successor, or is
  // answered ended when the process closes.
  if (record.turn !== null) {
    if (joined(record)) {
      return;
    }
    log("unwritten", record.seat, null, `turn open since ${new Date(record.turnBegan).toISOString()}, ${record.queue.length} waiting`);
    return;
  }
  if (record.ending !== null) {
    log("unwritten", record.seat, null, `ending=${record.ending}, ${record.queue.length} waiting`);
    return;
  }
  if (typingHolds(record)) {
    return;
  }
  const held = [];
  const passing = [];
  for (const turn of record.queue) {
    const holding = record.gate(turn.frame);
    if (holding === null) {
      passing.push(turn);
    } else {
      held.push({ turn, holding });
    }
  }
  record.queue = [];
  if (held.length > 0) {
    record.held(held);
  }
  if (passing.length === 0) {
    return;
  }
  record.turn = queueOf(passing, record.speechOn());
  record.turnBegan = record.clock();
  // A turn starts with nothing held: whatever a run freed by an interrupt went on to say is that
  // run's, laid before this turn's counts start, so its words neither decide this turn's notes nor
  // count as this turn's answer.
  record.lay();
  record.said = 0;
  record.worded = 0;
  record.shown = 0;
  record.voiced = 0;
  record.summaries = [];
  record.fresh = false;
  // What this turn asks of the seat, if it is an ask; a turn that asks nothing is a reprieve, the
  // ask before it is over and the seat is not ended for it. A turn that says nothing either way —
  // an advisory the server delivered — leaves a pending ask exactly as it found it, so the
  // server's own advisory cannot cancel the server's own ending.
  takeAsk(record, record.turn.ask, record.turnBegan);
  writeFrame(record, record.turn.frame);
  record.joinedLast = null;
  log("wrote", record.seat, null, `${describe(record.turn)}, ${record.queue.length} waiting${released(record, passing)}`);
  record.turn.written();
  record.wrote(passing.map((turn) => turn.frame));
  record.changed(record);
}

// The User's words do not wait for the turn to end: while a call of the turn is out, the run is
// sure to ask the model again once it is back, and a line written now goes in with that ask. With
// no call out there may be no ask left in the turn, and a line written then is not read in it —
// the run ends the turn without it and starts a turn of its own for it (measured on Claude Code
// 2.1.280), one the server did not open and whose `result` it would not pair with anything. So an
// open call is what makes the write correct, not only quick: without one the frame waits for the
// next call, or for the turn's end. A message the Leader sent urgent goes in the same way. The
// queue goes in up to and including its last frame that joins, in arrival order, as one queue
// frame; the turn grows by it and its one `result` answers them all. A queue with no such frame
// in it waits for the turn's end, as ever. A close never joins: it is read at the start of a turn
// of its own, so a seat is never asked to close in the middle of a step, and whatever arrived
// after it waits with it. Answers whether it wrote.
function joined(record) {
  if (record.open.size === 0 || record.ending !== null || record.interrupting !== null) {
    return false;
  }
  const closing = record.queue.findIndex((turn) => isClosing(turn.ask));
  const last = (closing === -1 ? record.queue : record.queue.slice(0, closing)).findLastIndex((turn) => joins(turn.frame));
  const held = [];
  const passing = [];
  for (const turn of record.queue.slice(0, last + 1)) {
    const holding = record.gate(turn.frame);
    if (holding === null) {
      passing.push(turn);
    } else {
      held.push({ turn, holding });
    }
  }
  if (passing.length === 0) {
    return false;
  }
  record.queue = record.queue.slice(last + 1);
  if (held.length > 0) {
    record.held(held);
  }
  const joining = queueOf(passing, record.speechOn());
  record.turn.turns.push(...passing);
  record.turn.speak ||= joining.speak;
  if (passing.some((turn) => turn.frame.kind === "user")) {
    record.lay("join");
    record.worded = 0;
  }
  record.fresh = true;
  record.turn.order ??= joining.order;
  record.turn.last = joining.last;
  record.joinedLast = { ...joining, at: record.clock() };
  takeAsk(record, joining.ask, record.clock());
  writeFrame(record, joining.frame);
  log("wrote", record.seat, null, `${describe(joining)} into the turn open since ${new Date(record.turnBegan).toISOString()}, ${record.queue.length} waiting${released(record, passing)}`);
  joining.written();
  record.wrote(passing.map((turn) => turn.frame));
  record.changed(record);
  return true;
}

// What joins a turn under way: the User's words, and a message the Leader sent urgent.
function joins(frame) {
  return frame.kind === "user" || frame.urgent === true;
}

// The User typing on this seat's panel holds a turn with none of the User's words in it: while a
// key went into the box within the last `quiet` seconds, and for no more than `cap` seconds in
// all, what waits is not written, so what the User is about to send goes in with it rather than
// behind a turn the seat set off on meanwhile. Only a turn about to begin is held — a run is not
// paused between its own calls — and a User frame is never held: it takes the queue in with it.
// A `quiet` or `cap` of 0 turns the hold off. A timer looks again when the quiet or the cap runs
// out; every keystroke that comes meanwhile moves the quiet on and never the cap. Answers whether
// it held.
function typingHolds(record) {
  const { quiet, cap } = record.typing();
  if (quiet <= 0 || cap <= 0 || record.typedAt === null || record.queue.some((turn) => turn.frame.kind === "user")) {
    return false;
  }
  const now = record.clock();
  const quietEnds = record.typedAt + quiet * 1000;
  const capEnds = (record.heldSince ?? now) + cap * 1000;
  if (now >= quietEnds || now >= capEnds) {
    return false;
  }
  if (record.heldSince === null) {
    record.heldSince = now;
    log("held", record.seat, null, `typing, ${record.queue.length} waiting`);
  }
  clearTimeout(record.holdTimer);
  record.holdTimer = setTimeout(() => {
    record.holdTimer = null;
    drain(record);
  }, Math.min(quietEnds, capEnds) - now);
  return true;
}

// A hold is over once what waited is written: its timer goes, and the `wrote` row says for how
// long it held and what ended it — the quiet, the cap, or the User's own line. Answers that, or
// nothing when there was no hold.
function released(record, written) {
  clearTimeout(record.holdTimer);
  record.holdTimer = null;
  if (record.heldSince === null) {
    return "";
  }
  const now = record.clock();
  const held = ((now - record.heldSince) / 1000).toFixed(1);
  const ended = written.some((turn) => turn.frame.kind === "user") ? "user" : now - record.heldSince >= record.typing().cap * 1000 ? "cap" : "quiet";
  record.heldSince = null;
  return `, after typing held ${held}s (${ended})`;
}

// A turn the run began itself — for a line that reached it after the last ask of the turn it was
// written into (measured on 2.1.280). The seat is busy with it like any other: a turn owned by
// nobody, which what waits stays behind and a User frame may join, and whose result answers only
// what joined it. What joined the turn before it was answered by that turn and is not answered
// again: for the User's frames the answer draws only the ending row, and the words this turn says
// reach the panel as it says them. The log names them.
// A known gap, unmeasured: a turn the server writes right after a result while the run is already
// beginning one of its own. Its init then finds the server's turn open, the run's result answers
// it, and the result after that finds no turn and is logged as unpaired.
function selfStarted(record) {
  const after = record.joinedLast === null ? "nothing joined" : `after ${describe(record.joinedLast)} joined at ${new Date(record.joinedLast.at).toISOString()}`;
  log("self-started", record.seat, null, `a turn the run began itself, ${after}`);
  const turns = [];
  record.turn = {
    frame: null,
    turns,
    order: null,
    last: null,
    ask: undefined,
    at: record.clock(),
    self: true,
    resolve: (reply) => turns.forEach((turn) => turn.resolve(reply)),
    written: () => turns.forEach((turn) => turn.written()),
  };
  record.turnBegan = record.clock();
  record.changed(record);
}

// A close is the server ending a seat on somebody's word: the ask `close:<why>`, why being stop,
// restart, idle, quota or park. The seat writes its desk in the turn that reads it, and the close
// completes when that turn is over (`closedBy`). One that holds is not taken back by a message or
// the User's line after it — only another close replaces it; a close for idling is a reprieve like
// any other ask, since a word to an idle seat is exactly what it was waiting for.
export function isClosing(ask) {
  return typeof ask === "string" && ask.startsWith("close:");
}

function holds(ask) {
  return isClosing(ask) && ask !== "close:idle";
}

// The ending a close comes to: the reason it was asked for.
export function closedAs(ask) {
  return ask.slice("close:".length);
}

// What a turn asks is taken as the seat's ask, unless the turn asks nothing either way or a close
// that holds is pending and this is not a close.
function takeAsk(record, ask, at) {
  if (ask === undefined || (holds(record.askedWhy) && !isClosing(ask))) {
    return;
  }
  record.askedWhy = ask;
  record.askedAt = ask === null ? null : at;
}

// A close completes at the end of the turn that read it, or of any later turn, once the desk was
// written since it was asked — never at the write itself, so everything the seat does after its
// desk in that turn is done before it goes. A turn that died completes it too, the desk as it is:
// a seat whose turns die has no turn left to write one in.
function closedBy(record, dead) {
  return isClosing(record.askedWhy) && (dead || (record.deskWrittenAt !== null && record.deskWrittenAt >= record.askedAt));
}

// The frame writer: a frame goes to the process as one stream-json user line.
function writeFrame(record, frame) {
  record.child.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content: frame.text } })}\n`);
}

// The waiting turns as the one turn they go in as: the queue frame around their frames, in the
// order they arrived, with when each arrived — answered as one: every turn in it resolves with
// the same reply and is told written at the same write, and the whole is numbered by the first
// and the last to arrive. What it asks of the seat is what the last frame to arrive that speaks to
// an ask asks: a frame of the User's, a message and an event that asks something all speak, so an
// ask with any of those after it is over and that turn is a reprieve. An event that asks nothing
// speaks to no ask — it is the server talking to a seat it may already be waiting on — and a queue
// of nothing else says nothing either way: `undefined`, which is not `null`.
// A close that holds is the exception: it is what the turn asks whatever came after it.
function queueOf(turns, speak = false) {
  const speaking = turns.filter((turn) => turn.ask !== null || turn.frame.kind !== "server-event").at(-1);
  const holding = turns.filter((turn) => holds(turn.ask)).at(-1);
  return {
    frame: queueFrame(turns.map((turn) => ({ frame: turn.frame, at: turn.at })), { speak }),
    // Whether its frames went in marked speak="true", with Speech on (unspokenIn).
    speak: speak === true,
    turns,
    order: turns[0].order,
    last: turns.at(-1).order,
    ask: holding !== undefined ? holding.ask : speaking === undefined ? undefined : speaking.ask,
    at: turns[0].at,
    resolve: (reply) => turns.forEach((turn) => turn.resolve(reply)),
    written: () => turns.forEach((turn) => turn.written()),
  };
}

// A frame as the log names it: `message from Noah`, `user`, `closing event`.
function named(frame) {
  return frame.kind === "message" ? `message from ${frame.from}` : frame.kind === "peer" ? `peer message from ${frame.from}` : frame.kind === "server-event" ? `${frame.event.type} event` : frame.kind;
}

// The reply of a frame whose session ended before it was written: said in the log, and carrying
// what the frame was (`of`) so the row on the panel can name it. Also used by lifecycle.mjs for the
// turns that were carried to a successor that never started.
export function unread(seat, turn, text) {
  log("unread", seat, null, `${named(turn.frame)} #${turn.order}`);
  return { ended: true, unread: true, text, of: { kind: turn.frame.kind, from: turn.frame.from, event: turn.frame.event?.type ?? null } };
}

// A turn in the log: `queue x1 (#12: user)`, or `queue x3 (#12..#14: message, user, idle event)`.
function describe(turn) {
  if (turn.turns.length === 0) {
    return "a turn the run began itself";
  }
  const kinds = turn.turns.map((one) => (one.frame.kind === "server-event" ? `${one.frame.event.type} event` : one.frame.kind)).join(", ");
  const numbers = turn.turns.length === 1 ? `#${turn.order}` : `#${turn.order}..#${turn.last}`;
  return `queue x${turn.turns.length} (${numbers}: ${kinds})`;
}

// Cancel the turn a seat is on, and wait — up to `patience` — for the run to say the turn is over.
// With or without that word the turn is answered `interrupted` and the seat is free for the next
// frame; the queue is drained again unless the caller is about to put something in front of it.
// False when no turn was running.
export async function interrupt(seat, { patience = INTERRUPT_PATIENCE, thenDrain = true } = {}) {
  const record = processes.get(seat);
  if (record === undefined || record.turn === null || record.interrupting !== null) {
    return false;
  }
  const turn = record.turn;
  let acknowledged;
  const said = new Promise((resolve) => {
    acknowledged = resolve;
  });
  record.interrupting = acknowledged;
  record.child.stdin.write(
    `${JSON.stringify({ type: "control_request", request_id: `interrupt-${Date.now()}`, request: { subtype: "interrupt" } })}\n`,
  );
  log("interrupt", seat, null, `written, turn ${describe(turn)}`);
  const written = Date.now();
  let waited = null;
  let heard = false;
  await Promise.race([said.then(() => { heard = true; }), new Promise((resolve) => { waited = setTimeout(resolve, patience); })]);
  clearTimeout(waited);
  record.interrupting = null;
  // Said either way: a run that did not stop is the one the next frame goes into, and the log is
  // the only place that shows.
  log("interrupt", seat, null, heard ? `result in ${Date.now() - written} ms` : `no result after ${patience} ms — seat freed`);
  if (record.turn === turn) {
    record.lay();
    record.turn = null;
    record.calls = [];
    record.retry = null;
    record.beforeRetry = null;
    turn.resolve({ interrupted: true, text: "interrupted" });
    record.changed(record);
  }
  record.idleSince = record.clock();
  if (thenDrain) {
    drain(record);
  }
  return true;
}

// What waits for a seat, in the order it goes in — all of it at once, as it arrived: each frame's
// kind, who it is from when it is a message, its event type when it is one, and when it was
// told. Empty when nothing waits. For saying, after a stop, what the seat is about to be busy
// with.
export function waiting(seat) {
  const queue = processes.get(seat)?.queue ?? [];
  return queue.map((turn) => ({ kind: turn.frame.kind, from: turn.frame.from, event: turn.frame.event?.type ?? null, at: turn.at }));
}

// Write whatever is next for a seat, if nothing is running: for after an interrupt that was told
// not to.
export function resume(seat) {
  const record = processes.get(seat);
  if (record !== undefined) {
    drain(record);
  }
}

// Every frame told to any seat is numbered as it arrives, so what is held and brought back later
// comes back in the order it was told, whichever seat it was told to.
let arrivals = 0;

export function arrival() {
  arrivals += 1;
  return arrivals;
}

// A turn the server puts in a seat's queue on its own account, with nobody waiting on the answer:
// what a successor is born holding, beside the turns its predecessor left. The shape `tell` makes,
// with `answered` beside it for how the turn ended, and the frame numbered like any other so it
// takes its place in arrival order.
export function serverTurn(frame, at) {
  if (!isFrame(frame)) {
    throw new Error("a session is told frames built by frames.mjs, and nothing else");
  }
  let resolve;
  const answered = new Promise((done) => {
    resolve = done;
  });
  return { frame, resolve, ask: null, written: nothing, order: arrival(), at, answered };
}

// A key went into the box on this seat's panel: what the typing hold hangs off, and what keeps
// the seat from talking over the User (speaking). A key after the quiet begins a new stretch of
// typing, whose cap counts again. A seat with no process has nothing to hold.
export function keystroke(seat) {
  const record = processes.get(seat);
  if (record !== undefined) {
    const now = record.clock();
    if (record.typedAt === null || now - record.typedAt >= record.typing().quiet * 1000) {
      record.quietSince = null;
    }
    record.typedAt = now;
  }
}

// The seat does not talk over the User: while the User types or dictates on its panel — the
// typing hold's own signal, a key within the last `quiet` seconds and no line of the User's since
// it — what it says to the User by a call reaches nobody, for no more than `cap` seconds from the
// first call kept back. A key after the quiet, or the User's line, begins the count again; a
// `quiet` or `cap` of 0 turns it off. The turn goes on: nothing is paused. Answers whether to keep
// this call back, and logs each one kept.
export function speaking(seat) {
  const record = processes.get(seat);
  if (record === undefined) {
    return false;
  }
  if (keptUntil(record) === null) {
    return false;
  }
  record.quietSince ??= record.clock();
  log("withheld", record.seat, null, "tell_user, typing");
  return true;
}

// Until when what the seat says by a call is kept back: the quiet after the last key, or the cap
// from the first call kept, whichever ends first. Null when nothing keeps it back now.
function keptUntil(record) {
  const { quiet, cap } = record.typing();
  const now = record.clock();
  if (quiet <= 0 || cap <= 0 || record.typedAt === null || (record.lineAt !== null && record.lineAt >= record.typedAt)) {
    return null;
  }
  const ends = Math.min(record.typedAt + quiet * 1000, (record.quietSince ?? now) + cap * 1000);
  return now >= ends ? null : ends;
}

// Looks again when the keeping would end: a key meanwhile moves the quiet on and the timer with it;
// with the quiet or the cap run out and no line come, what was kept is shown.
function watchKept(record) {
  clearTimeout(record.keptTimer);
  const ends = keptUntil(record);
  if (ends === null) {
    showKept(record);
    return;
  }
  record.keptTimer = setTimeout(() => {
    record.keptTimer = null;
    watchKept(record);
  }, ends - record.clock());
}

// What was kept back goes on the panel as it was sent, in order, and the seat is told it is there
// (`shown`), once for all of it — unless its process has ended (`told: false`). A User line
// dropped it before this could: nothing to show then.
function showKept(record, { told = true } = {}) {
  clearTimeout(record.keptTimer);
  record.keptTimer = null;
  const kept = record.kept;
  record.kept = [];
  if (kept.length === 0) {
    return;
  }
  for (const { text, spoken } of kept) {
    record.show(text, spoken);
  }
  log("shown", record.seat, null, `${kept.length} tell_user kept back, ${told ? "no line" : "the process ended"}`);
  if (told) {
    record.shownKept(kept.length);
  }
}

// Put one frame on one seat's queue, behind everything waiting: nothing jumps the queue, since
// everything waiting goes in together, in the order it arrived, the moment the seat is free.
//
// Answers at once with whether it was taken: `{ delivered: true, answered }` where `answered`
// resolves when that turn ends — with the reply, or with `ended: true` if the process closed
// before it could answer (`left: true` instead when the session had asked to end in that turn),
// and `unread: true` besides when it closed before the frame was written —
// or `{ refused: "no process" }` when the seat has none, in which case
// nothing is queued. `ask` names what the frame asks of the seat (a stop, for a reason) when it
// is an event that does. `written` is called once, the moment the frame goes to the process —
// after whatever turn is under way, after whatever the gate holds it for — and never when the
// process ends first; a caller that shows the frame as waiting is told here that it is not. A
// frame is accepted by provenance and not by shape: a string that reproduces a frame byte for
// byte is refused.
export function tell(seat, frame, { ask = null, written = nothing } = {}) {
  if (!isFrame(frame)) {
    throw new Error("a session is told frames built by frames.mjs, and nothing else");
  }
  const record = processes.get(seat);
  if (record === undefined) {
    log("dropped", seat, null, `${named(frame)}, no process`);
    return { refused: "no process" };
  }
  if (frame.kind === "user") {
    record.lineAt = record.clock();
    record.quietSince = null;
    record.kept = [];
    clearTimeout(record.keptTimer);
    record.keptTimer = null;
  }
  let order;
  const answered = new Promise((resolve) => {
    const turn = { frame, resolve, ask, written, order: arrival(), at: record.clock() };
    order = turn.order;
    record.queue.push(turn);
  });
  log("queued", seat, null, `${named(frame)} #${order}, ${record.queue.length} waiting`);
  drain(record);
  return { delivered: true, answered };
}

// --------------------------------------------------------------------------------------- ending

const PATIENCE = 2000;

// End a seat's process: close its stdin, which is what ends a run that is between turns, and
// take it down if it is still there once patience has run out. Resolves when the process has
// closed and its secret is gone; false if the seat had no process.
export async function end(seat, patience = PATIENCE) {
  const record = processes.get(seat);
  if (record === undefined) {
    return false;
  }
  const { child } = record;
  const gone = new Promise((resolve) => child.once("close", resolve));
  record.endAsked = true;
  child.stdin.end();
  const made = setTimeout(() => {
    // Claude Code runs tools in shells of its own, and a run that will not go quietly is taken
    // down with everything under it.
    const under = descendants(child.pid);
    child.kill("SIGKILL");
    for (const pid of under) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Already gone.
      }
    }
  }, patience);
  await gone;
  clearTimeout(made);
  await record.leftovers;
  return true;
}

export function endEvery(patience = PATIENCE) {
  return Promise.all(runningSeats().map((seat) => end(seat, patience)));
}
