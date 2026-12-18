// The server: one process that hosts every session, serves the page and serves the tools.
//
// Everything that reaches a session goes through here and is framed here. The page's words
// become `<user>` frames; what one session says to another becomes `<message from="Name">`; what
// the server itself has to say becomes `<server-event>`. The server is the only writer to any
// session's stdin (session.mjs) and the only thing that frames, so a session always knows who is
// speaking and nothing inside a body can pose as a frame (frames.mjs).
//
// Every caller is known by a secret and nothing else. A session calls its tools at
// `/mcp/<secret>`, where the secret was minted for its process at spawn and dies with it; the
// server resolves it to a seat and a role and never reads a name out of a path, a body or an
// argument. The page is known by the session cookie its browser carries on every call. A call with
// a secret the server does not know — never issued, revoked with a dead process, the session key on
// the MCP path or no cookie on a page route — is answered with one uniform 401 and nothing else
// happens.
//
// The page itself is served only to a browser signed in with the session cookie (signin.mjs); a
// browser gets it from a one-time link the command prints. Only the page's own assets (`GET
// /dialog.mjs` and its siblings, the manifest, the icons) and `GET /health` are open: what the page
// imports carries nothing of the instance, and `ovai status` has to be able to ask whether anything
// is running. All are served on the loopback address only.
//
// The page is told what happens as it happens, on one stream (`GET /events`, events.mjs): a row
// appended, a question parked or answered, a seat started or gone, a quota reading, the
// instance stopping.

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as checkpoint from "./checkpoint.mjs";
import { SERVER, append, delivered, read, readTail } from "./conversation.mjs";
import { publish, subscribe } from "./events.mjs";
import { HOST, START_PATIENCE, logFile, record } from "./runtime.mjs";
import { respond } from "./mcp.mjs";
import { answeredInput } from "./dialog.mjs";
import { acceptRule, allow, answerRule, askedFor, answer as settle, inside, offersNoRule, parkRule, parked, refuse, ruleAskedFor, rulesPending, shapeOf } from "./permissions.mjs";
import { answerFrom } from "../plugins.mjs";
import { index as knowledgeIndex, validate as knowledgeValidate } from "../knowledge.mjs";
import { DeskError, LEADER, LISTS, OWN_ACCOUNT_RULES, POOL, WORKER, allowAsked, archiveFor, defaultOf, deskFile, deskTitle, hire as openDesk, introduction, isModel, isName, ledgerLine, modelFile, modelFor, nextName, retire as closeDesk, ruleAsked, ruleRemoved, sameRule, seatRuleAsked, seatRuleRemoved, seatRules, headerFields, saveDesk, statusFile, writeDeskHeader, writeModel } from "../desks.mjs";
import { TURN_PATIENCE, autoState, closedAs, control, end, interrupt, isClosing, isSeat, keystroke, recordOf, resume, running, runningSeats, sayFor, seats, setAuto, setRules, setStyle, waiting } from "./session.mjs";
import { aboutSeat, adminTold, arm, changeSettings, closeWorker, deliver, heldLine, isParking, parkRoom, returnAwaiting, rereadConfig, runsGoing, setWake, settingsIn, settingsNow, showRules, startSeat, undelivered, speechOn, wakeOf } from "./lifecycle.mjs";
import { GOING, runsOf } from "../runs.mjs";
import { fullName, log, tool as toolRow, wallClock } from "./log.mjs";
import * as quota from "./quota.mjs";
import * as releases from "./releases.mjs";
import * as status from "./status.mjs";
import * as usage from "./usage.mjs";
import * as speech from "./speech.mjs";
import * as voice from "./voice.mjs";
import { messageFrame, serverEvent, userFrame } from "./frames.mjs";
import { PEER_SEND_TOOL, PEER_TOOL, attachPeers, isPeerCard, peerPressed, peerSendTool, peerTool } from "./peers.mjs";
import { PRODUCT } from "./panels.mjs";
import { localAt, references } from "./refs.mjs";
import { resolve } from "./secrets.mjs";
import { COOKIE_AGE, isSession, sessionKey, takeLink } from "./signin.mjs";
import { WORKTREE, capture as captureDiff, clearCaptures, diffFile, diffView, unknownDiff } from "./diff.mjs";
import { HEADERS as VIEW_HEADERS, openOnDesktop, openable, signIn as signInView, themeHead, unknown as unknownView, view, withViewable } from "./view.mjs";
import { ignoreDefault, rulesMissing } from "../seed.mjs";
import { PRIVATE_FILE } from "../private.mjs";
import { readSettings } from "../settings.mjs";
import { version } from "../version.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PAGE = path.join(HERE, "page.html");
// What the page imports and links, served open beside it, since a module import carries no
// bearer: the five modules that decide what is drawn (a dialog, the panels, a row, a reference, a
// stamp), the markdown parser, the manifest's icons. Each holds nothing but a rendering; none reads
// the instance. The manifest is served beside them, with the instance's name in it (sendManifest).
const ASSETS = Object.freeze({
  "/dialog.mjs": { file: path.join(HERE, "dialog.mjs"), type: "text/javascript; charset=utf-8" },
  "/clock.mjs": { file: path.join(HERE, "clock.mjs"), type: "text/javascript; charset=utf-8" },
  "/panels.mjs": { file: path.join(HERE, "panels.mjs"), type: "text/javascript; charset=utf-8" },
  "/render.mjs": { file: path.join(HERE, "render.mjs"), type: "text/javascript; charset=utf-8" },
  "/refs.mjs": { file: path.join(HERE, "refs.mjs"), type: "text/javascript; charset=utf-8" },
  "/marked.mjs": { file: path.join(HERE, "marked.mjs"), type: "text/javascript; charset=utf-8" },
  "/md.css": { file: path.join(HERE, "md.css"), type: "text/css; charset=utf-8" },
  "/view.css": { file: path.join(HERE, "view.css"), type: "text/css; charset=utf-8" },
  "/theme.js": { file: path.join(HERE, "theme.js"), type: "text/javascript; charset=utf-8" },
  "/view.js": { file: path.join(HERE, "view.js"), type: "text/javascript; charset=utf-8" },
  "/diff.css": { file: path.join(HERE, "diff.css"), type: "text/css; charset=utf-8" },
  "/diff.js": { file: path.join(HERE, "diff.js"), type: "text/javascript; charset=utf-8" },
  "/voice-worklet.js": { file: path.join(HERE, "voice-worklet.js"), type: "text/javascript; charset=utf-8" },
  "/icons/192.png": { file: path.join(HERE, "icons", "192.png"), type: "image/png" },
  "/icons/192-asking.png": { file: path.join(HERE, "icons", "192-asking.png"), type: "image/png" },
  "/icons/512.png": { file: path.join(HERE, "icons", "512.png"), type: "image/png" },
  "/icons/512-maskable.png": { file: path.join(HERE, "icons", "512-maskable.png"), type: "image/png" },
});

const TOOLKIT = "openovai";

const LONGEST_MESSAGE = 100_000;

const UNKNOWN = { error: "unknown secret" };

function sendJson(response, status, body, headers = {}) {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(text),
    ...headers,
  });
  response.end(text);
}

// The cookie the session key travels in (signin.mjs): named by the port, since two instances on this
// machine share one address's cookies.
function cookieName(port) {
  return `openovai-page-${port}`;
}

// Every value sent under the name, in the order the browser sent them. Cookies are not kept apart
// by port, so a page on another port of this address can set one of the same name, and with a
// longer path the browser sends it first.
function cookiesOf(request, named) {
  const name = `${named}=`;
  return String(request.headers.cookie ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(name))
    .map((part) => part.slice(name.length));
}

function cookieOf(request, named) {
  return cookiesOf(request, named)[0] ?? null;
}

// Whether the browser holds the session key (signin.mjs) in the page's cookie.
function signedIn(instance, port, request) {
  return isSession(instance.root, cookiesOf(request, cookieName(port)));
}

function sessionCookie(instance, port) {
  return `${cookieName(port)}=${sessionKey(instance.root)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${COOKIE_AGE}`;
}

// The theme the page keeps, which it also sets as a cookie named by the port (page.html), so the
// page and the view are drawn in it from the first paint: the storage it is kept in is not sent.
function themeOf(request, port) {
  return cookieOf(request, `openovai-theme-${port}`);
}

// The policy the page is sent with. A row is HTML the page did not write (render.mjs), so what runs
// inline is the page's own scripts and style, each by the digest of its text as page.html holds
// it, and nothing else: no handler and no tag a row brought with it. The rest comes from the page's
// own origin, as the file view's does (view.mjs).
function pagePolicy(template) {
  const digests = { script: [], style: [] };
  for (const [, tag, text] of template.matchAll(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    digests[tag].push(`'sha256-${crypto.createHash("sha256").update(text).digest("base64")}'`);
  }
  return [
    "default-src 'none'",
    `script-src 'self' ${digests.script.join(" ")}`,
    `style-src 'self' ${digests.style.join(" ")}`,
    "connect-src 'self'",
    "img-src 'self'",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

// `GET /`. With a link's token: taken once (signin.mjs), and the browser signed in by the cookie and
// sent on to the plain address, so the token leaves the address bar. With the cookie: the page. With
// neither, or a link already used or out of time and no cookie: where a link comes from. That answer carries
// nothing of the instance but its command, which /health already says.
function sendRoot(instance, port, request, response, url) {
  const theme = themeOf(request, port);
  if (url.searchParams.has("token")) {
    const taken = takeLink(instance.root, url.searchParams.get("token"));
    // A link already used, opened again from the history by a browser it signed in, goes to the
    // page like the plain address; it signs nobody in.
    if (!taken && !signedIn(instance, port, request)) {
      sendSignIn(instance, response, theme);
      return;
    }
    response.writeHead(303, {
      location: "/",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      ...(taken ? { "set-cookie": sessionCookie(instance, port) } : {}),
    });
    response.end();
    return;
  }
  if (!signedIn(instance, port, request)) {
    sendSignIn(instance, response, theme);
    return;
  }
  sendPage(instance, request, response, port);
}

function sendSignIn(instance, response, theme) {
  const bytes = Buffer.from(signInView(theme, `${path.join(instance.root, "bin", "ovai")} url`));
  response.writeHead(401, { ...VIEW_HEADERS, "content-length": bytes.length });
  response.end(bytes);
}

// The page, with the session cookie set again so that it runs 400 days from the last load, and drawn
// in the theme its own cookie names, from the first paint. Nothing in it is a credential: the
// cookie is, and no script reads it. Read on every request rather than once, so that an updated
// toolkit serves its updated page.
function sendPage(instance, request, response, port) {
  const template = fs.readFileSync(PAGE, "utf8");
  if (!template.includes(themeHead("light"))) {
    throw new Error("the page has no theme head to draw its theme in");
  }
  const page = Buffer.from(template.replace(themeHead("light"), themeHead(themeOf(request, port))));
  response.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "content-length": page.length,
    "content-security-policy": pagePolicy(template),
    "set-cookie": sessionCookie(instance, port),
  });
  response.end(page);
}

// One file of the instance, read-only (view.mjs), for a page that holds the cookie; anybody else
// is told where to open it from. Read, never written.
const VIEW_ROUTE = /^\/view\/(.+)$/;

function sendView(instance, port, request, response, encoded) {
  const theme = themeOf(request, port);
  let answer;
  if (!signedIn(instance, port, request)) {
    answer = { status: 401, page: unknownView(theme) };
  } else {
    let wanted = null;
    try {
      wanted = decodeURIComponent(encoded);
    } catch {}
    answer = wanted === null ? { status: 404, page: unknownView(theme) } : view(instance.root, wanted, theme, `${PRODUCT} ${shownRoot(instance.root)}`);
  }
  const bytes = Buffer.from(answer.page);
  response.writeHead(answer.status, { ...VIEW_HEADERS, "content-length": bytes.length });
  response.end(bytes);
}

// A diff the `diff` tool captured (diff.mjs), for a page that holds the cookie, gated as the file
// view is: `/diff/<id>` is the page, `/diff/<id>/<n>` the body of its file n, fetched when shown.
// Anybody else is told where to open it from. Read, never written: no revision comes from here.
const DIFF_ROUTE = /^\/diff\/([^/]+)(?:\/(\d+))?$/;

function sendDiff(instance, port, request, response, id, number) {
  const theme = themeOf(request, port);
  let status;
  let body;
  if (!signedIn(instance, port, request)) {
    status = 401;
    body = number === undefined ? unknownDiff(theme) : "";
  } else if (number === undefined) {
    ({ status, page: body } = diffView(instance.root, id, theme, `${PRODUCT} ${shownRoot(instance.root)}`));
  } else {
    ({ status, body } = diffFile(instance.root, id, Number(number)));
  }
  const bytes = Buffer.from(body);
  response.writeHead(status, { ...VIEW_HEADERS, "content-length": bytes.length });
  response.end(bytes);
}

// A web page, an image or a directory of the instance, opened by the desktop's opener (view.mjs) — a
// web page in the browser, an image in the image viewer, a directory in the file manager — as a
// double click in a file manager opens it: the one route that starts a program on this machine. It
// changes something, so it takes only a POST that names one of the server's own origins and carries
// the cookie; the path must be one `openable` passes, a web page, an image or a directory by its real
// path. Anything else is refused and nothing is opened.
const OPEN_ROUTE = /^\/open\/(.+)$/;

async function sendOpen(instance, port, request, response, encoded) {
  if (request.headers.origin === undefined) {
    sendJson(response, 403, { error: "not an origin this server takes changes from" });
    return;
  }
  if (!signedIn(instance, port, request)) {
    sendJson(response, 401, { error: "Open this file from a link on the ovai page." });
    return;
  }
  let wanted = null;
  try {
    wanted = decodeURIComponent(encoded);
  } catch {}
  const found = wanted === null ? { ok: false, status: 404, why: "There is no file at this path in the instance." } : openable(instance.root, wanted);
  if (!found.ok) {
    sendJson(response, found.status, { error: found.why });
    return;
  }
  const opened = await openOnDesktop(found.real);
  if (!opened.ok) {
    log("unopened", null, null, `${wanted}: ${opened.why}`);
    sendJson(response, 502, { error: opened.why });
    return;
  }
  response.writeHead(204);
  response.end();
}

function sendAsset(response, { file, type }) {
  const bytes = fs.readFileSync(file);
  response.writeHead(200, {
    "content-type": type,
    "content-length": bytes.length,
  });
  response.end(bytes);
}

// The instance's root as its name says it: the home directory as `~`, since the name is read at a
// glance and the home is the one part of it that says nothing. A name, not a path to open.
export function shownRoot(root, home = os.homedir()) {
  return root === home || root.startsWith(`${home}${path.sep}`) ? `~${root.slice(home.length)}` : root;
}

// The installed app's name is the page's title, so a launcher tells apart the apps of two
// instances on one machine.
function sendManifest(response, root) {
  const manifest = JSON.parse(fs.readFileSync(path.join(HERE, "manifest.webmanifest"), "utf8"));
  const bytes = Buffer.from(JSON.stringify({ ...manifest, name: `${PRODUCT} ${shownRoot(root)}` }, null, 2));
  response.writeHead(200, {
    "content-type": "application/manifest+json; charset=utf-8",
    "content-length": bytes.length,
  });
  response.end(bytes);
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > LONGEST_MESSAGE) {
        reject(new Error("that message is too long"));
        request.destroy();
      }
    });
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });
}

// ------------------------------------------------------------------------------------- the gate

const TOOL_ROUTE = /^\/mcp\/([^/]+)$/;

const EVENTS_ROUTE = "/events";

// How often the server looks at the account's usage while a page is looking, in milliseconds.
export const USAGE_TICK = 5_000;

// Who is calling: a session, from the secret in the MCP path; the page, from the session cookie
// (signin.mjs) the browser carries on every call, the event stream's included; or nobody. The two
// kinds never cross: the session key is not in the session map, so it resolves to nothing on the
// MCP path, and a session's secret is never the key, so it is nothing as a cookie.
function whoIs(instance, port, request, url) {
  const calling = TOOL_ROUTE.exec(url.pathname);
  if (calling !== null) {
    return resolve(calling[1]);
  }
  return signedIn(instance, port, request) ? { page: true } : null;
}

// ------------------------------------------------------------------------------- starting a seat

// A seat's process is started in lifecycle.mjs and nowhere else: the Leader by whatever is
// addressed to it, a Worker by `hire` and by its own restart. Re-exported for the suite.
export { startSeat };

export { end as endSeat };

// --------------------------------------------------------------------------------- delivering

// How a turn ended, when that was not with words, is drawn by `deliver` (lifecycle.mjs) for every
// frame it hands in, whoever sent it: nothing here draws it again.

// One waiting frame, as the Stopped row and the refusal of a stop name it.
function waitingOne(next) {
  return next.kind === "message" ? `message from ${next.from}`
    : next.kind === "peer" ? `message from the peer ${next.from}`
    : next.kind === "user" ? "line from the User"
    : `${next.event} event from the Server`;
}

// After a stop: how many frames wait and what they are — the User's own line, a message from a
// seat, or an event of the chat's — each with the time it was told, so a seat that is busy again
// at once is seen to be busy with something older than the press. One goes in as itself; more go
// in as one turn, named in the order they go in.
function stoppedLine(waits) {
  if (waits.length === 0) {
    return "Stopped; nothing waiting";
  }
  const named = waits.map((next) => `${waitingOne(next)} (${quota.hhmm(next.at)})`);
  return waits.length === 1 ? `Stopped; 1 waiting, next: ${named[0]}` : `Stopped; ${waits.length} waiting, going in as one: ${named.join(", ")}`;
}

// What the User typed onto a panel. The words are the User's own turn to that seat, and when the
// seat is a Worker the Leader is told the fact — once, as a server event — so nothing has to be
// reported by hand. A frame held by the quota gate is said so on the panel, once, with when the
// window resets; the reply lands when it eventually goes.
//
// The User's line goes in with what waits on the seat — messages, events — in the order it all
// arrived, and the whole of it in one turn the moment the seat is free: a seat with a backlog
// reads the User's line in the same write as the backlog, never after working through it.
function typed(instance, seat, text, { voice: spoken = false, unheard = 0 } = {}) {
  const root = instance.root;
  // The row waits on the panel until the frame it became is written to the process — behind the
  // turn under way, or a closed window — and reads delivered from then on.
  // Every reference in the line that names a row on this panel goes in after it, the whole row,
  // resolved against the rows as they stood before the line. Who wrote it is a name a session
  // knows: a row stores the seat, "Server", or "user" for the User's own, which is the User's name.
  const rows = read(root, seat);
  const refs = references(rows, rows.length, text)
    .filter(({ index }) => index !== null)
    .map(({ to, index }) => ({
      to,
      from: rows[index].from === "user" ? instance.config.user : rows[index].from,
      at: localAt(rows[index].at),
      text: String(rows[index].text ?? ""),
    }));
  const index = append(root, seat, { from: "user", text, ...(spoken ? { voice: true } : {}) });
  const told = deliver(instance, seat, userFrame(text, refs, { voice: spoken, unheard }), { written: () => delivered(root, seat, index) });
  if (told.refused !== undefined) {
    // A seat with no process, or a Leader the chat could not spawn: the second is refused in a
    // sentence of its own, saying what fetches the claude it runs on, and that is the row.
    append(root, seat, { from: SERVER, text: told.refused === "no process" ? `${seat} has no process` : told.refused, failed: true });
  }

  let leaderTold = false;
  if (seat !== instance.config.leader) {
    const leader = instance.config.leader;
    append(root, leader, { from: "user", typedTo: seat, text });
    // The references go with it, resolved against the Worker's rows: the Leader's panel has none of them.
    const woken = deliver(instance, leader, serverEvent("user-typed", { who: seat }, text, refs));
    leaderTold = woken.refused === undefined;
  }

  return {
    delivered: told.delivered === true,
    ...(told.held === undefined ? {} : { held: told.held }),
    ...(seat === instance.config.leader ? {} : { leaderTold }),
  };
}

// --------------------------------------------------------------------------------------- tools

// Which roles each tool is offered to. A tool not offered to the caller's role is not listed and
// answers a call with its refusal, which is what keeps a session from reaching for what is not
// its to use.
const OFFERED_TO = {
  message: [LEADER, WORKER],
  tell_user: [LEADER],
  room: [LEADER, WORKER],
  index: [LEADER, WORKER],
  validate: [LEADER, WORKER],
  write_desk: [LEADER, WORKER],
  diff: [LEADER, WORKER],
  confirm_status: [LEADER],
  done: [WORKER],
  restart_session: [LEADER],
  stop_session: [LEADER],
  stop_worker: [LEADER],
  restart_worker: [LEADER],
  park: [LEADER],
  hire: [LEADER],
  retire: [LEADER],
  permission: [LEADER],
  remove_rule: [LEADER],
  settings: [LEADER],
  wake: [LEADER],
  peer: [LEADER],
  peer_send: [LEADER],
};

// What write_desk adds to its answer when it finds the desk past the instance's desk limit: the
// copy the server saved, and what to do. Archiving, not shrinking: no size is named to get under,
// and when most of the desk is still open, the answer is a higher limit, not another round.
const KB = (bytes) => `${Math.round(bytes / 1024)} KB`;
export const BODY_DESK_LIMIT = ({ seat, role, user, leader, size, limit, saved }) =>
  `Your desk is ${KB(size)}, past the desk limit of ${KB(limit)} (desk.limit in openovai.json). The server saved it whole as ${saved}, so nothing on it can be lost. Archive what current work no longer needs: a closed topic leaves the desk, what is worth knowing again goes into knowledge/ first, then a line at most stays. Keep open topics and standing decisions word for word. If most of the desk is still open, ${role === LEADER ? `tell ${user} to raise the limit` : `tell ${leader}, so ${user} can raise the limit,`} rather than archive again. There is no size to reach: you are told again only once the desk has been below the limit and passes it again. The copies beside desks/${seat}/STATE.md are your own history: search them when you are asked about the past, and never steer current work by them.`;

// What `tell_user` answers when the User is typing or dictating on the Leader's panel and the
// call was kept back (speaking, session.mjs): not a refusal, since the turn goes on.
export const NOT_SHOWN = (user) =>
  `Not shown: ${user} is typing or dictating on your panel, so this reached neither the panel nor the speaker. Do not send it again now. Keep it, and after ${user}'s line answer that line together with what you meant to say here, as it stands with the new words. If ${user} stops with no line sent, it is shown as it is once the typing has been quiet, and you are told.`;

// Once per crossing of the desk limit, upward: a write that finds the desk at or past it, after
// one that found it below — or the first since the server started — saves the whole desk beside
// itself, then answers with the warning; every write that finds it below clears the mark. The mark
// is the server's memory, so a desk still past the limit when the server starts again is told
// once more, with a copy of its own. Null when there is nothing to say.
function pastDeskLimit(instance, caller) {
  const over = (instance.desksOver ??= new Set());
  const { limit } = settingsIn(instance.config).desk;
  let size;
  try {
    size = fs.statSync(deskFile(instance.root, caller.seat)).size;
  } catch {
    return null;
  }
  if (size < limit) {
    over.delete(caller.seat);
    return null;
  }
  if (over.has(caller.seat)) {
    return null;
  }
  const saved = saveDesk(instance.root, caller.seat, (instance.clock ?? Date.now)());
  if (saved === null) {
    return null;
  }
  over.add(caller.seat);
  return BODY_DESK_LIMIT({ seat: caller.seat, role: caller.role, user: instance.config.user, leader: instance.config.leader, size, limit, saved });
}

// The completion of a restart or a stop: the desk must have been written since the server asked,
// or since this turn began; then the process is marked, answered, and ended on the server's clock
// — stdin closed, so the harness ends after the running turn, taken down after TURN_PATIENCE.
function endOwn(instance, caller, ending, answer) {
  const record = recordOf(caller.seat);
  if (record === undefined) {
    return { refused: "you have no process" };
  }
  if (record.ending !== null) {
    return { refused: "already ending" };
  }
  // A stop reads nothing more: what waits would be answered unread. A restart carries the queue to
  // its successor, so only a stop is refused. The session ends its turn, reads what waited, stops.
  const waits = ending === "stop" ? waiting(caller.seat) : [];
  if (waits.length > 0) {
    return { refused: `${waits.length} waiting: ${waits.map(waitingOne).join(", ")} — end your turn to read ${waits.length === 1 ? "it" : "them"}, then stop` };
  }
  const since = Math.max(record.askedAt ?? 0, record.turnBegan ?? 0);
  if (record.deskWrittenAt === null || record.deskWrittenAt < since) {
    return { refused: "write your desk first (write_desk)" };
  }
  const asked = isClosing(record.askedWhy) ? closedAs(record.askedWhy) : record.askedWhy;
  record.ending = ending === "stop" ? (asked === "restart" ? "stop" : (asked ?? "stop")) : ending;
  record.endedItself = true;
  // After this answer has gone back: the tool result travels its own connection, but a process
  // whose stdin closed first could end before reading it.
  setImmediate(() => {
    end(caller.seat, TURN_PATIENCE);
  });
  return { text: answer };
}

// The Leader's order to close one Worker: refused as a value in the order the tool says, else the
// close is under way and the answer says what happens next.
function closeOrder(instance, args, why) {
  const name = args?.name;
  if (!isName(name)) {
    return { refused: `${JSON.stringify(name)} is not a name here` };
  }
  if (name === instance.config.leader) {
    return { refused: `${name} is the Leader` };
  }
  if (!fs.existsSync(deskFile(instance.root, name))) {
    return { refused: `${name} has no desk here` };
  }
  if (!running(name)) {
    return { refused: `${name} is not running` };
  }
  if (instance.stopping === true) {
    return { refused: "the server is stopping" };
  }
  if (isParking()) {
    return { refused: "the room is parking" };
  }
  if (recordOf(name).ending !== null) {
    return { refused: `${name} is already ending` };
  }
  const deadline = args?.deadline;
  if (deadline !== undefined && (!Number.isInteger(deadline) || deadline < 5)) {
    return { refused: "deadline is a whole number of seconds, at least 5" };
  }
  const given = closeWorker(instance, name, why, { interrupt: args?.interrupt === true, deadline: deadline ?? null });
  const then = why === "restart" ? "a successor starts on its desk" : "its desk stays";
  return {
    text: `${name} is told to write its desk and goes when that turn is over; ${then}. With no desk written within ${given} s of reading this, it goes with the desk as it is. You are told with a stopped event.`,
  };
}

// What a closing order takes: the Worker, and how hard.
const CLOSE_ORDER = {
  type: "object",
  properties: {
    name: { type: "string", description: "The Worker, running." },
    interrupt: { type: "boolean", description: "Interrupt its turn first. Default false: it is told when the turn it is on is over." },
    deadline: { type: "integer", minimum: 5, description: "Seconds its desk may take, counted from when it reads the order. Default: 300 with interrupt, the instance's park.deadline without." },
  },
  required: ["name"],
  additionalProperties: false,
};

// The tools a caller is served, with the caller bound into every one of them: a tool never reads
// who is calling from its arguments, because the server already knows.
export function toolsFor(instance, caller) {
  const offered = (name) => OFFERED_TO[name].includes(caller.role);
  const root = instance.root;

  return [
    {
      name: "message",
      description:
        "Say something to another session here. Give it who to say it to and what to say; it comes back as soon as they have it, and whatever they say back arrives later as a message from them.",
      inputSchema: {
        type: "object",
        properties: {
          to: { type: "string", description: "who to say it to" },
          text: { type: "string", description: "what to say" },
          ...(caller.role === LEADER
            ? {
                checkpoint: {
                  type: "integer",
                  minimum: 1,
                  description:
                    "for an order to a Worker: after this many tool calls the server tells the Worker to report where it stands and carry on, and tells you; replaces a checkpoint still pending",
                },
                urgent: {
                  type: "boolean",
                  description:
                    "for special cases only: the message reaches the Worker in the middle of its turn, at its next tool call, as a line the User types does; without it a message waits for the turn to end",
                },
              }
            : {}),
        },
        required: ["to", "text"],
      },
      offered: offered("message"),
      async run(args) {
        if (!offered("message")) {
          return { refused: "message is not offered to you" };
        }
        const to = args?.to;
        const text = args?.text;
        const calls = args?.checkpoint;
        const urgent = args?.urgent;
        if (!isName(to)) {
          return { refused: `nobody called ${to} works here` };
        }
        if (typeof text !== "string" || text.trim() === "") {
          return { refused: "a message needs some text" };
        }
        // A checkpoint is the Leader's to set, on an order to a Worker — the one seat that is not
        // the Leader's own, which is refused below as it is for any message.
        if (calls !== undefined && caller.role !== LEADER) {
          return { refused: "a checkpoint is the Leader's to set" };
        }
        if (calls !== undefined && !(Number.isInteger(calls) && calls >= 1)) {
          return { refused: "a checkpoint is a whole number of calls, at least 1" };
        }
        // So is urgent: a word into a Worker's turn under way, which no Worker may put into
        // another's, nor into the Leader's.
        if (urgent !== undefined && caller.role !== LEADER) {
          return { refused: "urgent is the Leader's to set" };
        }
        // The call is a row on the caller's own log — who it went to, the words, and what
        // became of it — written once, as soon as that is known: `refused` when a rule stopped
        // it before anything was attempted, `not sent` when it was attempted and nobody could
        // take it, `sent` once the seat has it. A message with no name to go to, or nothing in
        // it, is no message and leaves no row.
        if (!isSeat(instance, to)) {
          append(root, caller.seat, { from: caller.seat, to, text, outcome: "not sent", why: `nobody called ${to} works here` });
          return { refused: `nobody called ${to} works here` };
        }
        if (to === caller.seat) {
          append(root, caller.seat, { from: caller.seat, to, text, outcome: "refused", why: "that is you" });
          return { refused: "that is you" };
        }
        const told = deliver(instance, to, messageFrame(caller.seat, text, { urgent: urgent === true }));
        if (told.refused !== undefined) {
          append(root, caller.seat, { from: caller.seat, to, text, outcome: "not sent", why: `${to} has no process` });
          return { refused: `${to} has no process` };
        }
        // A message that went is one thing on two logs, under one id: the page takes a click on
        // the line the Worker's panel draws for it to the row the Leader's panel draws for it.
        if (calls !== undefined) {
          checkpoint.set(to, calls);
        }
        const msg = crypto.randomUUID();
        const marked = urgent === true ? { urgent: true } : {};
        append(root, caller.seat, { from: caller.seat, to, text, outcome: "sent", msg, ...marked });
        append(root, to, { from: caller.seat, to, text, msg, ...marked });
        // A word between two Workers is heard by the Leader the way a line the User types on a
        // Worker's panel is: a row on the Leader's panel — `<sender> → <addressee>` and the words,
        // under the same id, so a click on either Worker's line finds it — and a server event on
        // the Leader's next turn. Told, not asked: nothing waits on the Leader, and the addressee
        // has its message already. A message to or from the Leader is heard already.
        const leader = instance.config.leader;
        if (caller.seat !== leader && to !== leader) {
          append(root, leader, { from: caller.seat, to, text, msg, overheard: true });
          deliver(instance, leader, serverEvent("overheard", { from: caller.seat, to }, text));
        }
        // The call comes back the moment the seat has the message: the caller's turn goes on,
        // and what the addressee says at the end of its own turn is its own — on its panel, and
        // for whoever it wants to reach, a message the other way. Nobody's turn is held for
        // anybody else's. A message held by the quota gate goes when the window resets.
        //
        // A message whose session ended before reading it goes back to whoever sent it: a row on
        // the sender's panel, and the words as they were, in an event on its next turn. A Leader
        // that is not running is started by it; a Worker with none is not, and `deliver` drops the
        // event with a row in the log.
        told.answered.then((reply) => {
          // A sender whose desk was filed away while its message waited is told nothing: a row
          // would open desks/<Name>/ again under a name just freed, as on the addressee's side.
          if (reply.unread !== true || !fs.existsSync(deskFile(root, caller.seat))) {
            return;
          }
          append(root, caller.seat, { from: SERVER, text: undelivered(to, reply.of), failed: true });
          // A stopping server starts nobody for it: the row is what is left.
          if (instance.stopping !== true || running(caller.seat)) {
            deliver(instance, caller.seat, serverEvent("undelivered", { to }, text));
          }
        });
        if (told.held !== undefined) {
          return { text: `${to} has it. ${heldLine(told.held)}` };
        }
        return { text: `sent to ${to}` };
      },
    },
    // The Leader's words by a call: a row on its panel the same as a text it writes, said the
    // moment the call is made. `spoken` is what the page reads aloud with it, with Speech on; it
    // never goes alone (sayFor). While the User types or dictates on the panel, the call is kept
    // back and its answer says so (NOT_SHOWN): the Leader does not talk over the User.
    {
      name: "tell_user",
      description:
        'Put a message on your panel. The User reads `text` there as a reply, word for word. `spoken`, only in a turn marked speak="true", is what the page reads aloud with it: never shown, and never sent without `text`. Do not write the same words again as plain text.',
      inputSchema: {
        type: "object",
        properties: {
          text: { type: "string", description: "The message, in Markdown, as the User is to read it." },
          spoken: { type: "string", description: 'Only in a turn marked speak="true": one to four short sentences the page reads aloud with the text.' },
        },
        required: ["text"],
        additionalProperties: false,
      },
      offered: offered("tell_user"),
      run(args) {
        if (!offered("tell_user")) {
          return { refused: "tell_user is not offered to you" };
        }
        const told = sayFor(caller.seat, args?.text, args?.spoken);
        if (told.refused !== undefined) {
          return { refused: told.refused };
        }
        return { text: told.kept === true ? NOT_SHOWN(instance.config.user) : "On the panel." };
      },
    },
    {
      name: "room",
      description: "Who works here: every seat, its role, what it runs on, whether it is running, the long runs it has going (`ovai run`), and which one is you.",
      inputSchema: { type: "object", properties: {} },
      offered: offered("room"),
      run() {
        if (!offered("room")) {
          return { refused: "room is not offered to you" };
        }
        const going = runsGoing(instance);
        return {
          text: JSON.stringify({
            seats: seats(instance).map((seat) => ({
              ...aboutSeat(instance, seat),
              runs: going.filter((run) => run.seat === seat.name).map(({ name, started }) => ({ name, started })),
              you: seat.name === caller.seat,
            })),
            standing: quota.standing(),
          }),
        };
      },
    },
    // Knowledge: the notes under `knowledge/`, read through these two and written with the file
    // tools every seat already has. Neither holds anything between calls — both read the directory
    // as it stands, so a note edited a moment ago is a note the next call sees. `index` says what
    // is there and judges none of it; `validate` judges all of it and says what to fix.
    {
      name: "index",
      description:
        "`index()` — the header: how many notes, when the directory last changed, every tag with its count, and files that could not be read. Call it first, to learn which tags exist before you search or write.\n`index(tags)` — matches on tags only: a note is returned when it carries at least one of the given tags. Each result is one note: filename, its tags, its summary. Notes carrying more of the given tags come first. Filenames and summaries are not searched; for words, grep `knowledge/`.",
      inputSchema: {
        type: "object",
        properties: {
          tags: { type: "array", items: { type: "string" }, description: "Tags to match: a note carrying any one of them is returned. Left out, the header." },
        },
        additionalProperties: false,
      },
      offered: offered("index"),
      run(args) {
        if (!offered("index")) {
          return { refused: "index is not offered to you" };
        }
        return { text: knowledgeIndex(root, args?.tags) };
      },
    },
    {
      name: "validate",
      description:
        "Check every note under `knowledge/` against the contract: the head's four fields and nothing else, a summary, at least three lowercase hyphenated tags with no duplicates, sources that are paths from the instance root or URLs or `<user>`, a date that is not in the future, and a lowercase hyphenated filename. One line per problem, saying the rule it breaks, and a count at the end; when there is nothing to fix, the count alone. It checks the whole directory rather than one note, and it changes nothing. Call it after you write or edit a note, and fix what it reports before you go on.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      offered: offered("validate"),
      run() {
        if (!offered("validate")) {
          return { refused: "validate is not offered to you" };
        }
        return { text: knowledgeValidate(root) };
      },
    },
    // The diff view's capture (diff.mjs): what changed in a repository between two sides, kept for
    // 24 hours and drawn at the link it answers with.
    {
      name: "diff",
      description:
        `Capture a diff of a git repository of the instance and get a link that shows it on the ovai page: side by side or unified, one file at a time, syntax-highlighted. Give exact revisions: when the User says it in words ("ovai work from last week", "r24 vs r26"), resolve them with git first — tags, branches, and \`git log --since/--until\` on the commits' own dates — and name the commits. \`to\` may be "${WORKTREE}": the working tree, with uncommitted changes and new untracked files. It captures the file list and both sides of every file at this moment; the capture is kept for 24 hours, and a later look needs a new capture. Answers with the link, /diff/<id>, which opens from a reply as a markdown link, e.g. [r24 vs r26](/diff/<id>).`,
      inputSchema: {
        type: "object",
        properties: {
          repository: { type: "string", description: "The repository, by its path from the instance root, e.g. projects/openovai." },
          from: { type: "string", description: "The old side: a revision git names exactly — a commit id, a tag or a branch. Never one that starts with -." },
          to: { type: "string", description: `The new side: a revision as for from, or "${WORKTREE}" for the working tree.` },
        },
        required: ["repository", "from", "to"],
        additionalProperties: false,
      },
      offered: offered("diff"),
      async run(args) {
        if (!offered("diff")) {
          return { refused: "diff is not offered to you" };
        }
        const made = await captureDiff(root, args);
        return made.ok ? { text: made.text } : { refused: made.why };
      },
    },
    {
      name: "write_desk",
      description: `Write the header of your own desk, desks/<you>/STATE.md: title (one line, up to 120 characters — what you are on) and status (one line, up to 80 characters, no |). The header is line 1 and the server's; everything below it is yours, edited in place with the file tools like any other file, and this call leaves it exactly as it stands. Edit the body first, then call this: it is what says the desk is current, and ${
        caller.role === WORKER
          ? "when your session is closing, it is what lets it close: the session ends when the turn you called this in is over"
          : "restart_session and stop_session refuse until it was called since the event that asked, or since this turn"
      }. Refused: an empty title or status, a newline in either, a | in status, any other key.`,
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string", description: "What you are on, one line, up to 120 characters." },
          status: { type: "string", description: "Where it stands, one line, up to 80 characters, no |." },
        },
        required: ["title", "status"],
        additionalProperties: false,
      },
      offered: offered("write_desk"),
      run(args) {
        if (!offered("write_desk")) {
          return { refused: "write_desk is not offered to you" };
        }
        const fields = headerFields(args ?? {});
        if (fields.refused !== undefined) {
          return fields;
        }
        const record = recordOf(caller.seat);
        const written = writeDeskHeader(root, caller.seat, fields);
        if (written === null) {
          return { refused: `you have no desk file at desks/${caller.seat}/STATE.md` };
        }
        if (record !== undefined) {
          record.deskWrittenAt = (instance.clock ?? Date.now)();
        }
        const past = pastDeskLimit(instance, caller);
        // The header is a line of a file the seat's Claude Code has read, so the seat's next result
        // may carry Claude Code's notice that the file changed on disk. Said here, that notice is
        // this write: no reason to read the desk again, and never words for the seat's panel.
        const notice = "Your next result may say this file changed on disk since you last read it: that is this write, expected; do not read the desk again for it, and never repeat the notice as your words.";
        return { text: `desk header written: desks/${caller.seat}/STATE.md (title and status; the body as it stands). ${notice}${past === null ? "" : `\n\n${past}`}` };
      },
    },
    {
      name: "confirm_status",
      description: `Say that your status, desks/${caller.seat}/STATUS.md, is current. The server reads the file as it stands at this call and shows it to the User on your panel, stamped with the time of the call, until your next call: an edit you have not confirmed shows nothing. Edit the file with the file tools first when it is out of date; the call alone confirms it unchanged. Beside the stamp the User sees whether anything has reached you since. Refused: no STATUS.md, or an empty one.`,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      offered: offered("confirm_status"),
      run() {
        if (!offered("confirm_status")) {
          return { refused: "confirm_status is not offered to you" };
        }
        const refused = status.confirm(root, caller.seat, (instance.clock ?? Date.now)());
        if (refused !== null) {
          return { refused };
        }
        return { text: `status confirmed: desks/${caller.seat}/STATUS.md as it stands now is what the User sees` };
      },
    },
    {
      name: "restart_session",
      description:
        "End your process and start a successor on your desk. Write your desk with write_desk first: this refuses until the desk was written since the event that asked (context) or since this turn began. Whatever is queued for you goes to the successor, which starts from the desk. After it answers, nothing you say changes what happens.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      offered: offered("restart_session"),
      run() {
        if (!offered("restart_session")) {
          return { refused: "restart_session is not offered to you" };
        }
        return endOwn(instance, caller, "restart", "restarting; your successor starts from your desk");
      },
    },
    {
      name: "stop_session",
      description:
        "End your process and its panel; your desk stays. Write your desk with write_desk first: this refuses until the desk was written since the event that asked (quota-low, idle, park) or since this turn began. It also refuses while a message, a line of the User's or an event waits for you: end your turn to read it, then stop again. After it answers, nothing you say changes what happens.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      offered: offered("stop_session"),
      run() {
        if (!offered("stop_session")) {
          return { refused: "stop_session is not offered to you" };
        }
        return endOwn(instance, caller, "stop", "stopping; your desk stays");
      },
    },
    {
      name: "done",
      description:
        "Say that the work you were given is done and you are ready to close: the Leader is told, with the note if you give one, and decides whether you stop. It is not the report — that still goes as a message — and it ends nothing: keep your desk current, and when you are told your session is closing, write it once more.",
      inputSchema: {
        type: "object",
        properties: {
          note: { type: "string", description: "One line, up to 200 characters: what is done." },
        },
        additionalProperties: false,
      },
      offered: offered("done"),
      run(args) {
        if (!offered("done")) {
          return { refused: "done is not offered to you" };
        }
        const note = args?.note ?? "";
        if (typeof note !== "string" || note.includes("\n") || note.length > 200) {
          return { refused: "note is one line, up to 200 characters" };
        }
        const leader = instance.config.leader;
        // Its report went out before this: a checkpoint reached on the way to the close would only
        // ask for it again, behind a session about to end. A new order sets a new one.
        checkpoint.clear(caller.seat);
        deliver(instance, leader, serverEvent("done", { who: caller.seat }, note === "" ? undefined : note));
        return { text: `${leader} is told you are done` };
      },
    },
    {
      name: "stop_worker",
      description:
        "Stop one Worker: it is told its session is closing, writes its desk, and goes when that turn is over — never in the middle of one, unless interrupt is true, which cuts the turn it is on first. It goes with its desk as it is when the deadline passes with no desk written. Answers at once; you are told with a stopped event when it has gone. Refused: a name that is not one; the Leader's own name; a name with no desk; a Worker not running or already ending; while the room is parking; while the server is stopping.",
      inputSchema: CLOSE_ORDER,
      offered: offered("stop_worker"),
      run(args) {
        if (!offered("stop_worker")) {
          return { refused: "stop_worker is not offered to you" };
        }
        return closeOrder(instance, args, "stop");
      },
    },
    {
      name: "restart_worker",
      description:
        "Restart one Worker on its desk: as stop_worker, and then a successor starts from the desk, with whatever was queued for the Worker. For a Worker whose context is past the wrap-up size, at a moment that suits its work. Answers at once; you are told with a stopped event when the successor has started. Refused as stop_worker is.",
      inputSchema: CLOSE_ORDER,
      offered: offered("restart_worker"),
      run(args) {
        if (!offered("restart_worker")) {
          return { refused: "restart_worker is not offered to you" };
        }
        return closeOrder(instance, args, "restart");
      },
    },
    {
      name: "park",
      description:
        "Park the room: every running Worker is told its session is closing and writes its desk (interrupted first when interrupt is true), and this waits until each has gone or the deadline (seconds, at least 5; the instance's park.deadline when not given) passes, ending at the deadline whoever has not. Answers who stopped and who was ended, with when each desk was written. Then write your own desk and call stop_session, which is refused while something waits for you, such as a report that arrived during the park: end your turn to read it, then stop again. Refused: while a park is under way; while the server is stopping.",
      inputSchema: {
        type: "object",
        properties: {
          interrupt: { type: "boolean", description: "Interrupt every Worker's turn before telling it. Default false." },
          deadline: { type: "integer", minimum: 5, description: "Seconds to wait before ending whoever has not stopped." },
        },
        additionalProperties: false,
      },
      offered: offered("park"),
      async run(args) {
        if (!offered("park")) {
          return { refused: "park is not offered to you" };
        }
        if (instance.stopping === true) {
          return { refused: "the server is stopping" };
        }
        const interruptFirst = args?.interrupt === true;
        const deadline = args?.deadline;
        if (deadline !== undefined && (!Number.isInteger(deadline) || deadline < 5)) {
          return { refused: "deadline is a whole number of seconds, at least 5" };
        }
        return parkRoom(instance, { interrupt: interruptFirst, deadline: deadline ?? null });
      },
    },
    {
      name: "hire",
      description:
        "Start a Worker on a desk. Called with no name, the Worker is called by the next free name of the roster — with every name on it held by a desk, a made-up Dev and three digits, and the answer says how many desks are stopped; a name is for starting somebody who has a desk again — somebody who stopped — on it, panel log kept. Model when not the usual one, as \"model\" or \"model/effort\" (\"opus\", \"sonnet/low\"): the effort is the reasoning effort Claude Code runs at (low, medium, high, xhigh, max), and with none written Claude Code picks its own; \"+advisor\" at the end (\"sonnet/low+opus\") starts it with that stronger model as its advisor, one it may consult, which must rank at or above its own model; an alias such as \"opus\" runs the newest model of that name the pinned Claude Code ships, so a newer one arrives with Claude Code's update, and a full id such as \"claude-opus-5-5\" pins that one version, only for a task that needs exactly it; on a desk somebody had, a model given replaces the desk's, and left out, the desk's stands. Refused: a name that is not one (a letter, then up to 31 letters, digits, _ or -); already running; while the quota gate holds hires (from the first stage of a window, until it resets); while the server is stopping; a name whose panel log exists without a desk.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Who to start again, when somebody who has a desk. Left out, the roster says who the new Worker is." },
          model: { type: "string", description: "The model, when not the usual one: \"model\", \"model/effort\" or either with \"+advisor\", e.g. \"opus\", \"sonnet/low\" or \"sonnet/low+opus\". An alias runs the newest model of that name; a full id such as \"claude-opus-5-5\" pins one version, only for a task that needs exactly it. On a desk somebody had, it replaces the desk's model." },
        },
        additionalProperties: false,
      },
      offered: offered("hire"),
      run(args) {
        if (!offered("hire")) {
          return { refused: "hire is not offered to you" };
        }
        const model = args?.model ?? null;
        // Named nobody, the roster names the Worker: the least recently used free name.
        let name = args?.name;
        if (name === undefined) {
          try {
            name = nextName(root);
          } catch (error) {
            if (error instanceof DeskError) {
              return { refused: error.message };
            }
            throw error;
          }
        } else if (!isName(name)) {
          return { refused: `${JSON.stringify(name)} is not a name here` };
        }
        if (model !== null && !isModel(model)) {
          return { refused: `${JSON.stringify(model)} is not a model identifier` };
        }
        if (name === instance.config.leader) {
          return { refused: `${name} is the Leader` };
        }
        if (running(name)) {
          return { refused: `${name} is already running` };
        }
        if (instance.stopping === true) {
          return { refused: "the server is stopping" };
        }
        const held = quota.holdsHire(model ?? modelFor(root, name, instance.config));
        if (held !== null) {
          return { refused: `held: quota (${held.window} resets ${held.resets})` };
        }
        const hadDesk = fs.existsSync(deskFile(root, name));
        // The model the desk named before this hire's word replaced it — null when it named none —
        // put back when the start fails, so a hire that never ran leaves the desk as it found it.
        let kept;
        if (!hadDesk) {
          try {
            openDesk(root, name, model);
          } catch (error) {
            if (error instanceof DeskError) {
              return { refused: error.message };
            }
            throw error;
          }
        } else if (model !== null) {
          // Back on the desk it had, on the model given now: the Leader's word replaces the one
          // the desk was hired on before. Left out, the desk's own stands.
          kept = fs.existsSync(modelFile(root, name)) ? fs.readFileSync(modelFile(root, name), "utf8") : null;
          writeModel(root, name, model);
        }
        try {
          startSeat(instance, name);
        } catch (error) {
          if (kept === null) {
            fs.rmSync(modelFile(root, name), { force: true });
          } else if (kept !== undefined) {
            fs.writeFileSync(modelFile(root, name), kept);
          }
          throw error;
        }
        const runs = modelFor(root, name, instance.config);
        // The row that says a session began — the log had the stop and not the start. What the
        // Worker runs on, and whether this is a new desk or somebody back on the one they had,
        // which is the question the desk was tested for a line above. After the process is
        // started, so a hire that refused writes none.
        log("hired", name, null, `${runs} on ${hadDesk ? "the desk it had" : "a new desk"}`);
        // A name the roster had to make up: every name on its list is held by a desk, and the
        // Leader is the one who can free them.
        if (args?.name === undefined && !POOL.includes(name)) {
          const stopped = seats(instance).filter((seat) => seat.name !== instance.config.leader && !running(seat.name)).length;
          return { text: `${name} started on the desk desks/${name} (${runs}). Every name on the roster is held by a desk, so this one is made up; ${stopped} of those desks are stopped Workers: retire the ones nothing open names.` };
        }
        return { text: `${name} started on the desk desks/${name} (${runs})` };
      },
    },
    // The other end of a hire: a Worker whose round is done leaves the room, and its name goes
    // back to the roster. The desk is filed, never deleted — desks.mjs moves the directory whole
    // — and the seat is gone from the room and the page the moment it is, since both read desks/.
    {
      name: "retire",
      description:
        "File a stopped Worker's desk away: desks/<Name>/ is moved whole — the desk, the conversation, the persona, the model when one was named — under archive/<day>-<Name>-<slug of the final title>/, the rule that let the Worker write there is withdrawn, the seat leaves the room and the page, and the name is free for the roster again. For a stopped Worker that nothing open names, once knowledge/ holds what its desk knew. Refused: a name that is not one; the Leader's own name; a name with no desk; a Worker still running (stop it first: stop_worker, or park); a Worker with a run going (`ovai run`), until it ends or is stopped; while the server is stopping.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Whose desk to file away: a Worker that has stopped." },
        },
        required: ["name"],
        additionalProperties: false,
      },
      offered: offered("retire"),
      run(args) {
        if (!offered("retire")) {
          return { refused: "retire is not offered to you" };
        }
        const name = args?.name;
        if (!isName(name)) {
          return { refused: `${JSON.stringify(name)} is not a name here` };
        }
        if (name === instance.config.leader) {
          return { refused: `${name} is the Leader` };
        }
        if (!fs.existsSync(deskFile(root, name))) {
          return { refused: `${name} has no desk here` };
        }
        if (running(name)) {
          return { refused: `${name} is running; stop it first` };
        }
        // A run's directory is on the desk, and a desk filed away is history: nobody would be told.
        const going = runsOf(root, name).filter((run) => run.state === GOING);
        if (going.length > 0) {
          return { refused: `${name} has ${going.length === 1 ? "a run" : "runs"} going: ${going.map((run) => run.name).join(", ")}. Wait for its end, or stop it in a shell: ovai run --stop ${name}/${going[0].name}` };
        }
        const untold = runsOf(root, name).filter((run) => !run.told);
        if (untold.length > 0) {
          return { refused: `${name} has ${untold.length === 1 ? "a run" : "runs"} whose end is not told yet: ${untold.map((run) => run.name).join(", ")}. It comes to you within a minute; retire ${name} after it` };
        }
        if (instance.stopping === true) {
          return { refused: "the server is stopping" };
        }
        // What it ran on, read while the desk is still there: the model a desk names is the
        // desk's, and once it is filed the name answers with the workspace's default instead.
        const ran = modelFor(root, name, instance.config);
        const { at, where } = archiveFor(root, name);
        closeDesk(root, name, at);
        log("retired", name, null, `${ran}, filed under ${where}`);
        // A frame the quota gate held for the seat would be written to a panel that no longer
        // exists when the window resets — and a row on it would open desks/<Name>/ again, a
        // conversation left behind under a name just freed. A message that waited for the seat's
        // next start goes back to its sender instead: that start will not come.
        quota.drop(name);
        returnAwaiting(name);
        // The name is free for somebody new, whose desk starts below any limit.
        instance.desksOver?.delete(name);
        // A rule asked for the seat and not pressed yet goes with the desk: pressed later, it
        // would be written for the name just freed, and the next Worker given it would start with it.
        const leader = instance.config.leader;
        const dropped = rulesPending(leader).filter((pending) => pending.for === name);
        for (const pending of dropped) {
          answerRule(leader, pending.id);
        }
        if (dropped.length > 0) {
          showRules(instance, leader);
        }
        // The page draws the seats the snapshot lists and drops the rest, so the panel goes now
        // rather than at the next reload.
        publish("snapshot", snapshot(instance));
        return { text: `${name} filed under ${where}${dropped.length === 0 ? "" : `; the ${dropped.length === 1 ? "card" : "cards"} asked for ${name} went with the desk, unanswered: ${dropped.map((pending) => pending.rule).join(", ")}`}` };
      },
    },
    // What the instance may do is settled in words, and the words are the User's: the Leader asks
    // with this, the User presses, the press is written for every session by the one writer
    // (postPermission below) and reaches the Leader as an event. The tool never writes a rule.
    {
      name: "permission",
      description:
        "Ask the User, on your panel, to settle one rule for the whole instance: rule is a Claude Code permission rule as its reference spells it - Bash(word:*) or Bash(git push:*) for a command by prefix, Bash(the whole command) for one command exactly (a program by its path, env, a pipe side or find -exec each need that), Edit(/dir/**) or Read(/dir/**) for a directory under the instance root, Read(//dir/**) for a directory outside it, WebFetch(domain:host) for a host, WebSearch, mcp__server__tool or mcp__server__* for a server's tools, Agent(Name) for a subagent, or a bare tool name for every use of it - and why is what the User reads beside it. The card has Allow, Deny and Ask; the press is written for every session, current and future, applies at each session's next call, and reaches you as a server-event of type permission. A rule already held in one list is moved by the press, and the card says where it stands now. To take a rule out of every list, call remove_rule. With for, a Worker's name, the rule is for that seat alone: the card names the seat and its task and has Allow and Deny, Allow writes it in .claude/seat-rules.json, never in the instance's lists, and hands it to that seat at once and at every start; it goes when the desk is retired. Called with no rule, answers every rule the instance holds, every seat's own rules, and every card still pending, each with its kind. Refused: a for that is the Leader or a name with no desk; a rule already allowed for that seat; a rule without why; a rule Claude Code would not read (a path on Write, Glob or NotebookEdit, mcp__* or any glob before the server's name, a star in the middle of a command, a path outside the instance for anything but Read); a rule already pending; one of the held rules that keep the file tools away from the instance's own settings, login and page keys.",
      inputSchema: {
        type: "object",
        properties: {
          rule: { type: "string", description: "The rule, as Claude Code's reference spells it: Bash(word:*), Bash(the whole command), Edit(/dir/**), Read(/dir/**), Edit(/dir/file) or Read(/dir/file) for one file, Read(//dir/**), WebFetch(domain:host), WebSearch, mcp__server__tool, Agent(Name), or a bare tool name." },
          why: { type: "string", description: "What the User reads beside it." },
          for: { type: "string", description: "A Worker's name: the rule is for that seat alone, for its task, and goes when its desk is retired. Leave it out for a rule for the whole instance." },
        },
        additionalProperties: false,
      },
      offered: offered("permission"),
      run(args) {
        if (!offered("permission")) {
          return { refused: "permission is not offered to you" };
        }
        const rule = args?.rule;
        const why = args?.why;
        if (rule === undefined && why === undefined) {
          return { text: JSON.stringify(rulesHeld(instance, caller.seat)) };
        }
        if (typeof rule !== "string" || rule.trim() === "") {
          return { refused: "rule is the rule to settle, in Claude Code's shape" };
        }
        if (typeof why !== "string" || why.trim() === "") {
          return { refused: "say why: the User reads it on the button" };
        }
        const accepted = acceptRule(rule.trim(), root);
        if (accepted === null) {
          return { refused: `${rule} is not a rule Claude Code reads: Bash(word:*) or Bash(the whole command), Edit(/dir/**) or Read(/dir/**) under the instance root, Edit(/dir/file) or Read(/dir/file) for one file there, Read(//dir/**) outside it, WebFetch(domain:host), WebSearch, mcp__server__tool, Agent(Name), or a bare tool name` };
        }
        // A rule for one Worker's task: allowed for that seat alone, or not at all.
        if (args?.for !== undefined) {
          const seat = args.for;
          const refused = seatRefusal(instance, seat);
          if (refused !== null) {
            return { refused };
          }
          if (seatRules(root, seat).some((held) => sameRule(held, accepted))) {
            return { refused: `${accepted} is already allowed for ${seat}` };
          }
          // Claude Code reads deny before ask and ask before allow, whoever holds the allow: a
          // rule the instance denies or asks about would be written for the seat and change nothing.
          const over = listsHolding(root, accepted).find((list) => list === "deny" || list === "ask");
          if (over !== undefined) {
            return { refused: `${accepted} is in the instance's ${over} list, and ${over} wins over a rule for one seat: ${seat}'s call would still be ${over === "deny" ? "refused" : "asked on a card"}. Ask for it without for to move it, or remove_rule it first` };
          }
          if (rulesPending(caller.seat).some((pending) => pending.rule === accepted && pending.for === seat)) {
            return { refused: `${accepted} is already asked for ${seat} on your panel` };
          }
          const id = parkRule(caller.seat, { rule: accepted, why: why.trim(), from: caller.seat, turn: turnOf(caller.seat), for: seat, task: deskTitle(root, seat) }, (instance.clock ?? Date.now)());
          showRules(instance, caller.seat);
          return { text: `asked on your panel: ${accepted} for ${seat} (${id})` };
        }
        // A rule already held is asked like any other, and the press moves it: the card says where
        // it stands now. The account's own denies stay where they are: only the User moves those.
        const now = listsHolding(root, accepted);
        if (now.length > 0 && OWN_ACCOUNT_RULES.includes(accepted)) {
          return { refused: ownAccount(accepted) };
        }
        if (rulesPending(caller.seat).some((pending) => pending.rule === accepted && pending.for === undefined)) {
          return { refused: `${accepted} is already asked on your panel` };
        }
        const id = parkRule(caller.seat, { rule: accepted, why: why.trim(), from: caller.seat, turn: turnOf(caller.seat), ...(now.length === 0 ? {} : { now }) }, (instance.clock ?? Date.now)());
        showRules(instance, caller.seat);
        return { text: `asked on your panel: ${accepted} (${id})${now.length === 0 ? "" : `, ${now.map((list) => SETTLED_AS[list]).join(" and ")} now`}` };
      },
    },
    // Taking a rule back is the User's too: the Leader asks with this, the card shows what the
    // instance's files say about the rule, and the press is written by postPermission below.
    {
      name: "remove_rule",
      description:
        "Ask the User, on your panel, to take one rule out of the instance's settings: rule exactly as `permission` with no rule lists it, and why is what the User reads beside it. The card shows the list that holds it and the line .claude/allowed.md has for it, with Remove and Keep; the press reaches you as a server-event of type permission, decision remove or keep, and a removed rule stops applying at every session's next call. One of ovai's default rules that is removed is not offered again after an update. With for, a Worker's name, one of that seat's own rules comes out at once, with no card, and the seat is handed the shorter list. To move a rule to another list, call `permission` with it instead. Refused: a rule without why; a rule none of the lists holds; a rule already asked on your panel; one of the rules that keep the file tools away from the instance's own settings, login and page keys, which only the User removes, by hand.",
      inputSchema: {
        type: "object",
        properties: {
          rule: { type: "string", description: "The rule exactly as the settings hold it, as `permission` with no rule lists it." },
          why: { type: "string", description: "What the User reads beside it." },
          for: { type: "string", description: "The Worker the rule was allowed for, to take one of that seat's own rules out: at once, with no card." },
        },
        additionalProperties: false,
      },
      offered: offered("remove_rule"),
      run(args) {
        if (!offered("remove_rule")) {
          return { refused: "remove_rule is not offered to you" };
        }
        const rule = typeof args?.rule === "string" ? args.rule.trim() : "";
        const why = args?.why;
        if (rule === "") {
          return { refused: "rule is the rule to take out, exactly as the settings hold it" };
        }
        if (typeof why !== "string" || why.trim() === "") {
          return { refused: "say why: the User reads it on the button" };
        }
        // A seat's rule comes out at once, with no card: taking a grant back from one Worker asks
        // nothing of anybody, and the seat is handed the shorter list straight away.
        if (args?.for !== undefined) {
          const seat = args.for;
          const refused = seatRefusal(instance, seat);
          if (refused !== null) {
            return { refused };
          }
          const left = seatRuleRemoved(root, { seat, rule, session: caller.seat, call: why, day: new Date().toISOString().slice(0, 10) });
          if (left === null) {
            return { refused: `${rule} is not allowed for ${seat} - permission with no rule says what is held` };
          }
          setRules(seat, left);
          // No card, so a row: the User sees the rule go on the Leader's panel.
          append(root, caller.seat, { from: SERVER, text: `Removed for ${seat}: ${rule} — ${why.trim()}` });
          return { text: `removed ${rule} for ${seat}; ${left.length === 0 ? "it holds no rule of its own now" : `it holds ${left.join(", ")}`}` };
        }
        if (OWN_ACCOUNT_RULES.includes(rule)) {
          return { refused: ownAccount(rule) };
        }
        // Compared as written, with no reading of its shape: what is taken out is whatever the file
        // holds, a rule written by hand that no card would offer included.
        const now = listsHolding(root, rule);
        if (now.length === 0) {
          return { refused: `${rule} is in none of the lists - permission with no rule says what is held` };
        }
        if (rulesPending(caller.seat).some((pending) => pending.rule === rule && pending.for === undefined)) {
          return { refused: `${rule} is already asked on your panel` };
        }
        // The ledger's line for each list that holds it: a rule held twice may have been asked for
        // in one list and written by hand in the other.
        const ledger = now.map((list) => ledgerLine(root, rule, list)).filter((line) => line !== null);
        const born = defaultOf(rule);
        const id = parkRule(
          caller.seat,
          { kind: "remove", rule, why: why.trim(), from: caller.seat, turn: turnOf(caller.seat), now, ...(ledger.length === 0 ? {} : { ledger }), ...(born === null ? {} : { default: born.why, bornIn: born.list }) },
          (instance.clock ?? Date.now)(),
        );
        showRules(instance, caller.seat);
        return { text: `asked on your panel: remove ${rule} (${id})` };
      },
    },
    // openovai.json is denied to every session's file tools, since the server takes it while it
    // runs; the Leader changes it on the User's words with this, and the answer is the telling: the
    // config event a save by hand brings is not sent for a change the Leader made itself.
    {
      name: "settings",
      description:
        "Change this instance's settings in openovai.json, on the User's words: change maps each setting, named as the config event names it (idle.force, desk.limit, quota.5h, models.worker), to its new value, or to null for its default. The file is written whole in one step and the change applies at once, with no restart; a model applies from each seat's next start. The answer names what applied, and no config event follows. Called with no change, answers every setting as the server holds it now, with its default marked. Refused, with the file untouched: a key that is not a setting; a value of the wrong kind, said with what it takes; user, leader, port and auth, which the User changes by hand and which apply at `ovai restart`; a file that does not read as JSON.",
      inputSchema: {
        type: "object",
        properties: {
          change: {
            type: "object",
            description: 'Each setting to its new value, e.g. {"idle.force": 40, "quota.5h": [80, 90], "models.worker": "sonnet"}; null takes one back to its default.',
          },
        },
        additionalProperties: false,
      },
      offered: offered("settings"),
      run(args) {
        if (!offered("settings")) {
          return { refused: "settings is not offered to you" };
        }
        if (args?.change === undefined) {
          return { text: settingsNow(instance) };
        }
        const changed = changeSettings(instance, args.change);
        // A style the Leader set for itself is in its very next turn, not the tick after it.
        syncStyle(instance);
        return changed;
      },
    },
    // The Leader stopped with work waiting on a time — a quota window's reset, a hand-off the User
    // named — is started again by the server then; its panel line says when, and why.
    {
      name: "wake",
      description:
        "Ask the server to wake you at a time: at is hh:mm for its next coming, a date and time as YYYY-MM-DD hh:mm, or a quota window's key (5h, 7d) for that window's reset; why is what you are woken with, as a server-event of type wake, and what your panel line shows beside the time until then, in 60 characters or fewer. You are started for it when you are stopped. One wake-up at a time: a new call replaces it, cancel: true takes it back, and a park or a server stop forgets it. Called with nothing, answers the one set and the quota reset that will start you anyway. Refused: no why, or a longer one; a time that has passed; a window whose reset has not been read.",
      inputSchema: {
        type: "object",
        properties: {
          at: { type: "string", description: "hh:mm, YYYY-MM-DD hh:mm, or a quota window's key: 5h, 7d." },
          why: { type: "string", description: "What you are woken with and your panel line shows, in 60 characters or fewer." },
          cancel: { type: "boolean", description: "true takes the wake-up back." },
        },
        additionalProperties: false,
      },
      offered: offered("wake"),
      run(args) {
        if (!offered("wake")) {
          return { refused: "wake is not offered to you" };
        }
        return setWake(instance, args ?? {});
      },
    },
    // Programs outside this instance, paired with it: the Leader's alone, as everything a peer
    // says reaches the Leader only (lib/chat/peers.mjs).
    {
      ...PEER_TOOL,
      offered: offered("peer"),
      run(args) {
        if (!offered("peer")) {
          return { refused: "peer is not offered to you" };
        }
        return peerTool(instance, args ?? {}, { turn: turnOf(caller.seat) });
      },
    },
    {
      ...PEER_SEND_TOOL,
      offered: offered("peer_send"),
      run(args) {
        if (!offered("peer_send")) {
          return { refused: "peer_send is not offered to you" };
        }
        return peerSendTool(instance, args ?? {});
      },
    },
    ...instance.plugins.map((plugin) => ({
      name: plugin.name,
      description: plugin.description,
      inputSchema: plugin.inputSchema,
      async run(args) {
        return answerFrom(plugin.name, await plugin.run(args, { seat: caller.seat, role: caller.role, root, config: instance.config }));
      },
    })),
  ];
}

// How a settled rule is said: the list it is in, as a word the Leader can repeat to the User.
const SETTLED_AS = { allow: "allowed", deny: "denied", ask: "asked every time" };

// What the instance holds, for the tool called with no rule: the three lists as the settings
// hold them, each rule with the ledger's last line for it in that list when the ledger has one,
// and the dialogs still pending on the caller's panel, each with its kind — a rule to settle, a
// removal, or a default — since a pending removal is not a pending grant. A tool answer, never a
// procedure: nothing is tripped and no settings file is read by a session.
function rulesHeld(instance, seat) {
  const permissions = readSettings(instance.root).permissions ?? {};
  const listed = Object.fromEntries(
    LISTS.map((list) => [
      list,
      (Array.isArray(permissions[list]) ? permissions[list] : []).map((rule) => {
        const line = ledgerLine(instance.root, rule, list);
        return { rule, ...(line === null ? {} : { line }) };
      }),
    ]),
  );
  // Each seat's own rules, with the ledger's last line for each.
  const seats = Object.fromEntries(
    Object.entries(seatRules(instance.root)).map(([name, rules]) => [
      name,
      rules.map((rule) => {
        const line = ledgerLine(instance.root, rule, `allow for ${name}`);
        return { rule, ...(line === null ? {} : { line }) };
      }),
    ]),
  );
  return { ...listed, seats, pending: rulesPending(seat).map(({ kind, rule, why, for: forSeat }) => ({ kind, rule, why, ...(forSeat === undefined ? {} : { for: forSeat }) })) };
}

// The lists that hold one rule, in either spelling of a Bash prefix, in the order LISTS names them.
function listsHolding(root, rule) {
  const permissions = readSettings(root).permissions ?? {};
  return LISTS.filter((list) => Array.isArray(permissions[list]) && permissions[list].some((entry) => sameRule(entry, rule)));
}

// Why a rule cannot be for this seat, or null: it is a Worker with a desk.
function seatRefusal(instance, seat) {
  if (!isName(seat)) {
    return `for is a Worker's name, not ${JSON.stringify(seat)}`;
  }
  if (seat === instance.config.leader) {
    return `${seat} is the Leader: a rule for the Leader's own call is asked without for, for the whole instance`;
  }
  if (!fs.existsSync(deskFile(instance.root, seat))) {
    return `${seat} has no desk here`;
  }
  return null;
}

function ownAccount(rule) {
  return `${rule} keeps the file tools away from this instance's own settings, login and page keys - only the User changes it, by hand or in admin mode`;
}

// Every call of the instance's own tools is timed here, at the one place they are dispatched, so
// a slow call and a stuck seat can be told apart while watching: the log gets a `tool` row —
// the tool's full name, `in N ms`, or `failed in N ms: <why>` when it threw — under the id of the
// `called` row it answers, and the seat's panel gets a row
// of the chat's once a call took ten seconds or more, the same threshold as the wait on a card,
// in the milliseconds the log counts in. A call under that draws nothing: the row explains a gap,
// and there is none.
export const SLOW_SAID_FROM = 10000;
function timed(instance, seat, tools) {
  const clock = instance.clock ?? Date.now;
  return tools.map((tool) => ({
    ...tool,
    async run(args) {
      const began = clock();
      let failed = null;
      try {
        return await tool.run(args);
      } catch (error) {
        failed = error;
        throw error;
      } finally {
        const ms = clock() - began;
        toolRow(seat, fullName(TOOLKIT, tool.name), ms, failed);
        if (ms >= SLOW_SAID_FROM) {
          append(instance.root, seat, { from: SERVER, text: `The ${tool.name} tool took ${(ms / 1000).toFixed(1)} seconds` });
        }
      }
    },
  }));
}

async function postTool(instance, caller, request, response) {
  let asked;
  try {
    asked = JSON.parse(await readBody(request));
  } catch (error) {
    sendJson(response, 400, { error: error.message });
    return;
  }
  const { status, body } = await respond(asked, {
    name: TOOLKIT,
    version: version(instance.root) ?? "unknown",
    tools: timed(instance, caller.seat, toolsFor(instance, caller)),
  });
  if (body === null) {
    response.writeHead(status).end();
    return;
  }
  sendJson(response, status, body);
}

// --------------------------------------------------------------------------------- page routes

// The page flips one of the two auto-mode switches: `{ "who": "leader" | "workers", "on": bool }`.
// Every page is told, the one that pressed it included, so none draws a state of its own.
const AUTO_ROUTE = "/auto";
const AUTO_WHO = { leader: LEADER, workers: WORKER };

async function postAuto(request, response) {
  let who;
  let on;
  try {
    ({ who, on } = JSON.parse(await readBody(request)));
  } catch (error) {
    sendJson(response, 400, { error: error.message });
    return;
  }
  if (!Object.hasOwn(AUTO_WHO, who) || typeof on !== "boolean") {
    sendJson(response, 400, { error: "auto needs who (leader or workers) and on (true or false)" });
    return;
  }
  setAuto(AUTO_WHO[who], on);
  publish("auto", autoState());
  sendJson(response, 200, autoState());
}

// The page's click on the stamp of the Leader's status: the Leader is asked to check it, with an
// event that starts it when it has stopped, as any event to the Leader does. Nothing is asked
// before the first confirmation; a check already on its way is not asked twice; a check the Leader
// cannot be sent is not waited on, and is refused with 409, since a 503 tells the page the
// instance is stopping.
const STATUS_CHECK_ROUTE = "/status/check";

function postStatusCheck(instance, response) {
  const leader = instance.config.leader;
  if (status.statusOf(instance.root, leader)?.checking === true) {
    sendJson(response, 200, { asked: true });
    return;
  }
  if (!status.asked(instance.root, leader)) {
    sendJson(response, 409, { error: "there is no status to check yet" });
    return;
  }
  const sent = deliver(instance, leader, serverEvent(status.STATUS_CHECK, {}, status.BODY_STATUS_CHECK(instance.config.user, leader)));
  if (sent.refused !== undefined) {
    status.unasked(instance.root, leader);
    sendJson(response, 409, { error: sent.refused });
    return;
  }
  sendJson(response, 200, { asked: true });
}

// The page's restart and update. The server cannot start itself again, so it starts a process that
// outlives it — in a session of its own, detached, as `ovai start` starts the server — and that
// process runs what a person would type: `ovai restart`, or `ovai stop`, `ovai update` and
// `ovai start`, the start whatever came of the two before it, so a failed update still leaves a
// server. What it says joins runtime.log, after the server's own rows: the one place that says why
// no server came back. It runs without CLAUDE_CONFIG_DIR, which the server has: a process with
// this instance's home and no seat is a session of it to the machine (lib/running.mjs), and the
// stop would wait out its patience for the helper's own shell and then fail (measured in r27).
//
// Not on an instance on port 0: the server would come back on another port, which the open page
// cannot follow, its cookie being the port's. The page draws no button there (`restartable`).
const RESTART_ROUTE = "/restart";
const UPDATE_ROUTE = "/update";
const HELPER = {
  restart: '"$0" restart',
  update: '"$0" stop && "$0" update; "$0" start',
};
// What the helper started from here is doing, while it runs: a second press does not start another.
let helping = null;

// How long the page waits for a server before it says where to look, in seconds: the longest the
// commands wait before they give up — the stop on the park, the start on the server it started —
// 65 with the defaults. Nothing is added for an update's download, which no command bounds.
function helperPatience(instance) {
  const { park } = settingsIn(instance.config);
  return park.timeout + park.margin + START_PATIENCE / 1000;
}

function postHelper(instance, what, response) {
  // The stop the helper runs parks the room, and a park while one runs is refused at once: the
  // sessions still writing their desks would be ended without one.
  if (isParking()) {
    sendJson(response, 409, { error: `a ${what} waits while the room parks: the sessions are writing their desks` });
    return;
  }
  if (instance.config.port === 0) {
    sendJson(response, 409, { error: `a ${what} from the page needs a fixed port: on port 0 the server comes back on another one` });
    return;
  }
  if (helping !== null) {
    sendJson(response, 409, { error: `a ${helping} is already on its way` });
    return;
  }
  const env = { ...process.env };
  delete env.CLAUDE_CONFIG_DIR;
  const out = fs.openSync(logFile(instance.root), "a", PRIVATE_FILE);
  let child;
  try {
    child = spawn("sh", ["-c", HELPER[what], path.join(instance.root, "bin", "ovai")], { cwd: instance.root, env, detached: true, stdio: ["ignore", out, out] });
  } finally {
    fs.closeSync(out);
  }
  child.unref();
  helping = what;
  child.once("error", (error) => log("helper", null, null, `${what}: ${error.message}`));
  child.once("close", (code, signal) => {
    helping = null;
    log("helper", null, null, `${what}: ended, ${signal ?? `exit ${code}`}`);
  });
  log("helper", null, null, `${what}: pid ${child.pid}, ${HELPER[what]}`);
  const going = { what, patience: helperPatience(instance), log: logFile(instance.root) };
  publish("going", going);
  sendJson(response, 202, going);
}

// The page's reload: every running session is asked, over its pipe, to read its skills again and
// then its plugins, as /reload-skills and /reload-plugins would at a terminal — with
// `hold_on_cache_impact`, so a reload that would change the tools a conversation's prompt cache
// rests on is held rather than paid for (the session keeps the plugins it has). Each panel gets one
// row with what its session answered. A session that does not answer within RELOAD_PATIENCE is
// said to have not answered, and the next is asked.
const RELOAD_ROUTE = "/reload";
const RELOAD_PATIENCE = 10_000;

export function reloadLine(skills, plugins) {
  if (skills === null || plugins === null) return "Skills and plugins not reloaded: the session did not answer";
  const failed = [skills, plugins].find((answer) => answer.subtype !== "success");
  if (failed !== undefined) return `Skills and plugins not reloaded: ${failed.error}`;
  const errors = plugins.response?.error_count ?? 0;
  const counted = errors === 0 ? "" : ` (${errors} plugin error${errors === 1 ? "" : "s"}, in /plugin)`;
  if (plugins.response?.held === true) {
    return `Skills reloaded; plugins held, since loading them would change the tools this conversation's cache rests on — they load at the next start${counted}`;
  }
  return `Skills and plugins reloaded${counted}`;
}

// Whether a reload is under way: a second press while it is does nothing.
let reloading = false;

async function postReload(instance, response) {
  if (reloading) {
    sendJson(response, 409, { error: "a reload is already on its way" });
    return;
  }
  reloading = true;
  const asked = runningSeats();
  try {
    for (const seat of asked) {
      const skills = await control(seat, { subtype: "reload_skills" }, RELOAD_PATIENCE);
      const plugins = skills?.subtype === "success" ? await control(seat, { subtype: "reload_plugins", hold_on_cache_impact: true }, RELOAD_PATIENCE) : skills;
      const line = reloadLine(skills, plugins);
      log("reload", seat, null, line);
      append(instance.root, seat, { from: SERVER, text: line });
    }
  } finally {
    reloading = false;
  }
  sendJson(response, 200, { asked });
}

const SESSION_ROUTE = /^\/sessions\/([^/]+)\/(messages|message|paths|permissions|permission|stop|typing)$/;

async function postMessage(instance, seat, request, response) {
  let text;
  let spoken;
  let unheard;
  try {
    ({ text, voice: spoken, unheard } = JSON.parse(await readBody(request)));
  } catch (error) {
    sendJson(response, 400, { error: error.message });
    return;
  }
  if (typeof text !== "string" || text.trim() === "") {
    sendJson(response, 400, { error: "a message needs some text" });
    return;
  }
  // The voice mark is the Leader's only, where the button is; so is the count of the spoken
  // summaries the page did not play while the User was speaking, and only with Speech on.
  const leads = seat === instance.config.leader;
  const missed = leads && speechOn(instance.config) && Number.isInteger(unheard) && unheard > 0 ? unheard : 0;
  sendJson(response, 200, typed(instance, seat, text, { voice: spoken === true && leads, unheard: missed }));
}

// ---------------------------------------------------------------------------------------- voice

const VOICE_ROUTE = "/voice";
const VOICE_WARM_ROUTE = "/voice/warm";
const VOICE_INSTALL_ROUTE = "/voice/install";
const VOICE_CANCEL_ROUTE = "/voice/cancel";
const VOICE_SWITCH_ROUTE = "/voice/switch";

// The settings sheet's Dictation switch: `{ on }`, written to openovai.json as `voice.on`. Speech is
// independent of it and stays as it is.
async function postVoiceSwitch(instance, request, response) {
  let on;
  try {
    ({ on } = JSON.parse(await readBody(request)));
  } catch (error) {
    sendJson(response, 400, { error: error.message });
    return;
  }
  if (typeof on !== "boolean") {
    sendJson(response, 400, { error: "the switch is { on: true or false }" });
    return;
  }
  const written = changeSettings(instance, { "voice.on": on });
  if (written.refused !== undefined) {
    sendJson(response, 409, { error: written.refused });
    return;
  }
  syncVoice(instance);
  sendJson(response, 200, voice.state());
}

// The samples of one stretch, as bytes: refused past the longest stretch taken, whose bytes past
// that are read and dropped, so the page hears why.
function readSamples(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size <= voice.LONGEST_BYTES) chunks.push(chunk);
    });
    request.on("end", () => (size > voice.LONGEST_BYTES ? reject(new Error(`a stretch of dictation is ${voice.LONGEST_SECONDS} seconds at most`)) : resolve(Buffer.concat(chunks))));
    request.on("error", reject);
  });
}

// What Whisper is told to expect, read as each recording comes in (voice.wordList): the User, the
// Leader, the seats running, the projects, ovai's own words and the other desks; then what the
// newest lines on the Leader's panel, the room's desk titles and the Leader's status spell out.
function voiceWords(instance) {
  const leader = instance.config.leader;
  const names = seats(instance).map((seat) => seat.name);
  const up = names.filter((name) => name === leader || running(name));
  let projects = [];
  try {
    projects = fs.readdirSync(path.join(instance.root, "projects"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch {}
  let status = "";
  try {
    status = fs.readFileSync(statusFile(instance.root, leader), "utf8");
  } catch {}
  return voice.wordList({
    fixed: [instance.config.user, ...up, ...projects],
    idle: names.filter((name) => !up.includes(name)),
    said: voice.lastSaid(readTail(instance.root, leader), leader),
    room: names.map((name) => deskTitle(instance.root, name)),
    status,
  });
}

// The setting as it stands, to voice.mjs; a test instance with `voiceInstall` set uses that installer.
function syncVoice(instance) {
  const { on, language } = settingsIn(instance.config).voice;
  voice.sync({ on, language, ...(instance.voiceInstall === undefined ? {} : { install: instance.voiceInstall }) });
}

// One stretch of a dictation (voice.stretch): 16-bit samples at 16 kHz in the body, and in the query
// the dictation's id, the stretch's number from 0, and `last=1` on the one sent at Stop. Any but the
// last is answered at once, 202. The last is answered line by line, as JSON: `{ progress }` as the
// work left moves (voice.progressOf), then `{ text }` for the whole dictation, `{ text: "", silent:
// true }` when it heard nothing at all, `{ cancelled: true }` or `{ error }`, with `replaced: true` when
// another dictation took the voice from this one (a stretch before the last is then answered 409;
// `taken` is the 202's word for a stretch accepted, so it is not this one's).
// With no query the body is a whole dictation of one stretch.
const DICTATION_ID = /^[A-Za-z0-9-]{1,64}$/;

async function postVoice(instance, request, response, url) {
  const id = url.searchParams.get("dictation") ?? crypto.randomUUID();
  const index = url.searchParams.has("dictation") ? Number(url.searchParams.get("stretch")) : 0;
  const last = !url.searchParams.has("dictation") || url.searchParams.get("last") === "1";
  if (!DICTATION_ID.test(id) || !Number.isSafeInteger(index) || index < 0) {
    sendJson(response, 400, { error: "a stretch is named by its dictation and its number from 0" });
    return;
  }
  let pcm;
  try {
    pcm = await readSamples(request);
  } catch (error) {
    sendJson(response, 413, { error: error.message });
    return;
  }
  if (pcm.length === 0 || pcm.length % 2 !== 0) {
    sendJson(response, 400, { error: "a recording is 16-bit samples at 16 kHz, and this one is empty or cut" });
    return;
  }
  const silent = voice.heardNothing(pcm);
  const refused = silent ? null : voice.refusal();
  if (refused !== null) {
    sendJson(response, 409, { error: refused });
    return;
  }
  const taken = { id, index, last, pcm, silent, language: settingsIn(instance.config).voice.language, words: silent ? [] : voiceWords(instance) };
  if (!last) {
    try {
      await voice.stretch(taken);
      sendJson(response, 202, { taken: true });
    } catch (error) {
      if (error.cancelled === true) sendJson(response, 200, { cancelled: true });
      else if (error.taken === true) sendJson(response, 409, { error: error.message, replaced: true });
      else sendJson(response, 400, { error: error.message });
    }
    return;
  }
  response.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" });
  const say = (said) => response.write(`${JSON.stringify(said)}\n`);
  try {
    const { text, silent: none } = await voice.stretch({ ...taken, progress: (progress) => say({ progress }) });
    say(none ? { text: "", silent: true } : { text });
  } catch (error) {
    if (error.cancelled === true) say({ cancelled: true });
    else if (error.taken === true) say({ error: error.message, replaced: true });
    else {
      log("voice", null, null, `transcription failed: ${error.message}`);
      say({ error: error.message });
    }
  }
  response.end();
}

// ---------------------------------------------------------------------------------------- speech

const SPEECH_SWITCH_ROUTE = "/speech/switch";
const SPEECH_CLAIM_ROUTE = "/speech/claim";
const SPEECH_RETRY_ROUTE = "/speech/retry";
const SPEECH_VOICE_ROUTE = "/speech/voice";
const SPEECH_SAMPLE_ROUTE = "/speech/sample";
const SPEECH_ROUTE = /^\/speech\/([^/]+)\/(\d+)\/(\d+)$/;
const TAB_ID = /^[A-Za-z0-9-]{1,64}$/;

// The setting as it stands, to speech.mjs; a test instance with `speechInstall` set uses that installer.
// Once Speech is on and ready, the voices' samples are made in the background (speech.fill).
function syncSpeech(instance) {
  speech.sync({ on: speechOn(instance.config), speaks: settingsIn(instance.config).voice.speakVoice, ...(instance.speechInstall === undefined ? {} : { install: instance.speechInstall }) });
  speech.fill();
}

// The Leader's output style as the setting says now, handed to the running Leader when it differs
// from what the process holds (setStyle sends only a change), whoever changed it: the Leader's
// settings tool, or a hand in openovai.json read on the tick.
function syncStyle(instance) {
  setStyle(instance.config.leader, settingsIn(instance.config).outputStyle.leader);
}

// A voice button in the settings sheet: `{ voice }`, one of speech.VOICES, written to
// openovai.json as `voice.speakVoice`.
async function postSpeechVoice(instance, request, response) {
  let picked;
  try {
    ({ voice: picked } = JSON.parse(await readBody(request)));
  } catch (error) {
    sendJson(response, 400, { error: error.message });
    return;
  }
  if (!speech.VOICES.includes(picked)) {
    sendJson(response, 400, { error: `the voice is one of ${speech.VOICES.join(", ")}` });
    return;
  }
  const written = changeSettings(instance, { "voice.speakVoice": picked });
  if (written.refused !== undefined) {
    sendJson(response, 409, { error: written.refused });
    return;
  }
  syncSpeech(instance);
  sendJson(response, 200, speech.state());
}

// The voice now set saying speech.SAMPLE, as a WAV; 409 while Speech is not installed.
async function getSpeechSample(response) {
  const refused = speech.refusal();
  if (refused !== null) {
    sendJson(response, 409, { error: refused });
    return;
  }
  let made;
  try {
    made = await speech.sample();
  } catch (error) {
    log("voice", null, null, `speech failed: ${error.message}`);
    sendJson(response, 500, { error: error.message });
    return;
  }
  response.writeHead(200, { "content-type": "audio/wav", "cache-control": "no-store", "content-length": made.length });
  response.end(made);
}

// The speaker button: `{ on, tab }`, written to openovai.json as `voice.speak`; the tab that turned
// it on is the one that plays.
async function postSpeechSwitch(instance, request, response) {
  let on;
  let tab;
  try {
    ({ on, tab } = JSON.parse(await readBody(request)));
  } catch (error) {
    sendJson(response, 400, { error: error.message });
    return;
  }
  if (typeof on !== "boolean" || (tab !== undefined && !TAB_ID.test(String(tab)))) {
    sendJson(response, 400, { error: "the switch is { on: true or false, tab: the page's id }" });
    return;
  }
  const written = changeSettings(instance, { "voice.speak": on });
  if (written.refused !== undefined) {
    sendJson(response, 409, { error: written.refused });
    return;
  }
  if (on && tab !== undefined) speech.claim(tab);
  syncSpeech(instance);
  sendJson(response, 200, speech.state());
}

// Sentence `n` of the spoken summary of the Leader's row `row`, as a WAV (speech.sentence); 404 past
// its last sentence or for a row with none, 409 while Speech is not installed. Whether Speech is
// on does not matter: a row's speaker glyph plays its spoken part whenever it is clicked.
async function getSpeech(instance, match, response) {
  const [, seat, rowAt, n] = match;
  const leader = instance.config.leader;
  const row = seat === encodeURIComponent(leader) ? read(instance.root, leader)[Number(rowAt)] : undefined;
  if (typeof row?.spoken !== "string") {
    sendJson(response, 404, { error: "that row has no spoken summary" });
    return;
  }
  const refused = speech.spokenRefusal();
  if (refused !== null) {
    sendJson(response, 409, { error: refused });
    return;
  }
  let made;
  try {
    made = await speech.sentence({ seat: leader, row: Number(rowAt), n: Number(n), text: row.spoken });
  } catch (error) {
    log("voice", null, null, `speech failed: ${error.message}`);
    sendJson(response, 500, { error: error.message });
    return;
  }
  if (made === null) {
    sendJson(response, 404, { error: "the summary has no more sentences" });
    return;
  }
  response.writeHead(200, { "content-type": "audio/wav", "cache-control": "no-store", "content-length": made.length });
  response.end(made);
}

async function postPermission(instance, seat, request, response) {
  let id;
  let decision;
  let why;
  let answers;
  try {
    ({ id, decision, why, answers } = JSON.parse(await readBody(request)));
  } catch (error) {
    sendJson(response, 400, { error: error.message });
    return;
  }
  if (typeof id !== "string" || id.trim() === "") {
    sendJson(response, 400, { error: "which request is being answered" });
    return;
  }

  // A rule request: the id is one the tool parked. The press is the User's last word on that
  // rule — written for every session, current and future, by the one writer — and the Leader is
  // told what was pressed, as an event, which starts it if it has stopped.
  const asked = ruleAskedFor(seat, id);
  // One of ovai's own defaults: the list it recommends is settled as any rule is, Ignore is kept
  // so it is never asked again, and nobody is told — the card was the whole of the explanation.
  if (asked?.kind === "default") {
    if (decision !== asked.list && decision !== "ignore") {
      sendJson(response, 400, { error: `a decision on a default is ${asked.list} or ignore` });
      return;
    }
    if (decision === "ignore") {
      ignoreDefault(instance.root, { list: asked.list, rule: asked.rule });
    } else {
      ruleAsked(instance.root, { rule: asked.rule, list: decision, session: asked.from, call: asked.why, day: new Date().toISOString().slice(0, 10) });
    }
    answerRule(seat, id);
    sendJson(response, 200, { answered: id, decision, settled: asked.rule });
    return;
  }
  // A removal: Remove takes the rule out of every list that holds it at the time of the press, the
  // ledger saying so, and one of ovai's defaults is remembered as an Ignore too, so the card that
  // offers a missing default never asks for it back. Keep writes nothing. Either way the Leader is
  // told, since it asked; and a rule nothing held by then is said, not written.
  if (asked?.kind === "remove") {
    if (decision !== "remove" && decision !== "keep") {
      sendJson(response, 400, { error: "a decision on a removal is remove or keep" });
      return;
    }
    let said = asked.rule;
    if (decision === "remove") {
      const from = ruleRemoved(instance.root, { rule: asked.rule, session: asked.from, call: asked.why, day: new Date().toISOString().slice(0, 10) });
      if (typeof asked.bornIn === "string") {
        ignoreDefault(instance.root, { list: asked.bornIn, rule: asked.rule });
      }
      if (from.length === 0) {
        said =
          typeof asked.bornIn === "string" ?
            `${asked.rule} - no list held it by then; it was written as an ignored default, so no card asks for it back`
          : `${asked.rule} - no list held it by then; nothing was written`;
      }
    }
    answerRule(seat, id);
    const leader = instance.config.leader;
    deliver(instance, leader, serverEvent("permission", { decision, who: seat }, said));
    sendJson(response, 200, { answered: id, decision, settled: asked.rule });
    return;
  }
  // A peer card: a pairing, the listener, an unblock — each answered by the peer module, which
  // tells the Leader.
  if (isPeerCard(asked)) {
    const { status, body } = await peerPressed(instance, asked, decision);
    sendJson(response, status, body);
    return;
  }
  // A rule for one seat: Allow writes it for that seat and hands the seat its whole list; Deny
  // writes nothing. Either way the Leader is told, with the seat it was for.
  if (asked !== undefined && typeof asked.for === "string") {
    if (decision !== "allow" && decision !== "deny") {
      sendJson(response, 400, { error: "a decision on a rule for one seat is allow or deny" });
      return;
    }
    if (decision === "allow") {
      const rules = seatRuleAsked(instance.root, { seat: asked.for, rule: asked.rule, session: asked.from, call: asked.why, day: new Date().toISOString().slice(0, 10) });
      setRules(asked.for, rules);
    }
    answerRule(seat, id);
    deliver(instance, instance.config.leader, serverEvent("permission", { decision, who: seat, for: asked.for }, asked.rule));
    sendJson(response, 200, { answered: id, decision, settled: asked.rule });
    return;
  }
  if (asked !== undefined) {
    if (!LISTS.includes(decision)) {
      sendJson(response, 400, { error: "a decision on a rule is allow, deny or ask" });
      return;
    }
    ruleAsked(instance.root, {
      rule: asked.rule,
      list: decision,
      session: asked.from,
      call: asked.why,
      day: new Date().toISOString().slice(0, 10),
    });
    answerRule(seat, id);
    const leader = instance.config.leader;
    deliver(instance, leader, serverEvent("permission", { decision, who: seat }, asked.rule));
    sendJson(response, 200, { answered: id, decision, settled: asked.rule });
    return;
  }

  // Remove and Keep are a removal's alone: one that finds no card was pressed on a card already
  // answered, the way a second press on any other card is.
  if (decision === "remove" || decision === "keep") {
    sendJson(response, 409, { error: "nothing is waiting on that any more" });
    return;
  }
  if (decision !== "allow" && decision !== "deny" && decision !== "always" && decision !== "answer") {
    sendJson(response, 400, { error: "a decision on a call is allow, deny, always or answer" });
    return;
  }

  // An answer: the question goes ahead carrying what the User said. A plain allow would run it
  // with no answers, which the tool reports to the session as the User not answering.
  if (decision === "answer") {
    const asked = askedFor(seat, id);
    if (asked === undefined) {
      sendJson(response, 409, { error: "nothing is waiting on that any more" });
      return;
    }
    const updated = answeredInput(asked, answers);
    if (updated === null) {
      sendJson(response, 400, { error: "an answer is for a question, and names an answer for every question it asked" });
      return;
    }
    if (!settle(seat, id, allow(updated))) {
      sendJson(response, 409, { error: "nothing is waiting on that any more" });
      return;
    }
    sendJson(response, 200, { answered: id, decision });
    return;
  }

  // "Always" writes the rules that would let a call like this one through, instance-wide, before
  // it allows this one: one, or one per side of a compound command, each with its own line in the
  // ledger naming the same call — the command, the path, the URL or the search, and for a tool
  // whose input nobody here reads, the tool's name.
  let granted;
  if (decision === "always") {
    const asked = askedFor(seat, id);
    if (asked === undefined) {
      sendJson(response, 409, { error: "nothing is waiting on that any more" });
      return;
    }
    // A call Claude Code offers no rule for has no Always button, so a press that names one is
    // not the page's: the call stays asked and Allow and Deny still answer it.
    if (offersNoRule(asked)) {
      sendJson(response, 400, { error: "Claude Code offers no always rule on that call; allow or deny it" });
      return;
    }
    granted = shapeOf(asked, instance.root);
    if (granted === null) {
      sendJson(response, 400, { error: "there is no rule that would allow that call" });
      return;
    }
    for (const rule of granted) {
      allowAsked(instance.root, {
        rule,
        session: seat,
        call: asked.input?.command ?? inside(asked.input?.file_path, instance.root) ?? asked.input?.url ?? asked.input?.query ?? asked.tool,
        day: new Date().toISOString().slice(0, 10),
      });
    }
  }

  // A Deny is the User's answer, and the run reads it as the call's error: it says who gave it and
  // where, so a session never takes it for something the call's own output made up.
  const denied = `${instance.config.user} denied this call on the panel`;
  const said =
    decision === "deny"
      ? refuse(typeof why === "string" && why.trim() !== "" ? `${denied}: "${why.trim()}"` : `${denied}.`)
      : allow();
  if (!settle(seat, id, said)) {
    sendJson(response, 409, { error: "nothing is waiting on that any more" });
    return;
  }
  sendJson(response, 200, { answered: id, decision, ...(granted === undefined ? {} : { granted }) });
}

// ----------------------------------------------------------------------------------- the stream

// What GET /sessions answers, and what the stream sends first. The instance is named as the
// page's title says it (shownRoot).
function snapshot(instance) {
  return {
    user: instance.config.user,
    leader: instance.config.leader,
    instance: shownRoot(instance.root),
    version: version(instance.root) ?? "unknown",
    // A newer release the head names in the version, as { version, published }; null while none is known.
    release: releases.newer(),
    // Whether the page may restart or update the server: not on port 0, where it comes back on
    // another port (postHelper).
    restartable: instance.config.port !== 0,
    // Who a row is from when it is from nobody: the page tells such a row apart by this.
    chat: SERVER,
    sessions: seats(instance).map((seat) => aboutSeat(instance, seat)),
    quota: usage.reading(),
    // The two auto-mode switches, which are the server's and shared by every page.
    auto: autoState(),
    // The Leader's status as last confirmed, with the paths in it the page links; null before the
    // first confirmation.
    status: withViewable(instance.root, status.statusOf(instance.root, instance.config.leader)),
    // When the server starts the Leader next and why, for its panel line: null while nothing will.
    wake: wakeOf(instance),
    // The long runs going, `{ seat, name, started }` each, for the same line.
    runs: runsGoing(instance),
    // Voice input on the Leader's panel: `{ on, state, detail, language }` (voice.mjs).
    voice: voice.state(),
    // Speech: `{ on, state, detail, tab, installed }` (speech.mjs).
    speech: speech.state(),
  };
}

// A seat's rows from an index on: everything when none is given, so a page that has some asks
// for the rest and a page that has none asks for all. They go as they are written: which paths in
// their words the file view would show is looked up only for the rows the page draws (pathsIn),
// since looking it up for a long log takes seconds.
function rowsSince(instance, seat, since) {
  const rows = read(instance.root, seat);
  const from = Number.parseInt(since ?? "0", 10);
  return Number.isInteger(from) && from > 0 ? rows.slice(from) : rows;
}

// A row as the stream sends it live: with the paths in its words the file view would show
// (view.mjs), which are the ones the page links, and with an empty list when there are none, so
// the page knows it has been looked at.
function looked(root, row) {
  const shown = withViewable(root, row);
  return typeof shown?.text === "string" && shown.viewable === undefined ? { ...shown, viewable: [] } : shown;
}

// The paths the page links in a seat's rows `from` up to `to`, the rows it is about to draw:
// `{ index, viewable, root? }` for each row with words, `viewable` empty when there are none.
function pathsIn(instance, seat, from, to) {
  const rows = read(instance.root, seat);
  const start = Math.max(0, Number.parseInt(from ?? "0", 10) || 0);
  const end = Math.min(rows.length, Number.parseInt(to ?? `${rows.length}`, 10) || 0);
  const paths = [];
  for (let index = start; index < end; index += 1) {
    if (typeof rows[index]?.text !== "string") continue;
    const { viewable, root } = looked(instance.root, rows[index]);
    paths.push(root === undefined ? { index, viewable } : { index, viewable, root });
  }
  return paths;
}

// What a seat's panel asks the User now: the call stops, and the rule requests once the turn
// that raised them has ended.
function pending(instance, seat) {
  return parked(seat, instance.root, { turn: turnOf(seat) });
}

// The turn a seat is on, or null: what a rule request is parked with, and what parked() reads.
function turnOf(seat) {
  const record = recordOf(seat);
  return record === undefined ? null : record.turn;
}

// The counts a page connects with: `since=<seat>:<count>`, one per panel it has rows on.
function countsIn(url) {
  const counts = new Map();
  for (const entry of url.searchParams.getAll("since")) {
    const at = entry.lastIndexOf(":");
    const count = Number.parseInt(entry.slice(at + 1), 10);
    if (at > 0 && Number.isInteger(count) && count >= 0) {
      counts.set(entry.slice(0, at), count);
    }
  }
  return counts;
}

function eventLine({ id, name, data }) {
  return `id: ${id}\nevent: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

// One page, one stream. First what the page needs to draw — the snapshot, every seat's rows
// after the count the page came with, what every seat asks — then everything as it happens.
// Every stream open is kept in `streams`, for endStreams.
// The stream is subscribed before the first write, so nothing that happens while the opening is
// composed is lost; the page connects again with its counts if the stream drops, so nothing is
// kept for it here. A page opening is also somebody looking at the account's usage: it is asked
// for, and the page told when the answer is in.
function stream(instance, url, response) {
  response.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
    connection: "keep-alive",
  });
  streams.add(response);
  response.once("close", () => streams.delete(response));
  usage.pageOpened(instance);
  response.once("close", usage.pageClosed);
  // The page's own id: when the tab that plays Speech goes, none has it until one claims it.
  const tab = url.searchParams.get("tab");
  if (tab !== null) response.once("close", () => speech.left(tab));
  let sent = 0;
  const write = (event) => {
    sent += 1;
    response.write(eventLine({ id: sent, ...event }));
  };
  const unsubscribe = subscribe((event) => {
    if (event.name === "asking") {
      write({ name: "asking", data: { seat: event.data.seat, pending: pending(instance, event.data.seat) } });
    } else if (event.name === "row") {
      write({ name: "row", data: { ...event.data, row: looked(instance.root, event.data.row) } });
    } else if (event.name === "status") {
      write({ name: "status", data: withViewable(instance.root, event.data) });
    } else {
      write(event);
    }
  });
  response.once("close", unsubscribe);

  const counts = countsIn(url);
  const opening = snapshot(instance);
  write({ name: "snapshot", data: opening });
  for (const { name } of opening.sessions) {
    const since = counts.get(name) ?? 0;
    write({ name: "rows", data: { seat: name, since, rows: rowsSince(instance, name, String(since)) } });
  }
  for (const { name } of opening.sessions) {
    write({ name: "asking", data: { seat: name, pending: pending(instance, name) } });
  }
}

const streams = new Set();

// The server is about to exit: every page's stream is ended, so what was written to it last — the
// stop's own end (shutDown) — reaches the page, rather than sitting in a buffer the exit drops.
// Resolves once each stream has finished, or after `patience` ms with whatever is left.
const STREAMS_PATIENCE = 1000;
export function endStreams(patience = STREAMS_PATIENCE) {
  const ending = [...streams].map(
    (response) =>
      new Promise((resolve) => {
        response.once("finish", resolve);
        response.once("close", resolve);
        response.end();
      }),
  );
  let timer;
  const waited = new Promise((resolve) => {
    timer = setTimeout(resolve, patience);
  });
  return Promise.race([Promise.all(ending), waited]).finally(() => clearTimeout(timer));
}

// ------------------------------------------------------------------------------------- routing

// A refusal names the route and never a secret: the segment after /mcp/ is written as the word,
// whatever was there and wherever it sits — a caller that goes looking for a login appends the
// whole tool path to a discovery route.
const SECRET_IN_PATH = /\/mcp\/[^/]+/g;

function shownAs(pathname) {
  return pathname.replace(SECRET_IN_PATH, "/mcp/<secret>");
}

// The names the server answers to: its own address and localhost, on its own port. A request for
// any other name reached this loopback port by way of a name that points here — a web page whose
// own name was pointed at 127.0.0.1 is one, and to the browser it is then the same origin as the
// page. So that request is refused on every route, the page and its secret included. A request that
// changes something and says where it comes from must come from one of the same two origins. A
// process on this machine that connects directly is kept out by the sign-in (signin.mjs) instead.
function ownNames(port) {
  return [`${HOST}:${port}`, `localhost:${port}`];
}

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

async function handle(instance, port, request, response) {
  const names = ownNames(port);
  if (!names.includes(request.headers.host)) {
    sendJson(response, 421, { error: "not a name this server answers to" });
    return;
  }
  const origin = request.headers.origin;
  if (!READS.has(request.method) && origin !== undefined && !names.some((name) => origin === `http://${name}`)) {
    sendJson(response, 403, { error: "not an origin this server takes changes from" });
    return;
  }

  const url = new URL(request.url, `http://${HOST}`);

  if (request.method === "GET" && url.pathname === "/") {
    sendRoot(instance, port, request, response, url);
    return;
  }

  const viewing = VIEW_ROUTE.exec(url.pathname);
  if (request.method === "GET" && viewing !== null) {
    sendView(instance, port, request, response, viewing[1]);
    return;
  }

  const diffing = DIFF_ROUTE.exec(url.pathname);
  if (request.method === "GET" && diffing !== null) {
    sendDiff(instance, port, request, response, diffing[1], diffing[2]);
    return;
  }

  const opening = OPEN_ROUTE.exec(url.pathname);
  if (request.method === "POST" && opening !== null) {
    await sendOpen(instance, port, request, response, opening[1]);
    return;
  }

  if (request.method === "GET" && Object.hasOwn(ASSETS, url.pathname)) {
    sendAsset(response, ASSETS[url.pathname]);
    return;
  }

  if (request.method === "GET" && url.pathname === "/manifest.webmanifest") {
    sendManifest(response, instance.root);
    return;
  }

  if (request.method === "GET" && url.pathname === "/health") {
    sendJson(response, 200, { instance: instance.root, port, version: version(instance.root) ?? "unknown" });
    return;
  }

  const who = whoIs(instance, port, request, url);
  if (who === null) {
    sendJson(response, 401, UNKNOWN);
    return;
  }

  if (TOOL_ROUTE.test(url.pathname)) {
    if (request.method === "POST") {
      await postTool(instance, who, request, response);
      return;
    }
    // A session opens GET on its own door to listen for a stream the server does not offer.
    // The answer is the one the protocol reserves for that, and nothing else: a 401 here would
    // read as "log in first" and send the caller looking for a login that does not exist.
    sendJson(response, 405, { error: "method not allowed" }, { allow: "POST" });
    return;
  }

  if (who.page !== true) {
    sendJson(response, 401, UNKNOWN);
    return;
  }

  // The browser sends the cookie on a request another page of this address makes too — SameSite
  // does not tell ports apart — so a change is taken only from a request that says it comes from
  // one of the server's own origins; one that says nothing is refused, as /open refuses it.
  if (!READS.has(request.method) && request.headers.origin === undefined) {
    sendJson(response, 403, { error: "not an origin this server takes changes from" });
    return;
  }

  // A server that is stopping is parking its seats, and the MCP route above stays open for the
  // desks and stops that takes; the page is told to wait.
  if (instance.stopping === true) {
    sendJson(response, 503, { error: "stopping" });
    return;
  }

  if (request.method === "GET" && url.pathname === "/sessions") {
    sendJson(response, 200, snapshot(instance));
    return;
  }

  if (request.method === "GET" && url.pathname === EVENTS_ROUTE) {
    stream(instance, url, response);
    return;
  }

  if (request.method === "POST" && url.pathname === AUTO_ROUTE) {
    await postAuto(request, response);
    return;
  }

  if (request.method === "POST" && url.pathname === STATUS_CHECK_ROUTE) {
    postStatusCheck(instance, response);
    return;
  }

  if (request.method === "POST" && url.pathname === RESTART_ROUTE) {
    postHelper(instance, "restart", response);
    return;
  }

  if (request.method === "POST" && url.pathname === UPDATE_ROUTE) {
    postHelper(instance, "update", response);
    return;
  }

  if (request.method === "POST" && url.pathname === RELOAD_ROUTE) {
    await postReload(instance, response);
    return;
  }

  if (request.method === "POST" && url.pathname === VOICE_ROUTE) {
    await postVoice(instance, request, response, url);
    return;
  }

  if (request.method === "POST" && url.pathname === VOICE_SWITCH_ROUTE) {
    await postVoiceSwitch(instance, request, response);
    return;
  }

  // The button pressed to record: the speech process loads its model while the User speaks.
  if (request.method === "POST" && url.pathname === VOICE_WARM_ROUTE) {
    sendJson(response, 200, { warm: voice.warm() });
    return;
  }

  // The button clicked, or Esc, while a dictation is turned into text (`?dictation=<id>`): the work
  // stops, and the answer holds the text of its stretches already done (voice.cancel).
  if (request.method === "POST" && url.pathname === VOICE_CANCEL_ROUTE) {
    sendJson(response, 200, voice.cancel(url.searchParams.get("dictation")));
    return;
  }

  // The button clicked, or Tab, with no install yet, or the pill on a failed one: it starts now.
  if (request.method === "POST" && url.pathname === VOICE_INSTALL_ROUTE) {
    voice.askInstall();
    syncVoice(instance);
    sendJson(response, 200, voice.state());
    return;
  }

  if (request.method === "POST" && url.pathname === SPEECH_SWITCH_ROUTE) {
    await postSpeechSwitch(instance, request, response);
    return;
  }

  // A tab that dictates, or finds no tab playing, plays from now on (`?tab=<its id>`).
  if (request.method === "POST" && url.pathname === SPEECH_CLAIM_ROUTE) {
    const tab = url.searchParams.get("tab") ?? "";
    if (!TAB_ID.test(tab)) {
      sendJson(response, 400, { error: "a claim names the page's id" });
      return;
    }
    speech.claim(tab);
    sendJson(response, 200, speech.state());
    return;
  }

  // The pill clicked on an install that failed: it starts again.
  if (request.method === "POST" && url.pathname === SPEECH_RETRY_ROUTE) {
    speech.retry();
    syncSpeech(instance);
    sendJson(response, 200, speech.state());
    return;
  }

  if (request.method === "POST" && url.pathname === SPEECH_VOICE_ROUTE) {
    await postSpeechVoice(instance, request, response);
    return;
  }
  if (request.method === "GET" && url.pathname === SPEECH_SAMPLE_ROUTE) {
    await getSpeechSample(response);
    return;
  }

  const onSpeech = request.method === "GET" ? SPEECH_ROUTE.exec(url.pathname) : null;
  if (onSpeech !== null) {
    await getSpeech(instance, onSpeech, response);
    return;
  }

  const onSession = SESSION_ROUTE.exec(url.pathname);
  if (onSession !== null) {
    const seat = decodeURIComponent(onSession[1]);
    const what = onSession[2];
    if (!isSeat(instance, seat)) {
      sendJson(response, 404, { error: `nobody called ${seat} works here` });
      return;
    }
    if (request.method === "GET" && what === "messages") {
      sendJson(response, 200, { messages: rowsSince(instance, seat, url.searchParams.get("since")) });
      return;
    }
    if (request.method === "GET" && what === "paths") {
      sendJson(response, 200, { paths: pathsIn(instance, seat, url.searchParams.get("from"), url.searchParams.get("to")) });
      return;
    }
    if (request.method === "POST" && what === "message") {
      await postMessage(instance, seat, request, response);
      return;
    }
    if (request.method === "GET" && what === "permissions") {
      sendJson(response, 200, { permissions: pending(instance, seat) });
      return;
    }
    if (request.method === "POST" && what === "permission") {
      await postPermission(instance, seat, request, response);
      return;
    }
    // The page's STOP: the turn is interrupted and nothing else — the process stays, the next
    // frame queued for it is written. Said on the panel either way: what the seat goes on to
    // when there is a queue, since a seat busy again the moment it was stopped reads as a stop
    // that did nothing; and that there was nothing to stop, since a press is never silent.
    if (request.method === "POST" && what === "stop") {
      const interrupted = await interrupt(seat, { thenDrain: false });
      if (interrupted) {
        append(instance.root, seat, { from: SERVER, text: stoppedLine(waiting(seat)) });
        resume(seat);
      } else {
        log("stop", seat, null, "No turn to stop");
        append(instance.root, seat, { from: SERVER, text: "No turn to stop" });
      }
      sendJson(response, 200, { interrupted });
      return;
    }
    // A key went into the seat's box: a turn about to begin with none of the User's words in it
    // waits a little for them (the typing hold, session.mjs). Nothing is answered but that it came.
    if (request.method === "POST" && what === "typing") {
      keystroke(seat);
      response.writeHead(204);
      response.end();
      return;
    }
  }

  sendJson(response, 404, { error: `nothing at ${request.method} ${shownAs(url.pathname)}` });
}

// The version the person was last introduced to, one line at the root. A file of its own and not
// runtime.json, which every start rewrites: this one has to outlive a restart, and an update
// replaces bin/ and lib/ only, so it outlives that too.
export const INTRODUCED_FILE = "introduced";

// The introduction on the Leader's panel, the first time a server of this version starts here:
// on a fresh instance, and after each update. A row and nothing more — the Leader is not started
// for it, and it has the text in its instructions already. An instance with no version has "" to
// compare, so it is introduced once as well.
export function introduce(instance) {
  const file = path.join(instance.root, INTRODUCED_FILE);
  const running = version(instance.root) ?? "";
  let shown = null;
  try {
    shown = fs.readFileSync(file, "utf8").replace(/\n$/, "");
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }
  if (shown === running) {
    return false;
  }
  append(instance.root, instance.config.leader, { from: SERVER, introduction: true, text: introduction(instance.root) });
  fs.writeFileSync(file, `${running}\n`);
  return true;
}

// How long before the sign-in runs out the Leader's panel says so, and how often that is looked
// at. Claude Code warns three days ahead, but only in its own terminal, which a seat never shows;
// five covers a room parked over a weekend.
const DAY = 86_400_000;
export const SIGN_IN_WARN = 5 * DAY;
export const SIGN_IN_CHECK = DAY;

export function signInWarning(expires) {
  return `The sign-in expires ${wallClock(new Date(expires)).slice(0, -3)}. Run ovai login in a terminal before then.`;
}

// The sign-in's end, said ahead on the Leader's panel: a row and nothing more, like the
// introduction, so no seat is started for it. Once for a sign-in: the row names its time, and a
// panel that already holds it gets no second one, while a new sign-in has a time of its own. It is
// marked failed so the page draws it whole, as it draws the row an expired sign-in leaves.
export function warnSignIn(instance, now = Date.now()) {
  const expires = usage.signInExpires(instance.root, instance.config?.auth);
  if (expires === null || expires <= now || expires - now > SIGN_IN_WARN) {
    return false;
  }
  const text = signInWarning(expires);
  const leader = instance.config.leader;
  if (read(instance.root, leader).some((row) => row.from === SERVER && row.text === text)) {
    return false;
  }
  append(instance.root, leader, { from: SERVER, text, failed: true });
  return true;
}

// ovai's own card, on the Leader's panel, for each rule a fresh instance is born with that the
// settings hold in none of their lists and the User has not ignored — after an update, most of
// the time. At every start, since the cards live in this process: one left unanswered is asked
// again at the next start, and a fresh instance holds every default and is asked nothing. Off any
// turn, so each is on the panel at once; a card already there is not raised twice.
export function askDefaults(instance) {
  const leader = instance.config.leader;
  const pending = rulesPending(leader);
  const raised = [];
  for (const { list, rule, why } of rulesMissing(instance.root)) {
    if (pending.some((held) => held.rule === rule)) {
      continue;
    }
    raised.push(parkRule(leader, { kind: "default", list, rule, why, from: PRODUCT }, (instance.clock ?? Date.now)()));
  }
  return raised;
}

// Serve one instance. `instance` is { root, config, plugins, pop }.
export function serve(instance) {
  let port = null;
  const server = http.createServer((request, response) => {
    handle(instance, port, request, response).catch((error) => {
      sendJson(response, 500, { error: error.message });
    });
  });

  // The key a browser is signed in with is there before anything is served, so the first link the
  // command prints meets a server that can sign it in.
  sessionKey(instance.root);
  // Diff captures past their day, and any a failed write left half written, go now as well as at
  // the next capture.
  clearCaptures(instance.root);

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(instance.config.port, HOST, () => {
      port = server.address().port;
      record(instance.root, port);
      const disarm = arm(instance);
      server.once("close", disarm);
      // Auto mode is on at every start: the switches are written down nowhere.
      setAuto(LEADER, true);
      setAuto(WORKER, true);
      introduce(instance);
      askDefaults(instance);
      // What admin mode left at the root, if it left anything: the Leader is told it now, armed
      // and before anything else is served.
      adminTold(instance);
      // The account's usage windows, for the head: the last reading is taken up again from the
      // root, and asked for while a page is open, at the pace usage.mjs sets; the tick itself is
      // cheap and stops with the server. And admin mode closing while this server runs: the
      // Leader is told within one tick of it, not at the next start.
      usage.configure({ version: version(instance.root) ?? "unknown", root: instance.root });
      // The sign-in's end is looked at now and then once a day, on the same tick.
      let signInAt = 0;
      const checkSignIn = () => {
        const now = (instance.clock ?? Date.now)();
        if (now >= signInAt) {
          signInAt = now + SIGN_IN_CHECK;
          warnSignIn(instance, now);
        }
      };
      checkSignIn();
      // openovai.json as the server started with it, so the tick takes only what changes after.
      rereadConfig(instance);
      // A newer release, looked for now and then once a day (releases.mjs); the setting is read on
      // every tick, so turning it off takes the notice off the head within one.
      const checkRelease = () => releases.check({ root: instance.root, on: settingsIn(instance.config).update.check, now: (instance.clock ?? Date.now)() });
      checkRelease();
      // Voice input: the button shown or not, as the setting says now, and an install the User asked for started.
      syncVoice(instance);
      // Speech: on or off as the setting says now, and its first switch-on's install started.
      syncSpeech(instance);
      const ticking = setInterval(() => {
        rereadConfig(instance);
        adminTold(instance);
        usage.tick(instance);
        checkSignIn();
        checkRelease();
        syncVoice(instance);
        syncSpeech(instance);
        syncStyle(instance);
        instance.peers?.tick();
      }, USAGE_TICK);
      ticking.unref();
      server.once("close", () => {
        clearInterval(ticking);
        voice.stop();
        speech.stop();
        instance.peers?.stop();
      });
      // The peer API: off unless peers.json says the listener is on, and its own guard on every
      // entry point; a fault starting it is said on the Leader's panel and leaves the page served.
      attachPeers(instance)
        .catch((error) => {
          log("peer", null, null, `the peer API did not start: ${error.message}`);
          append(instance.root, instance.config.leader, { from: SERVER, text: `The peer API did not start: ${error.message}` });
        })
        .finally(() => resolve(server));
    });
  });
}
