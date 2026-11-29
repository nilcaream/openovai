// Shared by the test suites: where the repository is, how to install an instance, how to talk
// to a chat server, and the stand-in for Claude Code.
//
// The stand-in matters most. A test that really ran Claude Code would need a subscription,
// would cost money, and would answer differently every time. This one records how it was
// called and answers in the shape measured from the real binary, which is what lets the tests
// check the parts that are ours: the arguments, the environment, the question, and what we do
// with the answer.
//
// It speaks the streaming protocol, because that is what a session is run with: it takes its
// question as a frame on stdin, answers with a result frame on stdout, and — as the real one
// does — waits afterwards rather than exiting, until whoever asked closes stdin. A caller that
// never does is named in the log instead of hanging the suite until somebody kills it.

import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { sessionKey } from "../lib/chat/signin.mjs";
import { configFile } from "../lib/instance.mjs";
import { PAYLOAD } from "../lib/payload.mjs";
import { pins } from "../lib/runtime.mjs";

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Scratch lives inside the repository, where .gitignore already covers it, so a failed run
// leaves its evidence somewhere obvious instead of somewhere shared.
export function scratch(name) {
  return path.join(repo, ".tmp", `${name}-${process.pid}`);
}

// Where every process a suite starts looks for the toolkit's own node and claude: a data directory
// under scratch, laid out by writeStandIn the way lib/runtime.sh lays the real one out. Set on this
// process, so that a launcher run with the environment as it is finds the stand-ins there and
// fetches nothing — a suite that reached the real ~/.local/share would fetch a runtime from the
// network into the person's own data, and one that reached the PATH would run whatever Claude Code
// the machine has.
export const runtimeData = scratch("runtime-data");
process.env.XDG_DATA_HOME = runtimeData;

// A suite started as a run (`ovai run … -- npm test`) carries that run's name, and every session it
// stands in would carry it too: lib/running.mjs would count them as runs, not sessions. The suites
// start their own runs, each with its own name.
delete process.env.OPENOVAI_RUN;

export function remove(...targets) {
  for (const target of targets) {
    if (target !== undefined && target !== "") {
      fs.rmSync(target, { recursive: true, force: true });
    }
  }
}

// What a suite installs from: the repository's payload, copied into scratch with no .git beside it.
// An install from a clean checkout is put on its commit (installStamp), so installing from the
// repository itself would give an instance its lib/VERSION while the tree has changes and a hash
// once it is committed; a copy is on the lib/VERSION the repository carries, whatever state it is in.
// Made on first use, once per process.
let copied = null;

export function source() {
  if (copied === null) {
    copied = scratch("source");
    remove(copied);
    for (const entry of PAYLOAD) {
      fs.cpSync(path.join(repo, entry), path.join(copied, entry), { recursive: true });
    }
    const made = copied;
    process.on("exit", () => remove(made));
  }
  return copied;
}

// An option map becomes a command line. A key with no value is left out, which is how a suite
// asks what happens when an option is missing; `true` is a switch such as --force.
export function optionsToArguments(options) {
  const argv = [];
  for (const [flag, value] of Object.entries(options)) {
    if (value === undefined) {
      continue;
    }
    argv.push(flag);
    if (value !== true) {
      argv.push(String(value));
    }
  }
  return argv;
}

// Install an instance. Returns the finished process, so a suite can ask for the exit status as
// easily as for the output. The environment is optional and is only worth passing when the
// check is about something the installer reads out of it, such as where the runtimes are.
export function install(options, environment) {
  return spawnSync(path.join(repo, "install.sh"), optionsToArguments(options), {
    encoding: "utf8",
    ...(environment === undefined ? {} : { env: environment }),
  });
}

// Install an instance, and fail the suite when that fails. No suite asks GitHub: an instance installed here has the daily look for a newer release turned
// off, and the case that checks the look hands in its own fetch (releases.mjs).
export function installed(options, environment) {
  const done = install(options, environment);
  if (done.status !== 0) {
    throw new Error(`installing failed: ${done.stderr || done.stdout}`);
  }
  const file = configFile(options["--root"]);
  fs.writeFileSync(file, `${JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), update: { check: false } }, null, 2)}\n`);
  return done;
}

// The stand-in, written where the toolkit's own claude would be under a data directory.
//
// It speaks the streaming protocol the way a session is run: one process, started once, reading
// user frames from stdin one after another and answering each with a result frame, until stdin
// is closed. It reads its behaviour from the environment, so one stand-in serves every suite:
//   OPENOVAI_STAND_IN_LOG           file to record each call in (required)
//   OPENOVAI_STAND_IN_REPLY         what an answer says            (default: a reply)
//   OPENOVAI_STAND_IN_SLOW          milliseconds to take answering each turn (default: none)
//   OPENOVAI_STAND_IN_NOISE         emit what the real one says beside an answer — a keep-alive, a
//                             system notice, an assistant turn, and a line that is not a frame
//   OPENOVAI_STAND_IN_BROKEN        fall over before framing anything, saying why on stderr
//   OPENOVAI_STAND_IN_EMPTY         answer every turn with an empty result; a JSON array says it
//                             per turn
//   OPENOVAI_STAND_IN_FAILS         say the answer, then result in it as an error — the shape of
//                             a run that cannot go on (not logged in, a window spent); a JSON
//                             array says it per turn, anything else says it of every turn
//   OPENOVAI_STAND_IN_DIES          exit without a result frame in the middle of the first turn it
//                             is asked — a run that ended mid-turn
//   OPENOVAI_STAND_IN_STUCK         ignore stdin being closed and never exit on its own
//   OPENOVAI_STAND_IN_LEAVES        start a detached process of its own with the environment as
//                             it came, and log its pid as `left-running:` — what a session
//                             started and did not end
//   OPENOVAI_STAND_IN_ASKS          ask to be allowed to use this tool before answering each turn,
//                             wait for the answer, and make the answer say what was decided
//   OPENOVAI_STAND_IN_ASKS_INPUT    the argument that tool would be given: a command, or the whole
//                             input as a JSON object for a tool that takes something else
//   OPENOVAI_STAND_IN_ASKS_FILE     the same, for the other shape a request takes: a tool that
//                             names a path rather than a command
//   OPENOVAI_STAND_IN_SUGGESTS      the rules Claude Code would save for that call, as JSON, sent
//                             beside the request as permission_suggestions
//   OPENOVAI_STAND_IN_SUPPRESSES    set: that request carries suppress_always_allow_rule: true, the
//                             flag Claude Code puts on a call it offers no "don't ask again" on
//   OPENOVAI_STAND_IN_REASON_TYPE   the decision_reason_type sent on that request, as Claude Code
//                             sends "safetyCheck" for a write to a settings file or under .git
//   OPENOVAI_STAND_IN_AGENT_ID      the agent_id sent on that request — a call a subagent made
//   OPENOVAI_STAND_IN_TASK_STARTED  the fields of a system/task_started frame, as JSON, sent
//                             before that request — a subagent starting
//   OPENOVAI_STAND_IN_WAITS         milliseconds to wait for that answer before giving up on it
//                             (default: 5000)
//   OPENOVAI_STAND_IN_LIFETIME      milliseconds after which it exits on its own whatever is
//                             going on (default: 60000) — so a run a suite forgot to end cannot
//                             hold the suite's output open
//   OPENOVAI_STAND_IN_SIGNED_IN     what `auth status` reports     (default: true) — printed as
//                             loggedIn and, as the real one does, exited with: 0 if true, 1 if not
//   OPENOVAI_STAND_IN_AUTH_STATUS   what `auth status` exits with instead, whatever it printed
//   OPENOVAI_STAND_IN_LOGIN_STATUS  what `auth login` exits with   (default: 0)
//   OPENOVAI_STAND_IN_RATE_LIMIT    a JSON list, one entry per QUESTION — a user or message frame; a
//                             server event is a turn but consumes no entry — the rate_limit_info
//                             (or a list of them) to emit as rate_limit_event frames when that
//                             question is heard, before it is answered — the shape measured on
//                             the real one
//   OPENOVAI_STAND_IN_USAGE         a JSON usage object put on every result, or a list of them, one
//                             per question the same way (a server event's result carries none)
//   OPENOVAI_STAND_IN_TOOL          a JSON list of { name, arguments } to call over the MCP address
//                             in its own --mcp-config, in order, before answering a turn; each
//                             answer is logged as `tool: <name> -> <text>`
//   OPENOVAI_STAND_IN_TOOL_ON       only turns whose question contains this text make those calls
//                             (default: every turn)
//   OPENOVAI_STAND_IN_LINGERS       milliseconds to wait after those calls before answering, stdin
//                             closed or not — a reply still out when the process is taken down
//   OPENOVAI_STAND_IN_LINGERS_SAYING  words said as a text frame before that wait: a closing reply
//                             that had begun when the process was taken down
//   OPENOVAI_STAND_IN_CALLS         a JSON list, one entry per QUESTION the same way, each a list of
//                             { name, input, error?, parent?, usage?, text?, wait?, retries? }: the tools the real one
//                             would say it is using in that turn, each written before the answer
//                             as one assistant frame with a tool_use block (id call-<turn>-<i>,
//                             parent_tool_use_id from parent, else null, and usage as the
//                             message's usage, the request's own) and one user frame
//                             with its tool_result (is_error from error; error given as a
//                             string is the words the failed result says) — the shapes measured
//                             on the real one, one frame per block; a call with `blocked` (a
//                             reason, "[Credential Exploration]") has the system/permission_denied
//                             frame of auto mode's classifier before its result; `wait` is
//                             milliseconds the stand-in waits before writing the call at all;
//                             `retries` is how many system/api_retry frames (attempt 1… of 10,
//                             as measured on 2.1.322) go before that wait, as for a request
//                             the service failed and Claude Code tried again
//   OPENOVAI_STAND_IN_NOTES         a JSON list, one entry per QUESTION the same way, each a list of
//                             { text, listed? }: the progress notes the real one writes between
//                             its calls, each as an assistant frame of its own with one thinking
//                             block, written before that turn's calls; the frame lists the block
//                             in narration_block_indexes ([0], or the list `listed` gives; no field
//                             at all when listed is false) — the shape measured on 2.1.289, where
//                             a reasoning summary is the same block with no index
//   OPENOVAI_STAND_IN_CALL_HOLDS    milliseconds each of those calls stays out between its tool_use
//                             and its tool_result; a user frame that arrives while one is out
//                             is read into the turn under way, logged as `joined:`, and answered
//                             by that turn's one result — as measured on 2.1.280
//   OPENOVAI_STAND_IN_SELF_STARTS   after answering its first question, begin a turn of its own:
//                             an init, words and a result, this many ms apart
//   OPENOVAI_STAND_IN_UNPAIRED      the same without the init: a result with no turn before it
//   OPENOVAI_STAND_IN_IGNORES_INTERRUPT
//                             carry on with the turn when told to interrupt it; without this an
//                             interrupt ends the turn with an error result, as the real one does
//                             (measured 2026-09-12: subtype error_during_execution, 13 ms after)
//   OPENOVAI_STAND_IN_RELOAD        how reload_skills and reload_plugins are answered: "held",
//                             "error" or "silent"; without it, both succeed
//   OPENOVAI_STAND_IN_FLAG          "error" answers apply_flag_settings with an error; without
//                             it, it succeeds
// It records what a session was given — its arguments, the environment it can be identified
// by, and every frame it was told — so a check can read what a seat was told rather than
// trusting what the server says it sent.
//
// It is plain ESM, like everything else here. A command on the PATH is named the way it is
// typed, so this file has no extension and Node cannot tell from the name what it is written
// in; from 24 it works that out from the syntax instead. The one thing that would take the
// choice away again is package.json declaring "type": "commonjs" — measured on 24.20.0, that
// makes an extensionless module do nothing at all and exit 0, so the field is left out.
const STAND_IN = `#!/usr/bin/env node

import { spawn } from "node:child_process";
import fs from "node:fs";

const argv = process.argv.slice(2);
const called = argv.join(" ");
const value = (name) => process.env[name] || "<unset>";
const log = process.env.OPENOVAI_STAND_IN_LOG;
const note = (line) => fs.appendFileSync(log, line + "\\n");

// The MCP address, read from the --mcp-config file once, at the start, as the real one does: the
// chat removes the file once the run has said its first init. With it, the file's permission
// bits, and whether any variable of the environment holds the secret in the address.
const tools = (() => {
  const at = argv.indexOf("--mcp-config");
  if (at === -1) {
    return null;
  }
  const raw = fs.readFileSync(argv[at + 1], "utf8");
  const url = JSON.parse(raw).mcpServers.openovai.url;
  const secret = url.slice(url.lastIndexOf("/") + 1);
  return {
    raw,
    url,
    mode: (fs.statSync(argv[at + 1]).mode & 0o777).toString(8),
    inEnvironment: Object.values(process.env).some((set) => set.includes(secret)),
  };
})();

// And it connects as it starts, before any question, as the real one does (measured on 2.1.280):
// an initialize over that address, answered or not, logged as \`mcp-connected:\`.
if (tools !== null) {
  fetch(tools.url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "stand-in", version: "0" } } }),
  }).then(
    (answered) => note("mcp-connected: " + answered.status),
    (error) => note("mcp-connected: failed: " + error.message),
  );
}

fs.appendFileSync(
  log,
  [
    \`argv: \${called}\`,
    \`command: \${process.argv[1]}\`,
    \`pid: \${process.pid}\`,
    \`cwd: \${process.cwd()}\`,
    \`CLAUDE_CONFIG_DIR: \${value("CLAUDE_CONFIG_DIR")}\`,
    \`DISABLE_AUTOUPDATER: \${value("DISABLE_AUTOUPDATER")}\`,
    \`CLAUDE_CODE_ARTIFACT: \${value("CLAUDE_CODE_ARTIFACT")}\`,
    \`CLAUDE_CODE_SILENT_TURN_REMINDER: \${value("CLAUDE_CODE_SILENT_TURN_REMINDER")}\`,
    \`CLAUDE_CODE_EFFORT_LEVEL: \${value("CLAUDE_CODE_EFFORT_LEVEL")}\`,
    \`CLAUDE_CODE_PROJECT_DIR_NAME: \${value("CLAUDE_CODE_PROJECT_DIR_NAME")}\`,
    \`ANTHROPIC_API_KEY: \${value("ANTHROPIC_API_KEY")}\`,
    \`CLAUDE_CODE_OAUTH_TOKEN: \${value("CLAUDE_CODE_OAUTH_TOKEN")}\`,
    \`OPENOVAI_SEAT: \${value("OPENOVAI_SEAT")}\`,
    \`mcp-config: \${tools === null ? "<none>" : tools.raw}\`,
    \`mcp-url: \${tools === null ? "<none>" : tools.url}\`,
    \`mcp-mode: \${tools === null ? "<none>" : tools.mode}\`,
    \`mcp-secret-in-environment: \${tools === null ? "<none>" : tools.inEnvironment}\`,
    "",
  ].join("\\n"),
);

// Something left running: a process of its own, detached, with the environment as it came, the
// way a browser or a preview server a session started outlives it. Its pid is in the log for
// whoever asks whether it is still there. It lives as long as the stand-in may, and no longer: a
// check that finds it ended is about what ended it, and one that goes red — a mutation that broke
// the ending, a suite killed before its teardown — must not leave it running for ever.
if ((process.env.OPENOVAI_STAND_IN_LEAVES ?? "") !== "") {
  const lifetime = Number(process.env.OPENOVAI_STAND_IN_LIFETIME ?? 60000);
  const left = spawn(process.execPath, ["-e", "setTimeout(() => {}, " + lifetime + ")"], { detached: true, stdio: "ignore" });
  left.unref();
  note("left-running: " + left.pid);
}

if (argv[0] === "auth" && argv[1] === "status") {
  const signedIn = process.env.OPENOVAI_STAND_IN_SIGNED_IN ?? "true";
  process.stdout.write(JSON.stringify({ loggedIn: signedIn === "true" }) + "\\n");
  process.exit(Number(process.env.OPENOVAI_STAND_IN_AUTH_STATUS ?? (signedIn === "true" ? 0 : 1)));
}
if (argv[0] === "auth" && argv[1] === "login") {
  process.exit(Number(process.env.OPENOVAI_STAND_IN_LOGIN_STATUS ?? 0));
}

// The real one falls over on stderr, not stdout, because that is where it puts prose.
if ((process.env.OPENOVAI_STAND_IN_BROKEN ?? "") !== "") {
  process.stderr.write("a model was never reached\\n");
  process.exit(1);
}

// One frame per line, the way the real one answers.
const frame = (fields) => process.stdout.write(JSON.stringify(fields) + "\\n");

// A run that will not end on its own, whatever it is told. The lifetime bound below still ends
// it, so a suite that forgot it cannot hang.
const stuck = (process.env.OPENOVAI_STAND_IN_STUCK ?? "") !== "";

setTimeout(() => {
  note("outlived: " + (process.env.OPENOVAI_STAND_IN_LIFETIME ?? 60000));
  process.exit(0);
}, Number(process.env.OPENOVAI_STAND_IN_LIFETIME ?? 60000)).unref();

frame({
  type: "system",
  subtype: "init",
  session_id: "test-thread",
  model: argv[argv.indexOf("--model") + 1] || "a-model",
});

// Frames arrive on stdin one per line. A user frame is a question; anything else is an answer to
// something this run asked. Read with a listener rather than with for-await: leaving a for-await
// early closes the stream it was reading, and this one stays open for the next question.
process.stdin.setEncoding("utf8");

let rest = "";
const questions = [];
let wakeQuestion = null;
let wakeAnswer = null;
// An interrupt under way: set while a turn runs, called when one arrives.
let interrupted = false;
let onInterrupt = null;
// A call of the turn is out: what the User says now joins the turn.
let callOut = false;

process.stdin.on("data", (chunk) => {
  rest += chunk;
  let at = rest.indexOf("\\n");
  while (at !== -1) {
    const line = rest.slice(0, at);
    rest = rest.slice(at + 1);
    at = rest.indexOf("\\n");
    if (line.trim() === "") {
      continue;
    }
    const said = JSON.parse(line);
    if (said.type === "control_request" && said.request?.subtype === "interrupt") {
      note("interrupt: " + said.request_id);
      frame({ type: "control_response", response: { subtype: "success", request_id: said.request_id, response: {} } });
      if ((process.env.OPENOVAI_STAND_IN_IGNORES_INTERRUPT ?? "") === "") {
        interrupted = true;
        if (onInterrupt !== null) {
          onInterrupt();
        }
      }
      continue;
    }
    if (said.type === "control_request" && said.request?.subtype === "set_permission_mode") {
      note("mode: " + said.request.mode);
      frame({ type: "control_response", response: { subtype: "success", request_id: said.request_id, response: { mode: said.request.mode } } });
      continue;
    }
    if (said.type === "control_request" && said.request?.subtype === "apply_flag_settings") {
      note("flag: " + JSON.stringify(said.request.settings));
      frame({ type: "control_response", response: process.env.OPENOVAI_STAND_IN_FLAG === "error" ? { subtype: "error", request_id: said.request_id, error: "refused" } : { subtype: "success", request_id: said.request_id } });
      continue;
    }
    // The reloads, answered in the shapes measured on 2.1.322: "held" holds the plugins with one
    // plugin error, "error" refuses the skills, "silent" says nothing back.
    if (said.type === "control_request" && ["reload_skills", "reload_plugins"].includes(said.request?.subtype)) {
      const how = process.env.OPENOVAI_STAND_IN_RELOAD ?? "";
      note("reload: " + said.request.subtype + (said.request.hold_on_cache_impact === true ? " hold" : ""));
      if (how === "silent") {
        continue;
      }
      if (how === "error" && said.request.subtype === "reload_skills") {
        frame({ type: "control_response", response: { subtype: "error", request_id: said.request_id, error: "skills unreadable" } });
        continue;
      }
      const response = said.request.subtype === "reload_skills"
        ? { skills: ["ovai:guide"] }
        : { commands: [], agents: [], plugins: ["ovai"], mcpServers: [], error_count: how === "held" ? 1 : 0, held: how === "held" };
      frame({ type: "control_response", response: { subtype: "success", request_id: said.request_id, response } });
      continue;
    }
    if (said.type === "user") {
      // Noted the moment the line arrives, before its turn: what the server wrote and when it
      // wrote it, as against "heard:", which is when this run got round to it.
      note("read-at: " + process.hrtime.bigint());
      note("read: " + said.message.content);
      if (callOut) {
        note("joined: " + said.message.content);
        continue;
      }
      questions.push(said.message.content);
      if (wakeQuestion !== null) {
        const wake = wakeQuestion;
        wakeQuestion = null;
        wake();
      }
      continue;
    }
    if (wakeAnswer !== null) {
      wakeAnswer(said);
    }
  }
});

let closed = false;
process.stdin.on("end", () => {
  closed = true;
  if (wakeQuestion !== null) {
    const wake = wakeQuestion;
    wakeQuestion = null;
    wake();
  }
});

const nextQuestion = () =>
  new Promise((resolve) => {
    if (questions.length > 0 || closed) {
      resolve();
      return;
    }
    wakeQuestion = resolve;
  });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A wait that an interrupt cuts short.
const sleepUnlessInterrupted = (ms) =>
  new Promise((resolve) => {
    const made = setTimeout(resolve, ms);
    onInterrupt = () => {
      clearTimeout(made);
      resolve();
    };
  }).finally(() => {
    onInterrupt = null;
  });

const perTurn = (name, turn) => {
  const raw = process.env[name] ?? "";
  if (raw === "") {
    return null;
  }
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    return parsed;
  }
  return parsed.length === 0 ? null : (parsed[turn - 1] ?? null);
};

// The MCP address this run was given, as it read it at the start.
const toolAddress = () => (tools === null ? null : tools.url);

async function callTool(name, args) {
  const address = toolAddress();
  if (address === null) {
    note("tool: " + name + " -> no MCP address");
    return;
  }
  try {
    const answered = await fetch(address, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args ?? {} } }),
    });
    const body = await answered.json();
    const text = body.result?.content?.[0]?.text ?? JSON.stringify(body);
    note("tool: " + name + " -> " + (body.result?.isError === true ? "refused: " : "") + text);
  } catch (error) {
    note("tool: " + name + " -> failed: " + error.message);
  }
}

// Asking to be allowed, the way the real one asks: a control request, then a wait for the
// control response echoing the same request id. The real one waits for good; a suite cannot.
// The argument as the tool would be given it: a command, or, spelt as a JSON object, the input of
// a tool that takes something else — a fetch its url, a search its query.
function inputAsked(given) {
  return given.startsWith("{") ? JSON.parse(given) : { command: given };
}

async function askPermission(turn) {
  const id = "request-" + turn;
  if ((process.env.OPENOVAI_STAND_IN_TASK_STARTED ?? "") !== "") {
    frame({ type: "system", subtype: "task_started", ...JSON.parse(process.env.OPENOVAI_STAND_IN_TASK_STARTED) });
  }
  frame({
    type: "control_request",
    request_id: id,
    request: {
      subtype: "can_use_tool",
      tool_name: process.env.OPENOVAI_STAND_IN_ASKS,
      input:
        (process.env.OPENOVAI_STAND_IN_ASKS_FILE ?? "") === ""
          ? inputAsked(process.env.OPENOVAI_STAND_IN_ASKS_INPUT ?? "the one it wanted to run")
          : { file_path: process.env.OPENOVAI_STAND_IN_ASKS_FILE },
      ...((process.env.OPENOVAI_STAND_IN_SUGGESTS ?? "") === "" ? {} : { permission_suggestions: JSON.parse(process.env.OPENOVAI_STAND_IN_SUGGESTS) }),
      ...((process.env.OPENOVAI_STAND_IN_SUPPRESSES ?? "") === "" ? {} : { suppress_always_allow_rule: true }),
      ...((process.env.OPENOVAI_STAND_IN_REASON_TYPE ?? "") === "" ? {} : { decision_reason_type: process.env.OPENOVAI_STAND_IN_REASON_TYPE }),
      ...((process.env.OPENOVAI_STAND_IN_AGENT_ID ?? "") === "" ? {} : { agent_id: process.env.OPENOVAI_STAND_IN_AGENT_ID }),
    },
  });
  const answer = await Promise.race([
    new Promise((resolve) => {
      wakeAnswer = (said) => {
        if (said.type === "control_response" && said.response?.request_id === id) {
          wakeAnswer = null;
          resolve(said.response.response);
        }
      };
    }),
    sleep(Number(process.env.OPENOVAI_STAND_IN_WAITS ?? 5000)).then(() => null),
  ]);
  note(answer === null ? "nobody answered: " + id : "decided: " + JSON.stringify(answer));
  return answer;
}

let turn = 0;
let question = 0;
for (;;) {
  await nextQuestion();
  if (questions.length === 0) {
    break;
  }
  const asked = questions.shift();
  turn += 1;
  interrupted = false;
  note("heard: " + asked);

  // A server event is a turn like any other, but the per-question knobs count questions: what
  // the account stands at and what a turn cost are staged against what the suite asked. Every
  // turn is a queue, so a question is a queue with a User's line or a message among its children,
  // each on a line of its own, indented two spaces.
  const isQuestion = /^  <(user|message)[ >]/m.test(asked);
  if (isQuestion) {
    question += 1;
  }
  const readings = isQuestion ? perTurn("OPENOVAI_STAND_IN_RATE_LIMIT", question) : null;
  for (const info of readings === null ? [] : Array.isArray(readings) ? readings : [readings]) {
    frame({ type: "rate_limit_event", rate_limit_info: info, session_id: "test-thread" });
  }
  const usage = !isQuestion ? null : perTurn("OPENOVAI_STAND_IN_USAGE", question) ?? (() => {
    const raw = process.env.OPENOVAI_STAND_IN_USAGE ?? "";
    const parsed = raw === "" ? null : JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed.at(-1) : null;
  })();

  let decided = null;
  if ((process.env.OPENOVAI_STAND_IN_ASKS ?? "") !== "") {
    decided = await askPermission(turn);
  }

  // What the real one says beside an answer: a keep-alive while a long turn runs, a system
  // notice, and — because stdout is a stream and not only frames — the odd line that is not
  // JSON at all.
  if ((process.env.OPENOVAI_STAND_IN_NOISE ?? "") !== "") {
    frame({ type: "keep_alive" });
    frame({ type: "system", subtype: "init", session_id: "test-thread" });
    process.stdout.write("this line is not a frame at all\\n");
    frame({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "thinking" }] } });
  }

  for (const note of (isQuestion ? perTurn("OPENOVAI_STAND_IN_NOTES", question) : null) ?? []) {
    frame({ type: "assistant", message: { role: "assistant", content: [{ type: "thinking", thinking: note.text, signature: "sig" }] }, parent_tool_use_id: null, ...(note.listed === false ? {} : { narration_block_indexes: note.listed ?? [0] }), session_id: "test-thread" });
  }

  // The tools the real one would say it is using in this turn: the call as its own assistant
  // frame, then its result as the user's turn of the protocol, before the answer — as measured.
  const made = isQuestion ? perTurn("OPENOVAI_STAND_IN_CALLS", question) : null;
  for (const [i, call] of (made ?? []).entries()) {
    const id = "call-" + turn + "-" + i;
    const parent = call.parent ?? null;
    for (let attempt = 1; attempt <= (call.retries ?? 0); attempt += 1) {
      frame({ type: "system", subtype: "api_retry", attempt, max_retries: 10, retry_delay_ms: 500, error_status: 529, error: "overloaded", session_id: "test-thread" });
    }
    if (call.wait !== undefined && !interrupted) {
      await sleepUnlessInterrupted(call.wait);
    }
    if (call.text !== undefined) {
      frame({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: call.text }] }, parent_tool_use_id: parent, session_id: "test-thread" });
    }
    // A tool the service runs itself, the advisor: called in one assistant frame and answered in
    // another, with no result from this side in between (measured on 2.1.329). error is the
    // error_code of a consultation that failed.
    if (call.server === true) {
      const sid = "srvtoolu_" + turn + "_" + i;
      frame({ type: "assistant", message: { role: "assistant", content: [{ type: "server_tool_use", id: sid, name: call.name, input: {} }] }, parent_tool_use_id: parent, session_id: "test-thread" });
      const held = Number(process.env.OPENOVAI_STAND_IN_CALL_HOLDS ?? 0);
      if (held > 0 && !interrupted) {
        await sleepUnlessInterrupted(held);
      }
      const content = typeof call.error === "string" ? { type: "advisor_tool_result_error", error_code: call.error } : { type: "advisor_redacted_result", encrypted_content: "sealed" };
      frame({ type: "assistant", message: { role: "assistant", content: [{ type: "advisor_tool_result", tool_use_id: sid, content }] }, parent_tool_use_id: parent, session_id: "test-thread" });
      continue;
    }
    frame({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name: call.name, input: call.input ?? {} }], ...(call.usage === undefined ? {} : { usage: call.usage }) }, parent_tool_use_id: parent, session_id: "test-thread" });
    const hold = Number(process.env.OPENOVAI_STAND_IN_CALL_HOLDS ?? 0);
    if (hold > 0 && !interrupted) {
      callOut = true;
      await sleepUnlessInterrupted(hold);
      callOut = false;
    }
    // A call auto mode's classifier refused: its system/permission_denied frame comes first, then
    // the call's error result (measured on 2.1.285). blocked is the reason it gives, a category
    // in brackets, and blockedBy another reason type for the same frame (a rule's).
    if (call.blocked !== undefined) {
      frame({ type: "system", subtype: "permission_denied", tool_name: call.name, tool_use_id: id, decision_reason_type: call.blockedBy ?? "classifier", decision_reason: call.blocked, message: "Permission for this action was denied.", session_id: "test-thread" });
    }
    frame({ type: "user", message: { role: "user", content: [{ type: "tool_result", content: typeof call.error === "string" ? call.error : call.error === true ? "failed" : "done", is_error: call.error === true || typeof call.error === "string", tool_use_id: id }] }, parent_tool_use_id: parent, session_id: "test-thread" });
  }

  const slow = Number(process.env.OPENOVAI_STAND_IN_SLOW ?? 0);
  if (slow > 0 && !interrupted) {
    await sleepUnlessInterrupted(slow);
  }

  if ((process.env.OPENOVAI_STAND_IN_DIES ?? "") !== "") {
    note("died: " + asked);
    process.exit(1);
  }

  const calls = (process.env.OPENOVAI_STAND_IN_TOOL ?? "") === "" ? [] : JSON.parse(process.env.OPENOVAI_STAND_IN_TOOL);
  const on = process.env.OPENOVAI_STAND_IN_TOOL_ON ?? "";
  if (!interrupted && (on === "" || asked.includes(on))) {
    for (const call of calls) {
      await callTool(call.name, call.arguments);
    }
    const lingers = Number(process.env.OPENOVAI_STAND_IN_LINGERS ?? 0);
    if (calls.length > 0 && lingers > 0) {
      const saying = process.env.OPENOVAI_STAND_IN_LINGERS_SAYING ?? "";
      if (saying !== "") {
        frame({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: saying }] }, session_id: "test-thread" });
      }
      await sleep(lingers);
    }
  }

  if (interrupted) {
    note("interrupted: " + asked);
    frame({
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      num_turns: turn,
      session_id: "test-thread",
      ...(usage === null ? {} : { usage }),
    });
    continue;
  }

  note("answered: " + asked);
  // The answer the way the real one gives it: the text as an assistant frame of its own the
  // moment it is said, then the result frame carrying the same text — as measured. A turn with
  // nothing to say says no text and results in an empty string.
  const answer =
    Boolean(perTurn("OPENOVAI_STAND_IN_EMPTY", question))
      ? ""
      : decided === null
        ? (process.env.OPENOVAI_STAND_IN_REPLY ?? "a reply")
        : \`I was told \${decided.behavior}\${decided.message === undefined ? "" : \`: \${decided.message}\`}\`;
  if (answer !== "") {
    frame({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: answer }] }, session_id: "test-thread" });
  }
  frame({
    type: "result",
    subtype: "success",
    is_error: perTurn("OPENOVAI_STAND_IN_FAILS", question) === null ? false : Boolean(perTurn("OPENOVAI_STAND_IN_FAILS", question)),
    num_turns: turn,
    session_id: "test-thread",
    ...(usage === null ? {} : { usage }),
    result: answer,
  });

  // A turn of its own after the first answer, the shape measured on 2.1.280 for a line that came
  // too late for the turn it was written into: an init, words, and a result, each SELF_STARTS ms
  // apart. With UNPAIRED the init is left out, and a result comes with no turn before it.
  const selfStarts = Number(process.env.OPENOVAI_STAND_IN_SELF_STARTS ?? 0);
  if (selfStarts > 0 && turn === 1) {
    await sleep(selfStarts);
    if ((process.env.OPENOVAI_STAND_IN_UNPAIRED ?? "") === "") {
      frame({ type: "system", subtype: "init", session_id: "test-thread" });
    }
    frame({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "on my own" }] }, session_id: "test-thread" });
    await sleep(selfStarts);
    note("self-started: answered");
    frame({ type: "result", subtype: "success", is_error: false, num_turns: 1, session_id: "test-thread", result: "on my own" });
  }
}

// Stdin was closed: the conversation is over. A stuck run stays until its lifetime is up — held
// by an interval, because a promise nobody settles with nothing else on the loop is an exit.
note("left: " + turn);
if (stuck) {
  setInterval(() => {}, 60000);
  await new Promise(() => {});
}
process.exit(0);
`;

// The runtimes the toolkit's own scripts and modules look for, laid out under DIRECTORY the way
// lib/runtime.sh lays the real ones out — DIRECTORY is what XDG_DATA_HOME is set to — at the
// versions the repository pins: the Claude Code stand-in at claude/<version>/bin/claude, and at
// node/<version>/bin/node a shell that answers the version question with the pinned version, so
// `runtime.sh ensure` finds both there and fetches nothing, and execs the node running this suite
// for everything else, so the process is the real node under the same pid. Returns the stand-in.
//
// Both record where they were started from: the stand-in with `command:` — the path it was
// started by — and the node with a `node:` line naming what it was handed, so a check can read
// that a run was started from here and not from a PATH.
export function writeStandIn(directory) {
  const pinned = pins(repo);
  const node = path.join(directory, "openovai", "node", pinned.node, "bin");
  const claude = path.join(directory, "openovai", "claude", pinned.claude, "bin");
  fs.mkdirSync(node, { recursive: true });
  fs.mkdirSync(claude, { recursive: true });
  fs.writeFileSync(
    path.join(node, "node"),
    `#!/bin/sh
if [ $# -eq 1 ] && [ "$1" = "--version" ]; then
  printf 'v${pinned.node}\\n'
  exit 0
fi
if [ -n "\${OPENOVAI_STAND_IN_LOG:-}" ]; then
  printf 'node: %s\\n' "$*" >> "\${OPENOVAI_STAND_IN_LOG}"
fi
exec "${process.execPath}" "$@"
`,
    { mode: 0o755 },
  );
  const command = path.join(claude, "claude");
  fs.writeFileSync(command, STAND_IN, { mode: 0o755 });
  return command;
}

// The environment an instance's command or chat runs in for a test: the runtimes under DIRECTORY,
// and the log the stand-in records its calls in.
export function standInEnvironment(directory, log, extra = {}) {
  return {
    ...process.env,
    OPENOVAI_STAND_IN_LOG: log,
    XDG_DATA_HOME: directory,
    ...extra,
  };
}

// The runtimes every suite's processes find unless a check points elsewhere.
writeStandIn(runtimeData);
process.on("exit", () => remove(runtimeData));

// A run interrupted — Ctrl-C, or a runner told to stop — ends each suite by a signal, and a process
// ended by a signal runs no exit handler: every suite's teardown on exit, the servers it started
// included, would be skipped. Exiting instead runs them. Not while a spawnSync is running: node
// drops a signal that arrives then, and the suite ends with nothing run.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => process.exit(128 + os.constants.signals[signal]));
}
// Drive the stand-in directly: spawn it, hand it a question, read its frames and wait for it to
// go. Almost every check here reaches it through the chat, which is right when the subject is
// what the chat does with an answer. When the subject is the stand-in's OWN output — the shape it
// is modelling, which every later check about that shape stands on — going through the chat would
// be reading the value the code was kind enough to hand back rather than what was on the wire.
export function driveStandIn(command, argv, environment) {
  const child = spawn(command, argv, { env: environment, stdio: ["pipe", "pipe", "pipe"] });
  const frames = [];
  const loose = [];
  let err = "";
  let rest = "";

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    rest += chunk;
    let at = rest.indexOf("\n");
    while (at !== -1) {
      const line = rest.slice(0, at);
      rest = rest.slice(at + 1);
      at = rest.indexOf("\n");
      if (line.trim() === "") {
        continue;
      }
      try {
        frames.push(JSON.parse(line));
      } catch {
        loose.push(line);
      }
    }
  });

  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    err += chunk;
  });

  // A run that has already gone makes writing to it an error on the pipe rather than a throw.
  child.stdin.on("error", () => {});

  const ended = new Promise((resolve) => {
    child.on("close", (code) => resolve({ code, frames, loose, err }));
  });

  return {
    frames,
    ask(text) {
      child.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n");
    },
    // What ends a run: the real one waits for another question until whoever asked closes stdin.
    close() {
      child.stdin.end();
    },
    waitForFrame(is) {
      return waitFor(() => frames.find(is) ?? null);
    },
    ended,
  };
}

export function readLog(log) {
  try {
    return fs.readFileSync(log, "utf8");
  } catch {
    return "";
  }
}

// The lines the stand-in recorded as the arguments it was called with, newest last.
export function callsIn(log) {
  return readLog(log)
    .split("\n")
    .filter((line) => line.startsWith("argv: "));
}

// The stand-in's log with every queue frame it noted opened into its children: a note whose text
// is a queue — `heard: <queue>`, the children on the lines after it, `</queue>` — becomes one
// note per child under the same label, each child's indent and `at` dropped. For a check about
// what reached a seat and in what order, whatever it went in as; a check about the envelope
// itself reads queuesHeardIn.
const CHILD = /^  <(user|message|server-event)[ >/]/;

function opened(text) {
  return text.replace(/^([a-z-]+: )<queue>\n([\s\S]*?)\n<\/queue>$/gm, (whole, label, inner) => {
    const children = [];
    for (const line of inner.split("\n")) {
      if (CHILD.test(line) || children.length === 0) {
        children.push(line.replace(/^  /, "").replace(/ at="[^"]+"/, ""));
      } else {
        children[children.length - 1] += `\n${line}`;
      }
    }
    return children.map((child) => `${label}${child}`).join("\n");
  });
}

// A line the stand-in recorded under a label, newest last: `heard: ` for every frame it was
// told, `pid: ` for the process it ran as, and so on.
function recordedIn(log, label) {
  return opened(readLog(log))
    .split("\n")
    .filter((line) => line.startsWith(label))
    .map((line) => line.slice(label.length));
}

// The frames a session was told, newest last, each as built — the queue every turn goes in as
// opened into its children. A frame goes in on stdin rather than in an argument, so what a
// session was actually told is read from here and not from callsIn.
export function heardIn(log) {
  return recordedIn(log, "heard: ");
}

// The queue frames a session was told, newest last, each whole: for a check about the envelope.
export function queuesHeardIn(log) {
  return [...readLog(log).matchAll(/^heard: (<queue>\n[\s\S]*?\n<\/queue>)$/gm)].map((found) => found[1]);
}

// One queue frame's children, each as built — indent and `at` dropped, one-line children only:
// for a check about what a batch held and in what order.
export function childrenOf(queue) {
  return queue
    .split("\n")
    .slice(1, -1)
    .map((line) => line.replace(/^  /, "").replace(/ at="[^"]+"/, ""));
}

// Every note the stand-in made, in order, as [label, rest] pairs: for a check about the ORDER of
// what arrived and what was answered rather than about one kind of note.
export function notesIn(log) {
  return opened(readLog(log))
    .split("\n")
    .map((line) => /^([a-z]+): (.*)$/.exec(line))
    .filter((found) => found !== null)
    .map((found) => [found[1], found[2]]);
}

// What the stand-in found in the --mcp-config file it was handed, one per run, newest last: the
// file as written, its permission bits, and whether its environment held the secret as well.
export function toolsHandedIn(log) {
  const modes = recordedIn(log, "mcp-mode: ");
  const inEnvironment = recordedIn(log, "mcp-secret-in-environment: ");
  return recordedIn(log, "mcp-config: ").map((config, i) => ({ config, mode: modes[i], inEnvironment: inEnvironment[i] }));
}

// What each run's connection at its start was answered with, in the order they came back.
export function connectionsIn(log) {
  return recordedIn(log, "mcp-connected: ");
}

// The secrets the stand-in found in the MCP address it was handed, one per run, newest last. This
// is the one place a test reads a session's secret from: the server never says it.
export function secretsIn(log) {
  return recordedIn(log, "mcp-url: ").map((url) => url.slice(url.lastIndexOf("/") + 1));
}

// The processes the stand-in ran as, newest last. A check about a run being ended needs the
// process itself: whether a model is still held open is a question about the machine, and only
// a pid answers it.
// When each frame arrived on this run's stdin, in nanoseconds of the machine's monotonic clock:
// comparable across runs, which is what an ORDER of writes across seats is read from.
export function arrivalsIn(log) {
  return recordedIn(log, "read-at: ").map(BigInt);
}

export function pidsIn(log) {
  return recordedIn(log, "pid: ").map(Number);
}

// The pids of what the run left running (OPENOVAI_STAND_IN_LEAVES).
export function leftRunningIn(log) {
  return recordedIn(log, "left-running: ").map(Number);
}

// The seat the run was told it is, newest last.
export function seatsIn(log) {
  return recordedIn(log, "OPENOVAI_SEAT: ");
}

// What Claude Code was told to file this instance's transcripts and memory under, newest last.
// Read as a list rather than matched in the whole log, because the question a check asks about it
// is what the LAST run was told — a value from an earlier run is somebody else's answer.
export function projectDirectoriesIn(log) {
  return readLog(log)
    .split("\n")
    .filter((line) => line.startsWith("CLAUDE_CODE_PROJECT_DIR_NAME: "))
    .map((line) => line.slice("CLAUDE_CODE_PROJECT_DIR_NAME: ".length));
}

// Whether a process is there at all. Signal 0 asks without sending anything.
export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// Start the server process as a child in the foreground — lib/serve.mjs, the very file
// `ovai start` runs detached — keeping whatever it prints. The output is where the address comes
// from when the instance was installed with --port 0, which is the only way to learn it.
export function startChat(root, environment) {
  const child = spawn("node", [path.join(root, "lib", "serve.mjs"), "--root", root], {
    env: environment,
    stdio: ["ignore", "pipe", "pipe"],
  });

  child.output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => {
      child.output += chunk;
    });
  }
  return child;
}

export async function stopChat(child) {
  if (child === undefined || child.exitCode !== null || child.killed) {
    return;
  }
  const ended = new Promise((resolve) => child.once("close", resolve));
  child.kill();
  await ended;
}

// Run an instance's command and wait for it, whatever it exits with.
export function runOvai(root, argv, environment) {
  return spawnSync(path.join(root, "bin", "ovai"), argv, { env: environment, encoding: "utf8" });
}

// Run the tool directly rather than through bin/ovai, for the cases where the launcher's own
// refusal — no Claude Code on the PATH — would stop a test that is about something else.
export function runTool(root, argv, environment) {
  return spawnSync("node", [path.join(root, "lib", "ovai.mjs"), "--root", root, ...argv], {
    env: environment,
    encoding: "utf8",
  });
}

// The same, without holding this process while it runs. A check whose instance is talking to
// something served from here has to use this one: spawnSync blocks the event loop, so the server
// cannot answer the child, the child cannot exit, and the two wait for each other forever.
export function runToolLater(root, argv, environment) {
  const child = spawn("node", [path.join(root, "lib", "ovai.mjs"), "--root", root, ...argv], {
    env: environment,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });

  return new Promise((resolve) => child.on("close", (status) => resolve({ status, stdout, stderr })));
}

const PATIENCE = 50;
const BREATH = 100;

// Wait for something to become true, answering with whatever it produced. Returns null when it
// never did, so a caller can say what was being waited for.
export async function waitFor(attempt) {
  for (let tries = 0; tries < PATIENCE; tries += 1) {
    const found = await attempt();
    if (found !== null && found !== undefined && found !== false) {
      return found;
    }
    await new Promise((resolve) => setTimeout(resolve, BREATH));
  }
  return null;
}

// The cookie a browser signed in to the instance at this address sends.
export function pageCookie(root, address) {
  return `openovai-page-${new URL(address).port}=${sessionKey(root)}`;
}

export async function get(url, headers = {}) {
  const answered = await fetch(url, { headers });
  return { status: answered.status, body: await answered.text() };
}

export async function post(url, body) {
  const answered = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: answered.status, body: await answered.text() };
}

export async function waitForHealth(url) {
  return waitFor(async () => {
    try {
      const answered = await get(`${url}/health`);
      return answered.status === 200 ? answered : null;
    } catch {
      return null;
    }
  });
}

// The address the server printed for itself.
// A row of the server's log as a check reads it: without its moment, since a check is about what
// was said — the moment's shape is checked once, where the row's is.
export function sansMoment(row) {
  return row.slice(row.indexOf(" ") + 1);
}

export async function waitForAddress(child) {
  return waitFor(() => /http:\/\/127\.0\.0\.1:\d+/.exec(child.output)?.[0] ?? null);
}

// A key to sign releases with, made by ssh-keygen in `directory`: the private key's file, and the
// allowed_signers line that pins it, for a test instance's lib/RELEASE_KEYS.
export function aSigningKey(directory, name = "release-key") {
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, name);
  fs.rmSync(file, { force: true });
  fs.rmSync(`${file}.pub`, { force: true });
  spawnSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", name, "-f", file]);
  const [type, blob] = fs.readFileSync(`${file}.pub`, "utf8").trim().split(/\s+/);
  return { file, line: `openovai-release namespaces="openovai-release" ${type} ${blob}\n` };
}

// A signature over `bytes`, made the way the release workflow makes one.
export function signWith(key, bytes) {
  const file = path.join(path.dirname(key.file), `signed-${crypto.randomUUID()}`);
  fs.writeFileSync(file, bytes);
  spawnSync("ssh-keygen", ["-Y", "sign", "-q", "-f", key.file, "-n", "openovai-release", file]);
  const armored = fs.readFileSync(`${file}.sig`, "utf8");
  fs.rmSync(file, { force: true });
  fs.rmSync(`${file}.sig`, { force: true });
  return armored;
}

// A release, served the way GitHub serves one.
//
// What an instance asks for: what the latest release is, and the files attached to it — the
// package, SHA256SUMS naming it, and its signature by `key`. The package is made with tar from a
// real directory, wrapped in one directory — the shape `git archive --prefix` makes and the reason
// the update strips one level off. A check against a hand-made shape would prove the update could
// read something nobody serves.
//
// The release also names a `tarball_url`, as every GitHub release does, and counts every time it is
// asked for (`asked`): an update must never take it. `change` alters what is served after signing —
// `{ pack }` swaps the package, `{ signed: false }` attaches no signature.
//
// No release is ever published from here. This is what makes the whole path checkable without one.
export function serveRelease(tree, tag, key, change = {}) {
  const archive = spawnSync("tar", ["-czf", "-", "-C", path.dirname(tree), path.basename(tree)], {
    maxBuffer: 64 * 1024 * 1024,
  }).stdout;
  const name = `openovai-${tag.replace(/^v/, "")}.tar.gz`;
  const sums = `${crypto.createHash("sha256").update(archive).digest("hex")}  ${name}\n`;
  const files = new Map([
    [name, change.pack ?? archive],
    ["SHA256SUMS", Buffer.from(sums)],
  ]);
  if (change.signed !== false) {
    files.set("SHA256SUMS.sig", Buffer.from(signWith(key, sums)));
  }
  const asked = { tarball: 0 };

  const server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    const base = `http://127.0.0.1:${server.address().port}`;
    if (url.pathname === "/releases/latest") {
      const body = JSON.stringify({
        tag_name: tag,
        tarball_url: `${base}/tarball`,
        assets: [...files.keys()].map((file) => ({ name: file, browser_download_url: `${base}/download/${file}` })),
      });
      response.writeHead(200, { "content-type": "application/json" });
      response.end(body);
      return;
    }
    if (url.pathname === "/tarball") {
      asked.tarball += 1;
      response.writeHead(200, { "content-type": "application/gzip" });
      response.end(archive);
      return;
    }
    const file = url.pathname.startsWith("/download/") ? files.get(url.pathname.slice("/download/".length)) : undefined;
    if (file !== undefined) {
      response.writeHead(200, { "content-type": "application/octet-stream" });
      response.end(file);
      return;
    }
    response.writeHead(404).end();
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        latest: `http://127.0.0.1:${server.address().port}/releases/latest`,
        asked,
        close: () => server.close(),
      });
    });
  });
}

// ------------------------------------------------------------------------------- the stylesheet

// The page's <style> block, read as rules rather than as text: one entry per rule in source
// order, `{ selector, media, keyframes, declarations }`, where `media` is the query the rule sits
// under, `keyframes` the animation a keyframe rule belongs to (each null otherwise) and
// `declarations` maps each property to its value. A regex over the stylesheet text says whether a
// string is present; this says which rule carries which value, which is what a check on a token
// table or on a stray colour needs. The page is read by the browser and never here, so the parser
// covers what the page writes — comments, plain rules, one level of @media and of @keyframes — and
// throws on anything else rather than reading it as something it is not.
export function styleRules(source) {
  const opened = source.indexOf("<style>");
  const closed = source.indexOf("</style>", opened);
  if (opened === -1 || closed === -1) throw new Error("the page has no <style> block");
  const css = source.slice(opened + "<style>".length, closed).replace(/\/\*[\s\S]*?\*\//g, "");

  const rules = [];
  const parse = (text, media, keyframes) => {
    let rest = text;
    for (;;) {
      const open = rest.indexOf("{");
      if (open === -1) {
        if (rest.trim() !== "") throw new Error(`text outside any rule: "${rest.trim().slice(0, 40)}"`);
        return;
      }
      const head = rest.slice(0, open).trim();
      const close = blockEnd(rest, open);
      const body = rest.slice(open + 1, close);
      if (head.startsWith("@")) {
        if (media !== null || keyframes !== null) throw new Error(`a nested block under "${head}"`);
        if (head.startsWith("@media")) parse(body, head.slice("@media".length).trim(), null);
        else if (head.startsWith("@keyframes")) parse(body, null, head.slice("@keyframes".length).trim());
        else throw new Error(`unsupported block: "${head}"`);
      } else {
        if (body.includes("{")) throw new Error(`a nested block under "${head}"`);
        const declarations = {};
        for (const piece of body.split(";")) {
          const line = piece.trim();
          if (line === "") continue;
          const colon = line.indexOf(":");
          if (colon === -1) throw new Error(`not a declaration under "${head}": "${line}"`);
          declarations[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
        }
        rules.push({ selector: head, media, keyframes, declarations });
      }
      rest = rest.slice(close + 1);
    }
  };
  parse(css, null, null);
  return rules;
}

// The index of the brace that closes the block opened at `open`, counting nested ones.
function blockEnd(text, open) {
  let depth = 0;
  for (let at = open; at < text.length; at += 1) {
    if (text[at] === "{") depth += 1;
    else if (text[at] === "}" && (depth -= 1) === 0) return at;
  }
  throw new Error("an unclosed block in the stylesheet");
}
