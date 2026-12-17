// The chat: who it serves, how it knows who is calling, and how a session is spoken to.
//
// A session is one process, started by the chat, that reads frames on stdin and answers each
// with a result; the chat knows it by a secret it minted for that process and nothing else. The
// checks here serve a chat in this process and start its seats through the one seam that starts
// one, with the stand-in (tests/helpers.mjs) as the process: what a seat was told is read from
// the stand-in's log, and what the chat did with the answer from the chat's own replies.
//
// Every mutation in tests/mutations.json names the check it was written to redden.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { after, afterEach, before, describe, it } from "node:test";

import { SERVER, panelFile, read } from "../lib/chat/conversation.mjs";
import { messageFrame, serverEvent, userFrame } from "../lib/chat/frames.mjs";
import { localAt, refTo } from "../lib/chat/refs.mjs";
import { listening } from "../lib/chat/runtime.mjs";
import { COOKIE_AGE, LINK_FILE, LINK_LIFETIME, sessionKey, writeLink } from "../lib/chat/signin.mjs";
import { deskTitle, hire } from "../lib/desks.mjs";
import { INTRODUCED_FILE, SIGN_IN_WARN, endSeat, introduce, reloadLine, serve, shownRoot, startSeat, toolsFor, warnSignIn } from "../lib/chat/server.mjs";
import { wallClock } from "../lib/chat/log.mjs";
import { INTRODUCTION_TEMPLATE } from "../lib/desks.mjs";
import { SIGN_IN_ROW, changeSettings, close } from "../lib/chat/lifecycle.mjs";
import { sink } from "../lib/chat/log.mjs";
import * as usage from "../lib/chat/usage.mjs";
import { OPENER } from "../lib/chat/view.mjs";
import { LEADER as LEADS, WORKER as WORKS, shownStatusFile, statusFile, toolsFile } from "../lib/desks.mjs";
import { statusOf } from "../lib/chat/status.mjs";
import { control, end, endEvery, interrupt, recordOf, running, runningSeats, spokenOf, start, tell, keystroke as keyTyped } from "../lib/chat/session.mjs";
import { BUILT_IN } from "../lib/plugins.mjs";
import { CONFIG_FILE } from "../lib/seed.mjs";
import { alive, callsIn, childrenOf, connectionsIn, get as fetchPlain, heardIn, installed, leftRunningIn, notesIn, post as postPlain, queuesHeardIn, readLog, remove, repo, sansMoment, scratch, seatsIn, secretsIn, source, startChat, stopChat, toolsHandedIn, waitFor, waitForAddress, writeStandIn } from "./helpers.mjs";

// A mode these checks read is the one the code gave, not the one the shell's umask happens to leave:
// under 077 a file made with no mode at all is 0600 anyway, and no check could tell.
process.umask(0o022);

// A seat's start turns the Artifact tools on and the silent-turn reminder off, and a check that
// reads either must not be handed it by the seat that runs the suite: this server is started with
// both unset.
delete process.env.CLAUDE_CODE_ARTIFACT;
delete process.env.CLAUDE_CODE_SILENT_TURN_REMINDER;

const USER = "Mike";
const LEADER = "Martin";
const WORKER = "Paul";
const OTHER = "Jane";
// What was said on a panel: every row but the ones that say when a session started or ended,
// which the lifecycle suite checks whole, so no check here counts them.
function panel(root, seat) {
  return read(root, seat).filter((row) => row.stamp !== true);
}

const LEADER_MODEL = "opus/high+fable";
const WORKER_MODEL = "sonnet";

const base = scratch("chat-test");
const instance = `${base}-instance`;
// Beside the instance and never under it: a check greps the instance root for a secret and the
// log is the one place a secret is written on purpose.
const standIn = `${base}-stand-in`;
const nowhere = `${base}-nowhere`;
// Where a process the chat starts of its own accord — the successor after a restart — writes:
// nobody arranged a log for it, and the machine's own `claude`, present or not, must never be it.
const unarranged = path.join(standIn, "unarranged.txt");
const realData = process.env.XDG_DATA_HOME;

process.on("exit", () => {
  remove(instance, standIn, nowhere);
});

// ---------------------------------------------------------------------------------------------
// The fixture: one instance, served here; seats started and ended by the describes that need them.

function options(root) {
  return {
    "--root": root,
    "--source": source(),
    "--user": USER,
    "--leader": LEADER,
    "--leader-model": LEADER_MODEL,
    "--worker-model": WORKER_MODEL,
    "--port": 0,
    "--auth": "login",
  };
}

function configOf(root) {
  return JSON.parse(fs.readFileSync(path.join(root, CONFIG_FILE), "utf8"));
}

const said = [];
let chat = null;
let server = null;
let url = null;

remove(instance, standIn, nowhere);
writeStandIn(standIn);
fs.mkdirSync(nowhere, { recursive: true });
installed(options(instance));
hire(instance, WORKER);
hire(instance, OTHER);

before(async () => {
  chat = { root: instance, config: configOf(instance), plugins: [] };
  // The chat says every request and every refusal to tell as a row of its log; a check reads
  // them from here rather than from the suite's output, without the moment.
  sink((row) => said.push(sansMoment(row)));
  // A seat is started with the stand-in as the instance's own claude for that spawn only (seatUp);
  // a spawn the chat makes later on its own gets the environment of that moment, so the stand-in's
  // data directory is the whole suite's and a spawn nobody arranged a log for writes to the one
  // place.
  process.env.XDG_DATA_HOME = standIn;
  process.env.OPENOVAI_STAND_IN_LOG = unarranged;
  server = await serve(chat);
  url = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await endEvery(500);
  await new Promise((resolve) => server.close(resolve));
  sink(null);
  process.env.XDG_DATA_HOME = realData;
  delete process.env.OPENOVAI_STAND_IN_LOG;
});

// Start a seat with the stand-in as its process, its own log, and the knobs given, and answer
// with its secret once the process has said it in the log. The knobs are set on this process's
// environment for the spawn only: the chat hands a process the environment it has at that moment.
// `first` is a frame told in the same tick as the start, for a process that will be gone before
// a check could get a word in.
let logs = 0;
async function seatUp(seat, knobs = {}, { on = chat, command = standIn, first = null } = {}) {
  logs += 1;
  const log = path.join(standIn, `${seat}-${logs}.txt`);
  const before_ = { ...process.env };
  process.env.OPENOVAI_STAND_IN_LOG = log;
  // A command of null is a data directory with nothing in it: the one way to start a seat where
  // the instance's own claude is not, on a machine where it is.
  process.env.XDG_DATA_HOME = command === null ? nowhere : command;
  Object.assign(process.env, knobs);
  let started;
  let asked = null;
  try {
    started = startSeat(on, seat);
    if (first !== null) {
      asked = tell(seat, first);
    }
  } finally {
    for (const name of Object.keys(process.env)) {
      if (!(name in before_)) {
        delete process.env[name];
      }
    }
    Object.assign(process.env, before_);
  }
  if (command !== null) {
    assert.ok(await waitFor(() => secretsIn(log).length > 0), `${seat} never logged its secret`);
  }
  return { ...started, log, secret: secretsIn(log)[0] ?? null, asked };
}

// Let the chat spawn a seat of its own accord — the Leader, for something addressed to it — with
// the stand-in as the process and a log of its own: the knobs stay on this process's environment
// for as long as `act` runs, since the spawn happens inside it. Answers what `act` answered, the
// log, and the secret once the process has said it.
async function spawnedBy(seat, act, knobs = {}) {
  logs += 1;
  const log = path.join(standIn, `${seat}-${logs}.txt`);
  const before_ = { ...process.env };
  process.env.OPENOVAI_STAND_IN_LOG = log;
  process.env.XDG_DATA_HOME = standIn;
  Object.assign(process.env, knobs);
  let result;
  try {
    result = await act();
  } finally {
    for (const name of Object.keys(process.env)) {
      if (!(name in before_)) {
        delete process.env[name];
      }
    }
    Object.assign(process.env, before_);
  }
  assert.ok(await waitFor(() => secretsIn(log).length > 0), `${seat} was never started`);
  return { seat, result, log, secret: secretsIn(log)[0] };
}

// The page's own calls, carrying its secret.
function page(method, route, body) {
  return fetch(`${url}${route}`, {
    method,
    headers: { cookie: signedIn(), origin: url, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).then(async (answered) => ({ status: answered.status, body: await answered.text() }));
}

// A session's own calls, over its door.
function call(secret, method, params) {
  return postPlain(`${url}/mcp/${secret}`, { jsonrpc: "2.0", id: 1, method, ...(params === undefined ? {} : { params }) });
}

function answerOf(answered) {
  const body = JSON.parse(answered.body);
  return { text: body.result?.content?.[0]?.text, refused: body.result?.isError === true, error: body.error ?? null };
}

async function tool(secret, name, args = {}) {
  return answerOf(await call(secret, "tools/call", { name, arguments: args }));
}

async function listed(secret) {
  return JSON.parse((await call(secret, "tools/list")).body).result.tools.map((tool) => tool.name);
}

// What a seat's log shows it was told, once at least this many frames are in it.
async function told(log, count) {
  await waitFor(() => (heardIn(log).length >= count ? true : null));
  return heardIn(log);
}

const SECRET_SHAPE = /^[A-Za-z0-9_-]{43}$/;

// The cookie a signed-in browser sends: the instance's session key, under the name of the port.
function signedIn(root = instance, port = server.address().port) {
  return `openovai-page-${port}=${sessionKey(root)}`;
}

// ---------------------------------------------------------------------------------------------

describe("what the chat serves", () => {
  let answeredPage = "";

  // The browser's cookie is the page's one credential, and no script reads it: nothing in the page
  // is one, so nothing a row brings into the page can carry one away.
  it("serves the page to a signed-in browser with no credential in it", async () => {
    const answered = await fetchPlain(`${url}/`, { cookie: signedIn() });
    assert.equal(answered.status, 200);
    answeredPage = answered.body;
    assert.ok(!answered.body.includes("openovai-secret"), "the page still has a secret tag");
    assert.ok(!answered.body.includes(sessionKey(instance)), "the session key is in the page");
  });

  // A row is drawn as HTML the page did not write (render.mjs), so the page is sent with a policy
  // that runs its own two inline scripts and its one inline style, each by its digest, and nothing
  // else inline: no handler and no tag a row brought with it.
  it("sends the page with a policy that runs its own inline scripts and style and nothing else inline", async () => {
    const answered = await fetch(`${url}/`, { headers: { cookie: signedIn() } });
    const page = await answered.text();
    const policy = answered.headers.get("content-security-policy") ?? "";
    const directives = Object.fromEntries(policy.split(";").map((part) => part.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));
    const body = (open, close) => {
      const start = page.indexOf(open) + open.length;
      return page.slice(start, page.indexOf(close, start));
    };
    const digest = (text) => `'sha256-${crypto.createHash("sha256").update(text).digest("base64")}'`;
    assert.deepEqual(directives["script-src"], ["'self'", digest(body("<script>", "</script>")), digest(body('<script type="module">', "</script>"))]);
    assert.deepEqual(directives["style-src"], ["'self'", digest(body("<style>", "</style>"))]);
    for (const [name, value] of [["default-src", "'none'"], ["connect-src", "'self'"], ["img-src", "'self'"], ["manifest-src", "'self'"], ["base-uri", "'none'"], ["form-action", "'none'"], ["frame-ancestors", "'none'"]]) {
      assert.deepEqual(directives[name], [value], name);
    }
    assert.ok(!policy.includes("unsafe"), policy);
  });

  // The digests are of page.html as written; the server then writes the secret and the theme into
  // it. Whatever it writes, every inline block of the page as sent is still one the policy runs.
  it("runs every inline script and style of the page as sent, in either theme", async () => {
    for (const theme of ["light", "dark"]) {
      const answered = await fetch(`${url}/`, { headers: { cookie: `${signedIn()}; openovai-theme-${server.address().port}=${theme}` } });
      const page = await answered.text();
      assert.ok(page.includes(`data-theme="${theme}"`), `not drawn ${theme}`);
      const policy = answered.headers.get("content-security-policy") ?? "";
      const allowed = Object.fromEntries(policy.split(";").map((part) => part.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));
      const blocks = [...page.matchAll(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/g)];
      assert.equal(blocks.length, 3, theme);
      for (const [, tag, text] of blocks) {
        const digest = `'sha256-${crypto.createHash("sha256").update(text).digest("base64")}'`;
        assert.ok(allowed[`${tag}-src`]?.includes(digest), `${theme}: a ${tag} the policy does not run`);
      }
    }
  });

  // The page's own script is not run here, so what it does about its credential is read off the
  // source: nothing — the browser carries the cookie on every call and the stream — and a reload
  // when the server no longer knows it, which lands on where a link comes from.
  it("sends no credential of its own on a call or the stream, and reloads when it is no longer known", () => {
    const opened = answeredPage.indexOf('<script type="module">');
    const script = answeredPage.slice(opened, answeredPage.indexOf("</script>", opened));
    assert.ok(!/authorization|Bearer|secret/.test(script), "the script still carries a credential");
    assert.match(script, /const answered = await fetch\(path, options\);/);
    assert.match(script, /new EventSource\(`\/events\?\$\{since === "" \? "" : `\$\{since\}&`\}tab=\$\{TAB\}`\)/);
    assert.match(script, /status === 401[\s\S]{0,80}location\.reload\(\)/);
    assert.equal(script.split("fetch(").length - 1, 1, "the page fetches somewhere other than through call()");
  });

  // A row's link to a web page keeps the view's address for a middle click; a plain click asks the
  // server to open the page in the browser instead, and says beside the link when it did not.
  it("opens a web page a row links to by asking the server, never by following the link", () => {
    const opened = answeredPage.indexOf('<script type="module">');
    const script = answeredPage.slice(opened, answeredPage.indexOf("</script>", opened));
    assert.match(script, /closest\("a\[data-opens\]"\);\s*if \(page === null\) return;\s*event\.preventDefault\(\);\s*openInBrowser\(page\);/);
    assert.match(script, /await call\(link\.dataset\.opens, \{ method: "POST" \}\)/);
    assert.match(script, /said\.className = "open-failed";/);
  });

  it("says in its health which instance it serves, on which port, at which version", async () => {
    const answered = await fetchPlain(`${url}/health`);
    assert.equal(answered.status, 200);
    const health = JSON.parse(answered.body);
    assert.equal(health.instance, instance);
    assert.equal(health.port, server.address().port);
    assert.equal(typeof health.version, "string");
    assert.deepEqual(Object.keys(health).sort(), ["instance", "port", "version"]);
  });

  // fetch will not set Host, so these go over node:http with the headers written by hand. A POST to
  // a seat nobody holds is a route that changes nothing: 404 when let through, the refusal when not.
  function raw(method, route, headers) {
    return new Promise((resolve, reject) => {
      const asked = http.request(`${url}${route}`, { method, headers }, (answer) => {
        let body = "";
        answer.on("data", (chunk) => (body += chunk));
        answer.on("end", () => resolve({ status: answer.statusCode, body, headers: answer.headers }));
      });
      asked.on("error", reject);
      asked.end();
    });
  }
  const own = () => [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`];

  it("refuses a request for any name but its own, the page included", async () => {
    const port = server.address().port;
    const cookie = signedIn();
    for (const host of [`attacker.example:${port}`, "127.0.0.1", `127.0.0.1:${port + 1}`]) {
      const answered = await raw("GET", "/", { host, cookie });
      assert.equal(answered.status, 421, host);
      assert.equal(answered.headers["set-cookie"], undefined, `the session key went to ${host}`);
      assert.equal((await raw("POST", "/sessions/Nobody/typing", { host, cookie, origin: `http://${host}` })).status, 421, host);
    }
    for (const host of own()) {
      const answered = await raw("GET", "/", { host, cookie });
      assert.equal(answered.status, 200, host);
      assert.equal((await raw("POST", "/sessions/Nobody/typing", { host, cookie, origin: `http://${host}` })).status, 404, host);
    }
  });

  // The cookie goes with a request any page of this address makes, another port's included, so a
  // change has to say it comes from the server's own origin; saying nothing is not enough.
  it("takes a change only from its own origins, and none from a request that names no origin", async () => {
    const [host] = own();
    const cookie = signedIn();
    assert.equal((await raw("POST", "/sessions/Nobody/typing", { host, cookie })).status, 403);
    assert.equal((await raw("POST", "/sessions/Nobody/typing", { host, cookie, origin: "http://attacker.example" })).status, 403);
    assert.equal((await raw("POST", "/sessions/Nobody/typing", { host, cookie, origin: `http://127.0.0.1:${server.address().port + 1}` })).status, 403);
    for (const name of own()) {
      assert.equal((await raw("POST", "/sessions/Nobody/typing", { host, cookie, origin: `http://${name}` })).status, 404, name);
    }
    assert.equal((await raw("GET", "/health", { host, origin: "http://attacker.example" })).status, 200);
  });

  // The session key reaches the browser as a cookie of the port, which nothing on the page can
  // read, set again at every load so that it runs from the last one.
  it("sets the session key as a cookie of its own port that no script reads and no other site sends, at every load", async () => {
    const [host] = own();
    const answered = await raw("GET", "/", { host, cookie: signedIn() });
    assert.equal(answered.headers["set-cookie"]?.[0], `openovai-page-${server.address().port}=${sessionKey(instance)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=34560000`);
    assert.equal(COOKIE_AGE, 34560000);
  });

  // Whatever reaches the port, a curl as much as a browser: without the cookie, nothing of the page.
  it("shows a caller without the cookie where a link comes from, and nothing of the page", async () => {
    const [host] = own();
    for (const cookie of [undefined, `openovai-page-${server.address().port}=wrong`, `openovai-page-${server.address().port + 1}=${sessionKey(instance)}`]) {
      const answered = await raw("GET", "/", cookie === undefined ? { host } : { host, cookie });
      assert.equal(answered.status, 401, String(cookie));
      assert.ok(!answered.body.includes(sessionKey(instance)), String(cookie));
      assert.ok(answered.body.includes(`<pre><code>${path.join(instance, "bin", "ovai")} url</code></pre>`), String(cookie));
      assert.equal(answered.headers["set-cookie"], undefined, String(cookie));
    }
  });

  it("signs a browser in from a link once, and sends it on to the plain address", async () => {
    const [host] = own();
    const token = writeLink(instance);
    const taken = await raw("GET", `/?token=${token}`, { host });
    assert.equal(taken.status, 303);
    assert.equal(taken.headers.location, "/");
    assert.equal(taken.headers["cache-control"], "no-store");
    assert.equal(taken.headers["referrer-policy"], "no-referrer");
    assert.equal(taken.headers["set-cookie"]?.[0], `openovai-page-${server.address().port}=${sessionKey(instance)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=34560000`);
    assert.equal(fs.existsSync(path.join(instance, LINK_FILE)), false, "the link is still pending");
    const again = await raw("GET", `/?token=${token}`, { host });
    assert.equal(again.status, 401);
    assert.equal(again.headers["set-cookie"], undefined);
  });

  // The link stays in the browser's history; opened again by the browser it signed in, it is the
  // page's address like any other, and it signs nobody in.
  it("sends a signed-in browser that opens a used link on to the page, and sets nothing", async () => {
    const [host] = own();
    const token = writeLink(instance);
    assert.equal((await raw("GET", `/?token=${token}`, { host })).status, 303);
    const again = await raw("GET", `/?token=${token}`, { host, cookie: signedIn() });
    assert.equal(again.status, 303);
    assert.equal(again.headers.location, "/");
    assert.equal(again.headers["set-cookie"], undefined);
  });

  it("refuses a link that is wrong, replaced by a newer one, or out of time", async () => {
    const [host] = own();
    const first = writeLink(instance);
    const wrong = await raw("GET", `/?token=${first.slice(0, -1)}x`, { host });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.headers["set-cookie"], undefined);
    const second = writeLink(instance);
    assert.equal((await raw("GET", `/?token=${first}`, { host })).status, 401, "the replaced link opened the page");
    assert.equal((await raw("GET", `/?token=${second}`, { host })).status, 303, "a wrong token spent the pending link");
    const late = writeLink(instance, Date.now() - LINK_LIFETIME - 1);
    const expired = await raw("GET", `/?token=${late}`, { host });
    assert.equal(expired.status, 401);
    assert.equal(expired.headers["set-cookie"], undefined);
    assert.equal(fs.existsSync(path.join(instance, LINK_FILE)), false, "a link out of time is left pending");
  });

  // The page keeps its theme in a cookie of its port too, and is served in the one it names, so an
  // installed app's window and title bar are that theme before any stylesheet or script.
  it("draws the page in the theme of its own port's cookie from the first paint, light without one", async () => {
    const [host] = own();
    const port = server.address().port;
    for (const [theming, theme, color] of [[`openovai-theme-${port}=dark`, "dark", "#1c232d"], [undefined, "light", "#eef1f5"], [`openovai-theme-${port + 1}=dark`, "light", "#eef1f5"], [`openovai-theme-${port}=bogus`, "light", "#eef1f5"]]) {
      const cookie = theming === undefined ? signedIn() : `${signedIn()}; ${theming}`;
      const answered = await raw("GET", "/", { host, cookie });
      assert.ok(answered.body.includes(`<html lang="en" data-theme="${theme}">\n<meta name="color-scheme" content="${theme}">\n<meta name="theme-color" content="${color}">\n`), String(cookie));
      assert.ok(answered.body.indexOf("<html") < answered.body.indexOf('<link rel="stylesheet"'), String(cookie));
      assert.equal(answered.body.split("<html").length - 1, 1, String(cookie));
    }
  });

  it("shows a file of the instance to a caller holding the cookie, read-only, with nothing inline run and nothing kept", async () => {
    fs.mkdirSync(path.join(instance, "temp"), { recursive: true });
    fs.writeFileSync(path.join(instance, "temp", "view-check.md"), "# Seen\n");
    const [host] = own();
    const cookie = signedIn();
    const shown = await raw("GET", "/view/temp/view-check.md", { host, cookie });
    assert.equal(shown.status, 200);
    assert.match(shown.body, /<h1>Seen<\/h1>/);
    assert.ok(shown.body.includes(`<title>OpenOv AI ${shownRoot(instance)}/temp/view-check.md</title>`), "titled as the page is, with the path after it");
    assert.match(shown.headers["content-type"], /^text\/html/);
    assert.equal(shown.headers["x-content-type-options"], "nosniff");
    assert.equal(shown.headers["cache-control"], "no-store");
    assert.match(shown.headers["content-security-policy"], /default-src 'none'; style-src 'self'; script-src 'self'/);
    assert.equal((await raw("GET", "/view/temp/nothing-here.md", { host, cookie })).status, 404);
    const posted = await raw("POST", "/view/temp/view-check.md", { host, cookie, origin: `http://${host}` });
    assert.equal(posted.status, 404, "the view answers a read and nothing else");
    assert.ok(!posted.body.includes("Seen"));
  });

  // The page keeps its theme in a cookie of its port too (page.html), and the view is drawn in the
  // one that cookie names; another port's cookie is another instance's page.
  it("draws the file view in the theme of the page's own port's cookie, light without one", async () => {
    const [host] = own();
    const port = server.address().port;
    const secret = signedIn();
    for (const [cookie, theme] of [[`${secret}; openovai-theme-${port}=dark`, "dark"], [`openovai-theme-${port}=dark`, "dark"], [secret, "light"], [`${secret}; openovai-theme-${port + 1}=dark`, "light"]]) {
      const answered = await raw("GET", "/view/temp/view-check.md", { host, cookie });
      assert.match(answered.body, new RegExp(`<html lang="en" data-theme="${theme}">`), cookie);
    }
  });

  // A diff the `diff` tool captured (lib/chat/diff.mjs), gated as the file view is: the page and
  // each file's body to a caller with the cookie, under the view's headers; nothing to one without.
  it("shows a captured diff and its files' bodies only to a caller holding the cookie, under the view's headers", async () => {
    const id = crypto.randomUUID();
    fs.mkdirSync(path.join(instance, "temp", "diffs"), { recursive: true });
    const file = { status: "M", old: "a.txt", new: "a.txt", modes: ["100644", "100644"], a: { text: "Seen before\n", state: "text" }, b: { text: "Seen after\n", state: "text" }, hunks: [[1, 1, 1, 1]] };
    const side = (asked) => ({ asked, id: "0".repeat(40), date: "", subject: "" });
    fs.writeFileSync(path.join(instance, "temp", "diffs", `${id}.json`), JSON.stringify({ at: "", repository: "projects/demo", from: side("one"), to: side("two"), files: [file] }));
    const [host] = own();
    const cookie = signedIn();
    const shown = await raw("GET", `/diff/${id}`, { host, cookie });
    assert.equal(shown.status, 200);
    assert.match(shown.body, /<section class="file" id="f1"/);
    assert.ok(shown.body.includes(`<title>OpenOv AI ${shownRoot(instance)}/projects/demo/${id}.diff</title>`), "titled as the page is, with the repository and the capture after it");
    assert.match(shown.headers["content-security-policy"], /default-src 'none'; style-src 'self'; script-src 'self'/);
    assert.equal(shown.headers["cache-control"], "no-store");
    const body = await raw("GET", `/diff/${id}/1`, { host, cookie });
    assert.equal(body.status, 200);
    assert.match(body.body, /Seen after/);
    for (const asked of [`/diff/${id}`, `/diff/${id}/1`]) {
      const refused = await raw("GET", asked, { host, cookie: `openovai-page-${server.address().port}=wrong` });
      assert.equal(refused.status, 401, asked);
      assert.ok(!refused.body.includes("Seen"), asked);
    }
    assert.equal((await raw("GET", `/diff/${crypto.randomUUID()}`, { host, cookie })).status, 404);
    assert.equal((await raw("GET", "/diff.js", { host })).status, 200);
  });

  it("refuses the file view to a caller without the cookie, whatever else it carries", async () => {
    const [host] = own();
    for (const cookie of [undefined, `openovai-page-${server.address().port}=wrong`, `openovai-page-${server.address().port + 1}=${sessionKey(instance)}`]) {
      const answered = await raw("GET", "/view/temp/view-check.md", cookie === undefined ? { host } : { host, cookie });
      assert.equal(answered.status, 401, String(cookie));
      assert.ok(!answered.body.includes("Seen"), String(cookie));
    }
  });

  // A page on another port of this address can set a cookie of the same name with a longer path,
  // which the browser then sends first; the view still opens for the browser that is signed in.
  it("shows the file view to a signed-in browser whatever cookie of the same name another port set beside it", async () => {
    const [host] = own();
    const planted = `openovai-page-${server.address().port}=planted`;
    for (const cookie of [`${planted}; ${signedIn()}`, `${signedIn()}; ${planted}`]) {
      const answered = await raw("GET", "/view/temp/view-check.md", { host, cookie });
      assert.equal(answered.status, 200, cookie);
    }
  });

  // The desktop's opener, stood in for by a script of the same name first on PATH, that writes down
  // what it was given and exits as told. The real one is never run here.
  function standInOpener(exit) {
    const bin = scratch(`opener-${exit}`);
    const told = path.join(bin, "told");
    const env = path.join(bin, "env");
    fs.mkdirSync(bin, { recursive: true });
    fs.rmSync(told, { force: true });
    fs.rmSync(env, { force: true });
    for (const name of ["xdg-open", "open"]) {
      fs.writeFileSync(
        path.join(bin, name),
        `#!/bin/sh\nprintf '%s\\n' "$@" >> '${told}'\nprintf 'CLAUDE_CONFIG_DIR=%s OPENOVAI_SEAT=%s\\n' "\${CLAUDE_CONFIG_DIR-unset}" "\${OPENOVAI_SEAT-unset}" >> '${env}'\nexit ${exit}\n`,
        { mode: 0o755 },
      );
    }
    const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
    return { bin, told: () => read(told), env: () => read(env) };
  }
  async function withPath(bin, run) {
    const before = process.env.PATH;
    process.env.PATH = bin === null ? scratch("no-opener") : `${bin}${path.delimiter}${before}`;
    try {
      return await run();
    } finally {
      process.env.PATH = before;
    }
  }

  it("opens a web page of the instance in the browser by the desktop's opener, given its real path and nothing else", async () => {
    const page = path.join(instance, "temp", "open-check.html");
    fs.writeFileSync(page, "<!doctype html><title>Opened</title>\n");
    const [host] = own();
    const cookie = signedIn();
    const opener = standInOpener(0);
    const answered = await withPath(opener.bin, () => raw("POST", "/open/temp/open-check.html", { host, cookie, origin: `http://${host}` }));
    assert.equal(answered.status, 204);
    assert.equal(opener.told(), `${fs.realpathSync(page)}\n`);
  });

  // What the opener starts — an image viewer, a browser — lives on after it, and a process that
  // carries this instance's Claude Code home is counted as one of its sessions (running.mjs), which
  // holds back an update. So the opener gets the server's environment without this instance's
  // variables.
  it("opens a file with none of this instance's variables in the opener's environment", async () => {
    fs.writeFileSync(path.join(instance, "temp", "open-check.html"), "<!doctype html>\n");
    const [host] = own();
    const opener = standInOpener(0);
    const before = { config: process.env.CLAUDE_CONFIG_DIR, seat: process.env.OPENOVAI_SEAT };
    process.env.CLAUDE_CONFIG_DIR = path.join(instance, ".local");
    process.env.OPENOVAI_SEAT = LEADER;
    try {
      const answered = await withPath(opener.bin, () => raw("POST", "/open/temp/open-check.html", { host, cookie: signedIn(), origin: `http://${host}` }));
      assert.equal(answered.status, 204);
    } finally {
      for (const [name, value] of [["CLAUDE_CONFIG_DIR", before.config], ["OPENOVAI_SEAT", before.seat]]) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
    assert.equal(opener.env(), "CLAUDE_CONFIG_DIR=unset OPENOVAI_SEAT=unset\n");
  });

  it("opens an image of the instance in the image viewer by the desktop's opener, by the same route and the same checks", async () => {
    const image = path.join(instance, "temp", "open-check.PNG");
    fs.writeFileSync(image, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]));
    const [host] = own();
    const cookie = signedIn();
    const opener = standInOpener(0);
    const answered = await withPath(opener.bin, () => raw("POST", "/open/temp/open-check.PNG", { host, cookie, origin: `http://${host}` }));
    assert.equal(answered.status, 204);
    assert.equal(opener.told(), `${fs.realpathSync(image)}\n`);
    const refused = await withPath(opener.bin, () => raw("POST", "/open/temp/open-check.PNG", { host, origin: `http://${host}` }));
    assert.equal(refused.status, 401);
    assert.equal(opener.told(), `${fs.realpathSync(image)}\n`, "opened once, for the page alone");
  });

  it("opens a directory of the instance in the file manager by the same route, and none a link leads out of the instance", async () => {
    const shots = path.join(instance, "temp", "open-shots");
    fs.mkdirSync(shots, { recursive: true });
    const outside = scratch("open-outside-dir");
    fs.mkdirSync(outside, { recursive: true });
    fs.rmSync(path.join(instance, "temp", "outside-dir"), { force: true });
    fs.symlinkSync(outside, path.join(instance, "temp", "outside-dir"));
    const [host] = own();
    const origin = `http://${host}`;
    const cookie = signedIn();
    const opener = standInOpener(0);
    const answered = await withPath(opener.bin, () => raw("POST", "/open/temp/open-shots/", { host, cookie, origin }));
    assert.equal(answered.status, 204);
    const refused = await withPath(opener.bin, () => raw("POST", "/open/temp/outside-dir/", { host, cookie, origin }));
    assert.equal(refused.status, 403);
    assert.equal(opener.told(), `${fs.realpathSync(shots)}\n`, "opened once, inside the instance alone");
  });

  it("refuses to open anything but a web page the view would show, for anybody but the page, and opens nothing", async () => {
    const temp = path.join(instance, "temp");
    fs.writeFileSync(path.join(temp, "open-check.html"), "<!doctype html>\n");
    fs.writeFileSync(path.join(temp, "launch.desktop"), "[Desktop Entry]\nExec=true\n");
    fs.rmSync(path.join(temp, "launch.html"), { force: true });
    fs.symlinkSync("launch.desktop", path.join(temp, "launch.html"));
    const outside = scratch("open-outside.html");
    fs.writeFileSync(outside, "<!doctype html>\n");
    fs.rmSync(path.join(temp, "outside.html"), { force: true });
    fs.symlinkSync(outside, path.join(temp, "outside.html"));
    fs.mkdirSync(path.join(temp, "repo", ".git"), { recursive: true });
    fs.writeFileSync(path.join(temp, "repo", ".git", "open-check.html"), "<!doctype html>\n");
    const [host] = own();
    const origin = `http://${host}`;
    const cookie = signedIn();
    const opener = standInOpener(0);
    const asked = [
      ["/open/temp/launch.desktop", { host, cookie, origin }, 415],
      ["/open/temp/launch.html", { host, cookie, origin }, 415],
      ["/open/temp/outside.html", { host, cookie, origin }, 403],
      ["/open/temp/repo/.git/open-check.html", { host, cookie, origin }, 403],
      ["/open/temp/nothing-here.html", { host, cookie, origin }, 404],
      ["/open/temp/open-check.html", { host, origin }, 401],
      ["/open/temp/open-check.html", { host, cookie: `openovai-page-${server.address().port}=wrong`, origin }, 401],
      ["/open/temp/open-check.html", { host, cookie }, 403],
      ["/open/temp/open-check.html", { host, cookie, origin: "null" }, 403],
      ["/open/temp/open-check.html", { host, cookie, origin: "http://attacker.example" }, 403],
    ];
    for (const [route, headers, status] of asked) {
      const answered = await withPath(opener.bin, () => raw("POST", route, headers));
      assert.equal(answered.status, status, `${route} ${JSON.stringify(headers)}`);
    }
    assert.equal(opener.told(), "", "the opener was run");
  });

  it("says so when the desktop has no opener or its opener fails", async () => {
    fs.writeFileSync(path.join(instance, "temp", "open-check.html"), "<!doctype html>\n");
    const [host] = own();
    const headers = { host, cookie: signedIn(), origin: `http://${host}` };
    const missing = await withPath(null, () => raw("POST", "/open/temp/open-check.html", headers));
    assert.equal(missing.status, 502);
    assert.match(JSON.parse(missing.body).error, /is not installed/);
    const failing = await withPath(standInOpener(3).bin, () => raw("POST", "/open/temp/open-check.html", headers));
    assert.equal(failing.status, 502);
    assert.match(JSON.parse(failing.body).error, /exited with 3/);
  });

  // xdg-open gets the server's own environment: one with no display to open a window on is said
  // for what it is, and the opener's exit after it. Anything else keeps the exit alone.
  async function withDisplay(display, wayland, run) {
    const before = { DISPLAY: process.env.DISPLAY, WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY };
    const set = (name, value) => (value === undefined ? delete process.env[name] : (process.env[name] = value));
    set("DISPLAY", display);
    set("WAYLAND_DISPLAY", wayland);
    try {
      return await run();
    } finally {
      set("DISPLAY", before.DISPLAY);
      set("WAYLAND_DISPLAY", before.WAYLAND_DISPLAY);
    }
  }

  it("says the server runs without a desktop session when xdg-open fails with no display, and the exit after it", async () => {
    fs.writeFileSync(path.join(instance, "temp", "open-check.html"), "<!doctype html>\n");
    const [host] = own();
    const headers = { host, cookie: signedIn(), origin: `http://${host}` };
    const opener = standInOpener(3);
    const reason = async (display, wayland) => {
      const answered = await withDisplay(display, wayland, () => withPath(opener.bin, () => raw("POST", "/open/temp/open-check.html", headers)));
      assert.equal(answered.status, 502);
      return JSON.parse(answered.body).error;
    };
    const exited = `${OPENER} exited with 3`;
    const desktopless = OPENER === "xdg-open" ? `the server runs without a desktop session, so nothing can open it (${exited})` : `${exited}.`;
    assert.equal(await reason(undefined, undefined), desktopless);
    assert.equal(await reason("", ""), desktopless);
    assert.equal(await reason(":0", undefined), `${exited}.`);
    assert.equal(await reason(undefined, "wayland-0"), `${exited}.`);
  });

  it("writes every failed open to the log, with the path from the instance root and the reason", async () => {
    fs.writeFileSync(path.join(instance, "temp", "open-check.html"), "<!doctype html>\n");
    const [host] = own();
    const headers = { host, cookie: signedIn(), origin: `http://${host}` };
    const from = said.length;
    await withDisplay(":0", undefined, () => withPath(standInOpener(3).bin, () => raw("POST", "/open/temp/open-check.html", headers)));
    await withPath(null, () => raw("POST", "/open/temp/open-check.html", headers));
    await withPath(standInOpener(0).bin, () => raw("POST", "/open/temp/open-check.html", headers));
    assert.deepEqual(said.slice(from).filter((line) => line.startsWith("unopened ")), [
      `unopened - - temp/open-check.html: ${OPENER} exited with 3.`,
      `unopened - - temp/open-check.html: ${OPENER} is not installed.`,
    ]);
  });

  it("records where it is listening, for whoever starts a session", () => {
    assert.equal(listening(instance), url);
  });

  it("tells the page who the User and the Leader are, and every seat with its role and model", async () => {
    const answered = await page("GET", "/sessions");
    assert.equal(answered.status, 200);
    const room = JSON.parse(answered.body);
    assert.equal(room.user, USER);
    assert.equal(room.leader, LEADER);
    assert.deepEqual(
      room.sessions.map((seat) => [seat.name, seat.role, seat.model, seat.running]),
      [
        [LEADER, LEADS, LEADER_MODEL, false],
        [OTHER, WORKS, WORKER_MODEL, false],
        [WORKER, WORKS, WORKER_MODEL, false],
      ],
    );
  });

  // The title names the instance by its root with the home directory as ~, and whole outside it;
  // the usage windows are null until the account has been asked, which it is only while a page
  // holds a stream.
  it("tells the page the instance as the title says it, and the usage windows as they stand", async () => {
    const room = JSON.parse((await page("GET", "/sessions")).body);
    assert.equal(room.instance, shownRoot(instance));
    assert.equal(room.quota, null);
    assert.equal(shownRoot("/home/a/inst", "/home/a"), "~/inst");
    assert.equal(shownRoot("/home/a", "/home/a"), "~");
    assert.equal(shownRoot("/home/alice/inst", "/home/a"), "/home/alice/inst");
    assert.equal(shownRoot("/srv/inst", "/home/a"), "/srv/inst");
  });

  it("tells the page the version the server runs, as the instance's lib/VERSION says it", async () => {
    const room = JSON.parse((await page("GET", "/sessions")).body);
    assert.equal(room.version, fs.readFileSync(path.join(instance, "lib", "VERSION"), "utf8").trim());
  });

  it("puts the Leader first and the rest in name order", async () => {
    const { sessions } = JSON.parse((await page("GET", "/sessions")).body);
    assert.deepEqual(
      sessions.map((seat) => seat.name),
      [LEADER, OTHER, WORKER],
    );
  });

  // Voice input is off until the User asks the Leader for it: the snapshot says so, and a
  // recording is refused — empty or cut first, too long before any of it is kept. A silent one
  // never reaches Whisper, which would make up text for it: the page is told nothing was heard.
  it("takes no recording while voice input is off, none that is empty, cut or too long, and answers a silent one with nothing heard", async () => {
    assert.deepEqual(JSON.parse((await page("GET", "/sessions")).body).voice, { on: false, state: "off", detail: "", language: "en", installed: false });
    // The last stretch is answered line by line, progress first: what came of it is the last line.
    const send = (bytes, query = "") =>
      fetch(`${url}/voice${query}`, { method: "POST", headers: { cookie: signedIn(), origin: url, "content-type": "application/octet-stream" }, body: bytes }).then(async (answered) => ({
        status: answered.status,
        body: JSON.parse((await answered.text()).trim().split("\n").at(-1)),
      }));
    const loud = Buffer.alloc(3200);
    for (let at = 0; at < loud.length; at += 4) loud.writeInt16LE(8000, at);
    assert.deepEqual(await send(loud), { status: 409, body: { error: "voice input is off" } });
    assert.deepEqual(await send(Buffer.alloc(3200)), { status: 200, body: { text: "", silent: true } });
    assert.equal((await send(Buffer.alloc(0))).status, 400);
    assert.equal((await send(Buffer.alloc(3201))).status, 400);
    assert.deepEqual(await send(Buffer.alloc(60 * 16_000 * 2 + 2)), { status: 413, body: { error: "a stretch of dictation is 60 seconds at most" } });
    // A dictation of two stretches: the first is taken at once, the last answers the whole.
    assert.deepEqual(await send(Buffer.alloc(3200), "?dictation=quiet-1&stretch=0"), { status: 202, body: { taken: true } });
    assert.deepEqual(await send(Buffer.alloc(3200), "?dictation=quiet-1&stretch=1&last=1"), { status: 200, body: { text: "", silent: true } });
    assert.equal((await send(Buffer.alloc(3200), "?dictation=quiet/1&stretch=0")).status, 400, "a dictation is named in letters, digits and hyphens");
    assert.equal((await send(Buffer.alloc(3200), "?dictation=quiet-2&stretch=-1")).status, 400);
    // Another tab's dictation takes the voice: the old one's next stretch is refused, and so is its
    // last, each saying the voice was taken from it; an accepted stretch never says so.
    const replaced = { error: "another dictation took voice input, in another tab", replaced: true };
    assert.deepEqual(await send(Buffer.alloc(3200), "?dictation=tab-a&stretch=0"), { status: 202, body: { taken: true } });
    assert.deepEqual(await send(Buffer.alloc(3200), "?dictation=tab-b&stretch=0"), { status: 202, body: { taken: true } });
    assert.deepEqual(await send(Buffer.alloc(3200), "?dictation=tab-a&stretch=1"), { status: 409, body: replaced });
    assert.deepEqual(await send(Buffer.alloc(3200), "?dictation=tab-a&stretch=2&last=1"), { status: 200, body: replaced });
    assert.deepEqual(await send(Buffer.alloc(3200), "?dictation=tab-b&stretch=1&last=1"), { status: 200, body: { text: "", silent: true } });
    const anonymous = await fetch(`${url}/voice`, { method: "POST", headers: { origin: url }, body: Buffer.alloc(3200) });
    assert.equal(anonymous.status, 401, "a recording needs the page's sign-in");
  });

  // The cancel of a recording being turned into text (the speech process's side is voice.test.mjs).
  it("cancels nothing when no recording is being turned into text, and only for the signed-in page", async () => {
    const cancelled = await page("POST", "/voice/cancel");
    assert.deepEqual({ status: cancelled.status, body: JSON.parse(cancelled.body) }, { status: 200, body: { cancelled: false, text: "" } });
    const anonymous = await fetch(`${url}/voice/cancel`, { method: "POST", headers: { origin: url } });
    assert.equal(anonymous.status, 401, "a cancel needs the page's sign-in");
  });

  it("will not open a panel for somebody who does not work here", async () => {
    assert.equal((await page("GET", "/sessions/Nobody/messages")).status, 404);
    assert.equal((await page("POST", "/sessions/Nobody/message", { text: "hello" })).status, 404);
  });

  it("answers nothing at a route it has not got", async () => {
    const answered = await page("GET", "/sessions/somewhere/else");
    assert.equal(answered.status, 404);
  });
});

// A directory under desks/ that no person could be called is not a seat: an editor's directory, a
// copy somebody made, something a tool dropped there.
describe("a directory under desks/ that is not a person", () => {
  const stray = path.join(instance, "desks", ".vscode");

  before(() => {
    fs.mkdirSync(stray, { recursive: true });
  });

  after(() => {
    remove(stray);
  });

  it("is not on the roster", async () => {
    const { sessions } = JSON.parse((await page("GET", "/sessions")).body);
    assert.ok(!sessions.some((seat) => seat.name === ".vscode"), JSON.stringify(sessions));
    assert.ok(sessions.some((seat) => seat.name === WORKER), "a seat whose name is fine is off the roster");
  });

  it("gets no panel", async () => {
    assert.equal((await page("GET", "/sessions/.vscode/messages")).status, 404);
  });
});

// ---------------------------------------------------------------------------------------------

describe("the gate", () => {
  const UNKNOWN = JSON.stringify({ error: "unknown secret" });
  let paul;

  before(async () => {
    paul = await seatUp(WORKER);
  });

  after(async () => {
    await endSeat(WORKER, 500);
  });

  it("answers an unknown secret with one body, whatever was tried", async () => {
    const tried = [
      await postPlain(`${url}/mcp/${"x".repeat(43)}`, { jsonrpc: "2.0", id: 1, method: "tools/list" }),
      await postPlain(`${url}/mcp/`, { jsonrpc: "2.0", id: 1, method: "tools/list" }),
      await fetchPlain(`${url}/sessions`),
      await fetch(`${url}/sessions`, { headers: { authorization: "Bearer not-the-page" } }).then(async (a) => ({ status: a.status, body: await a.text() })),
      await fetch(`${url}/sessions`, { headers: { authorization: "Basic abc" } }).then(async (a) => ({ status: a.status, body: await a.text() })),
      // The key is taken from the cookie alone: as a bearer it is nobody.
      await fetch(`${url}/sessions`, { headers: { authorization: `Bearer ${sessionKey(instance)}` } }).then(async (a) => ({ status: a.status, body: await a.text() })),
    ];
    for (const answered of tried) {
      assert.equal(answered.status, 401);
      assert.equal(answered.body, UNKNOWN);
    }
    assert.deepEqual(heardIn(paul.log), [], "a call from nobody reached a session");
  });

  it("never lets one kind of secret open the other side", async () => {
    const asPage = await postPlain(`${url}/mcp/${sessionKey(instance)}`, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    assert.equal(asPage.status, 401);
    assert.equal(asPage.body, UNKNOWN);
    const asSession = await fetch(`${url}/sessions`, { headers: { cookie: `openovai-page-${server.address().port}=${paul.secret}` } });
    assert.equal(asSession.status, 401);
    assert.equal(await asSession.text(), UNKNOWN);
  });

  it("opens the door to the secret it issued", async () => {
    assert.equal((await call(paul.secret, "tools/list")).status, 200);
  });

  // A caller opens GET on its own door to listen for a stream the server does not offer. The
  // answer is 405, the one the protocol reserves for that, and nothing else: a 401 here reads as
  // "log in first" and sends the caller looking for a login that does not exist.
  it("answers GET on the door it issued with 405, and GET on an unknown one with the same 401", async () => {
    const before_ = said.length;
    const own = await fetch(`${url}/mcp/${paul.secret}`, { headers: { accept: "text/event-stream" } });
    assert.equal(own.status, 405);
    assert.equal(own.headers.get("allow"), "POST");
    await own.text();
    const stranger = await fetchPlain(`${url}/mcp/${"x".repeat(43)}`);
    assert.equal(stranger.status, 401);
    assert.equal(stranger.body, UNKNOWN);
    assert.deepEqual(said.slice(before_), [], "a request was logged");
    assert.deepEqual(heardIn(paul.log), [], "a GET reached a session");
  });

  // A request is never a line the server says: what it says is about the room, and the traffic of
  // a page polling for rows would bury that. And a secret is masked wherever an ANSWER names the
  // path that carried it — a caller that goes looking for a login appends the whole tool path to
  // a discovery route, and the one answer that repeats a path is the 404.
  it("says nothing about a request, and never a secret where an answer names the path", async () => {
    const before_ = said.length;
    const probes = [
      `/.well-known/oauth-protected-resource/mcp/${paul.secret}`,
      `/mcp/${paul.secret}/`,
      `/mcp/${paul.secret}/messages`,
    ];
    for (const probe of probes) {
      assert.equal((await fetchPlain(`${url}${probe}`)).status, 401);
    }
    const nowhere = await fetch(`${url}/nowhere/mcp/${paul.secret}`, { headers: { cookie: signedIn() } });
    assert.equal(nowhere.status, 404);
    assert.equal((await nowhere.json()).error, "nothing at GET /nowhere/mcp/<secret>");
    assert.deepEqual(said.slice(before_), [], "a request was logged");
  });

  it("forgets a secret when its process has gone, and the next process gets another", async () => {
    const old = paul.secret;
    await endSeat(WORKER, 500);
    assert.equal(running(WORKER), false);
    const closed = await postPlain(`${url}/mcp/${old}`, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    assert.equal(closed.status, 401);
    assert.equal(closed.body, UNKNOWN);
    paul = await seatUp(WORKER);
    assert.notEqual(paul.secret, old);
    assert.equal((await call(paul.secret, "tools/list")).status, 200);
  });

  // The session key is on disk on purpose, in the one file that keeps it, and nowhere else.
  it("writes no secret anywhere under the instance, and the session key in its own file alone", async () => {
    await tool(paul.secret, "room");
    const found = spawnSync("grep", ["-rF", "--", paul.secret, instance], { encoding: "utf8" });
    assert.equal(found.status, 1, `the secret is on disk:\n${found.stdout}`);
    const keyFound = spawnSync("grep", ["-rlF", "--", sessionKey(instance), instance], { encoding: "utf8" });
    assert.equal(keyFound.stdout, `${path.join(instance, "page-session")}\n`);
  });
});

// ---------------------------------------------------------------------------------------------

describe("starting a seat", () => {
  let martin;
  let paul;

  before(async () => {
    // An effort in the environment the server was started from, which the seat must not inherit.
    martin = await seatUp(LEADER, { CLAUDE_CODE_EFFORT_LEVEL: "max" });
    paul = await seatUp(WORKER);
  });

  after(async () => {
    await endEvery(500);
  });

  it("mints one secret per process, 43 characters of base64url, and no two alike", async () => {
    assert.match(martin.secret, SECRET_SHAPE);
    assert.match(paul.secret, SECRET_SHAPE);
    assert.notEqual(martin.secret, paul.secret);
    await endSeat(WORKER, 500);
    const again = await seatUp(WORKER);
    assert.match(again.secret, SECRET_SHAPE);
    assert.notEqual(again.secret, paul.secret);
    assert.notEqual(again.secret, martin.secret);
    paul = again;
  });

  it("hands the process its secret in a file only this user reads, never on the command line or in its environment", () => {
    const argv = callsIn(paul.log).at(-1);
    assert.ok(!argv.includes(paul.secret), `the secret is in argv: ${argv}`);
    assert.ok(argv.includes(`--mcp-config ${toolsFile(instance, WORKER)} `), `the file is not named in argv: ${argv}`);
    const handed = toolsHandedIn(paul.log).at(-1);
    assert.equal(handed.mode, "600");
    assert.equal(handed.inEnvironment, "false");
  });

  it("removes that file at the secret's first use, before the process is asked anything", async () => {
    assert.ok(await waitFor(() => connectionsIn(paul.log).length > 0), "the process never connected");
    assert.equal(connectionsIn(paul.log).at(-1), "200");
    assert.ok(!fs.existsSync(toolsFile(instance, WORKER)), "the file is still there after the secret was used");
  });

  it("points the process at this chat, with a whole turn to wait on a colleague", () => {
    const config = JSON.parse(toolsHandedIn(paul.log).at(-1).config);
    assert.equal(config.mcpServers.openovai.type, "http");
    assert.equal(config.mcpServers.openovai.url, `${url}/mcp/${paul.secret}`);
    assert.equal(config.mcpServers.openovai.timeout, 30 * 60 * 1000);
  });

  it("turns the Artifact tools on in every start of a seat", () => {
    const said = fs.readFileSync(paul.log, "utf8").split("\n").filter((line) => line.startsWith("CLAUDE_CODE_ARTIFACT: "));
    assert.ok(said.length > 0, "no start of the seat is in its log");
    assert.deepEqual([...new Set(said)], ["CLAUDE_CODE_ARTIFACT: 1"]);
  });

  it("turns Claude Code's silent-turn reminder off in every start of a seat, the Leader's too", () => {
    for (const seat of [martin, paul]) {
      const said = fs.readFileSync(seat.log, "utf8").split("\n").filter((line) => line.startsWith("CLAUDE_CODE_SILENT_TURN_REMINDER: "));
      assert.ok(said.length > 0, "no start of the seat is in its log");
      assert.deepEqual([...new Set(said)], ["CLAUDE_CODE_SILENT_TURN_REMINDER: 0"]);
    }
  });

  it("runs it in print mode over the streaming protocol, asking here for a call auto mode leaves to a person", () => {
    const argv = callsIn(paul.log).at(-1);
    for (const part of ["--print", "--input-format stream-json", "--output-format stream-json", "--verbose", "--permission-prompt-tool stdio", "--permission-mode auto"]) {
      assert.ok(argv.includes(part), `${part} is not in ${argv}`);
    }
  });

  it("runs each seat on the model its desk resolves to", () => {
    assert.match(callsIn(martin.log).at(-1), /--model opus\b/);
    assert.match(callsIn(paul.log).at(-1), new RegExp(`--model ${WORKER_MODEL}\\b`));
  });

  // "opus/high" is two arguments: the model, and the effort after the slash. A model written
  // without one is started with no --effort at all, so Claude Code's own default is what it runs at.
  it("starts a seat at the effort written after its model, and at none when none is written", () => {
    assert.match(callsIn(martin.log).at(-1), /--model opus --effort high\b/);
    assert.doesNotMatch(callsIn(paul.log).at(-1), /--effort/);
  });

  // "opus/high+fable" names an advisor after the plus: --advisor for this session, never the
  // advisorModel setting every seat shares. A model written without one is started without it.
  it("starts a seat with the advisor written after its model, and with none when none is written", () => {
    assert.match(callsIn(martin.log).at(-1), /--effort high --advisor fable\b/);
    assert.doesNotMatch(callsIn(paul.log).at(-1), /--advisor/);
  });

  // Inherited, CLAUDE_CODE_EFFORT_LEVEL would beat --effort: Claude Code reads the environment
  // before the flag. A seat runs at the effort its model names, whatever the server's shell says.
  it("hands a seat no effort from the environment the server runs in", () => {
    const said = fs.readFileSync(martin.log, "utf8").split("\n").filter((line) => line.startsWith("CLAUDE_CODE_EFFORT_LEVEL: "));
    assert.ok(said.length > 0, "no start of the seat is in its log");
    assert.deepEqual([...new Set(said)], ["CLAUDE_CODE_EFFORT_LEVEL: <unset>"]);
  });

  it("renders the persona at every start", () => {
    const handed = callsIn(paul.log).at(-1).match(/--append-system-prompt-file (\S+)/)[1];
    assert.equal(handed, path.join(instance, "desks", WORKER, "persona.md"));
    const persona = fs.readFileSync(handed, "utf8");
    assert.ok(persona.includes(WORKER), "the persona does not name the seat");
  });

  it("hands the Leader ovai's guide as a plugin from the instance's own lib, and no Worker", () => {
    assert.ok(callsIn(martin.log).at(-1).includes(`--plugin-dir ${path.join(instance, "lib", "guide")}`));
    assert.doesNotMatch(callsIn(paul.log).at(-1), /--plugin-dir/);
  });

  it("hands the run the list of what is not to be read, as a settings document of its own", () => {
    const handed = callsIn(paul.log).at(-1).match(/--settings (\S+)/)[1];
    assert.equal(handed, path.join(instance, "instructions.json"));
    const excluded = JSON.parse(fs.readFileSync(handed, "utf8")).claudeMdExcludes;
    assert.ok(excluded.includes("/CLAUDE.md"), `nothing for the filesystem root in ${JSON.stringify(excluded)}`);
    assert.deepEqual(excluded.filter((pattern) => !path.isAbsolute(pattern)), []);
  });

  it("starts every run with Claude Code's automatic compaction off, in the same settings document", () => {
    for (const log of [martin.log, paul.log]) {
      const handed = callsIn(log).at(-1).match(/--settings (\S+)/)[1];
      assert.equal(JSON.parse(fs.readFileSync(handed, "utf8")).autoCompactEnabled, false, `auto-compaction left on in ${handed}`);
    }
  });

  it("starts the process in the instance, on the instance's own home", () => {
    const lines = fs.readFileSync(paul.log, "utf8");
    assert.match(lines, new RegExp(`^cwd: ${instance}$`, "m"));
    assert.match(lines, new RegExp(`^CLAUDE_CONFIG_DIR: ${path.join(instance, ".local")}$`, "m"));
  });

  it("fixes the role at the start: who leads is read once, from the configuration then", async () => {
    const leader = chat.config.leader;
    chat.config = { ...chat.config, leader: WORKER };
    try {
      const fromLeader = JSON.parse((await tool(martin.secret, "room")).text);
      const fromPaul = JSON.parse((await tool(paul.secret, "room")).text);
      assert.equal(fromLeader.seats.find((seat) => seat.you).role, LEADS);
      assert.equal(fromPaul.seats.find((seat) => seat.you).role, WORKS);
    } finally {
      chat.config = { ...chat.config, leader };
    }
  });

  it("refuses to start a seat that is already running, or one that does not exist", () => {
    assert.throws(() => start(chat, WORKER), /already running/);
    assert.throws(() => start(chat, "Nobody"), /nobody called Nobody works here/);
  });

  // Refused before anything is spawned, in the sentence that says what fetches it — never as an
  // ENOENT from the middle of a spawn.
  it("refuses to start a seat when the claude this instance runs on is not there, saying what fetches it", async () => {
    await endSeat(WORKER, 500);
    await assert.rejects(seatUp(WORKER, {}, { command: null }), /^Error: Claude Code \d+\.\d+\.\d+ is not at .*\/claude: run .*\/bin\/ovai start, which fetches it, or: sh .*\/lib\/runtime\.sh ensure$/);
    assert.equal(running(WORKER), false);
    paul = await seatUp(WORKER);
  });

  // A dictated line goes to the Leader marked, on its row and in its frame;
  // the mark is the Leader's only, where the button is, so a Worker's line never carries it.
  it("marks a dictated line to the Leader as voice, row and frame, and never a Worker's", async () => {
    const answered = await page("POST", `/sessions/${LEADER}/message`, { text: "push it", voice: true });
    assert.equal(answered.status, 200, answered.body);
    assert.equal(panel(instance, LEADER).findLast((row) => row.from === "user" && row.text === "push it")?.voice, true);
    assert.ok(await waitFor(() => heardIn(martin.log).includes('<user voice="true">push it</user>')), heardIn(martin.log).join("\n"));
    await page("POST", `/sessions/${WORKER}/message`, { text: "merge it", voice: true });
    assert.equal(Object.hasOwn(panel(instance, WORKER).findLast((row) => row.text === "merge it"), "voice"), false);
    assert.ok(await waitFor(() => heardIn(paul.log).includes("<user>merge it</user>")), heardIn(paul.log).join("\n"));
    await page("POST", `/sessions/${LEADER}/message`, { text: "typed", voice: "yes" });
    assert.equal(Object.hasOwn(panel(instance, LEADER).findLast((row) => row.text === "typed"), "voice"), false, "only true marks it");
  });

  // The Leader is spawned by the chat itself for a message to it; with no claude to spawn, the
  // message is refused in the same sentence, and the page hears it.
  it("refuses a message to a Leader it cannot spawn, saying what fetches its claude", async () => {
    await endSeat(LEADER, 500);
    const before_ = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = nowhere;
    let answered;
    try {
      answered = await page("POST", `/sessions/${LEADER}/message`, { text: "anybody there" });
    } finally {
      process.env.XDG_DATA_HOME = before_;
    }
    assert.deepEqual(JSON.parse(answered.body), { delivered: false });
    const row = panel(instance, LEADER).at(-1);
    assert.equal(row.from, SERVER);
    assert.equal(row.failed, true);
    assert.match(row.text, /^Claude Code \d+\.\d+\.\d+ is not at .*: run .*\/bin\/ovai start, which fetches it/);
    assert.equal(running(LEADER), false);
    martin = await seatUp(LEADER);
  });
});

// ---------------------------------------------------------------------------------------------

describe("telling a seat", () => {
  let paul;

  before(async () => {
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_SLOW: "150" });
  });

  after(async () => {
    await endEvery(500);
  });

  it("takes frames from frames.mjs and nothing else, however much a string looks like one", async () => {
    const before_ = heardIn(paul.log).length;
    assert.throws(() => tell(WORKER, "<user>x</user>"), /frames built by frames.mjs/);
    assert.throws(() => tell(WORKER, { kind: "user", text: "<user>x</user>" }), /frames built by frames.mjs/);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(heardIn(paul.log).length, before_, "something reached the session");
  });

  it("writes the frame as one line and answers with what the turn came to", async () => {
    const asked = tell(WORKER, userFrame("hello"));
    assert.equal(asked.delivered, true);
    const reply = await asked.answered;
    assert.deepEqual(reply, { text: "a reply", failed: false, silent: false });
    assert.equal(heardIn(paul.log).at(-1), "<user>hello</user>");
  });

  // Every write is one queue frame: the frame told to an idle seat goes in as a queue of one,
  // and everything that arrives while that turn is under way goes in together the moment it
  // ends — one write, one queue frame around every frame that waited, one answer for all of
  // them. The envelope is several lines, so it is read from the stand-in's log whole.
  it("writes a frame told to an idle seat as a queue of one, what waited behind it as one queue, and answers every one of them with the one reply", async () => {
    const before_ = queuesHeardIn(paul.log).length;
    const asked = [tell(WORKER, userFrame("one")), tell(WORKER, userFrame("two")), tell(WORKER, messageFrame(LEADER, "three"))];
    assert.deepEqual(await asked[2].answered, { text: "a reply", failed: false, silent: false });
    // The two that went in with it were answered by the same reply, at the same moment: a turn
    // in a queue that is never answered would hang here, so it is given a moment and no more.
    const unanswered = new Promise((resolve) => setTimeout(() => resolve("unanswered"), 300));
    const replies = await Promise.all(asked.slice(0, 2).map((one) => Promise.race([one.answered, unanswered])));
    assert.deepEqual(replies, [
      { text: "a reply", failed: false, silent: false },
      { text: "a reply", failed: false, silent: false },
    ]);
    const queues = queuesHeardIn(paul.log).slice(before_);
    assert.equal(queues.length, 2, `${queues.length} queue frames went in`);
    assert.match(queues[0], /^<queue>\n  <user at="\d{2}:\d{2}">one<\/user>\n<\/queue>$/);
    const lines = queues[1].split("\n");
    assert.equal(lines[0], "<queue>");
    assert.match(lines[1], /^  <user at="\d{2}:\d{2}">two<\/user>$/);
    assert.match(lines[2], new RegExp(`^  <message from="${LEADER}" at="\\d{2}:\\d{2}">three</message>$`));
    assert.equal(lines[3], "</queue>");
    assert.equal(lines.length, 4);
    // Nothing went in twice, and nothing went in bare: every frame heard is in one of the two.
    assert.deepEqual(heardIn(paul.log).slice(-3), ["<user>one</user>", "<user>two</user>", `<message from="${LEADER}">three</message>`]);
    assert.equal(readLog(paul.log).split("\n").filter((line) => line.startsWith("heard: <") && !line.startsWith("heard: <queue>")).length, 0, "a frame went in bare");
  });

  // Nothing jumps the queue any more: a frame told later goes in behind what was told before it,
  // whatever it is — a server event takes its place among the
  // rest like any other item. The seat reads all of it at once and decides for itself.
  it("keeps the batch in arrival order, every kind alike, a server event in its place among the rest", async () => {
    const before_ = queuesHeardIn(paul.log).length;
    const busy = tell(WORKER, userFrame("busy"));
    const message = tell(WORKER, messageFrame(LEADER, "from the Leader"));
    const event = tell(WORKER, serverEvent("overheard", { who: OTHER }));
    const typed = tell(WORKER, userFrame("typed"));
    const rules = tell(WORKER, serverEvent("quota-low", { stage: "warning", window: "5h" }, "the window is nearly spent"));
    const later = tell(WORKER, serverEvent("idle", { who: OTHER, minutes: "10" }));
    await Promise.all([busy.answered, message.answered, event.answered, typed.answered, rules.answered, later.answered]);
    const queues = queuesHeardIn(paul.log).slice(before_);
    assert.equal(queues.length, 2, `${queues.length} queue frames went in`);
    assert.deepEqual(childrenOf(queues[1]), [
      `<message from="${LEADER}">from the Leader</message>`,
      `<server-event type="overheard" who="${OTHER}"/>`,
      "<user>typed</user>",
      '<server-event type="quota-low" stage="warning" window="5h">the window is nearly spent</server-event>',
      `<server-event type="idle" who="${OTHER}" minutes="10"/>`,
    ]);
  });

  // The User's line goes in with what waits, where it arrived: a seat with a backlog reads the
  // User's line in the same write as the backlog, never after working through it — and never
  // ahead of a message told before it.
  it("puts what the User types into the batch where it arrived, behind a message told before it", async () => {
    const before_ = queuesHeardIn(paul.log).length;
    const busy = tell(WORKER, userFrame("busy"));
    const message = tell(WORKER, messageFrame(LEADER, "from the Leader"));
    await page("POST", `/sessions/${WORKER}/message`, { text: "typed one" });
    await page("POST", `/sessions/${WORKER}/message`, { text: "typed two" });
    await Promise.all([busy.answered, message.answered]);
    const queues = queuesHeardIn(paul.log).slice(before_);
    assert.equal(queues.length, 2, `${queues.length} queue frames went in`);
    assert.deepEqual(childrenOf(queues[1]), [`<message from="${LEADER}">from the Leader</message>`, "<user>typed one</user>", "<user>typed two</user>"]);
  });

  // `written` is the one word a caller gets between the queue and the answer: it fires as the
  // frame goes in — at once when nothing is under way, after the turn under way otherwise — and
  // always before that turn's own answer.
  it("says when a frame is written: at once on an idle seat, after the turn under way on a busy one, before the answer", async () => {
    let atOnce = false;
    const idle = tell(WORKER, userFrame("idle"), { written: () => { atOnce = true; } });
    assert.equal(atOnce, true, "the write of a frame told to an idle seat waited for something");
    await idle.answered;
    const order = [];
    const answeredOne = () => notesIn(paul.log).some(([label, text]) => label === "answered" && text === "<user>one</user>");
    const one = tell(WORKER, userFrame("one"), { written: () => order.push("one written") });
    const two = tell(WORKER, userFrame("two"), { written: () => order.push(`two written, one ${answeredOne() ? "answered" : "under way"}`) });
    assert.deepEqual(order, ["one written"]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(order, ["one written"], "the second frame went in while the first turn was under way");
    await one.answered;
    assert.deepEqual(order, ["one written", "two written, one answered"]);
    await two.answered;
    assert.deepEqual(order, ["one written", "two written, one answered"], "written fired again, or for something else");
  });

  // The log is where a seat that stays busy is read afterwards: every frame told is a line as it
  // is queued and a line as it goes in, each with its arrival number and how many wait behind it.
  it("says in the log what was queued and what was written, by arrival, with how many wait", async () => {
    const before_ = said.length;
    await tell(WORKER, userFrame("logged")).answered;
    const lines = said.slice(before_);
    const queued = lines.find((line) => line.startsWith("queued "));
    const order = /^queued (\S+) - user #(\d+), 1 waiting$/.exec(queued ?? "");
    assert.notEqual(order, null, lines.join("\n"));
    assert.equal(order[1], WORKER);
    assert.ok(lines.includes(`wrote ${WORKER} - queue x1 (#${order[2]}: user), 0 waiting`), lines.join("\n"));
  });

  // Every write is a queue, and the log says what went in it: how many, numbered by the first
  // and the last of them, and what each was.
  it("says in the log that several went in as one queue, numbered by the first and the last of them, each named", async () => {
    const before_ = said.length;
    const asked = [tell(WORKER, userFrame("one")), tell(WORKER, messageFrame(LEADER, "two")), tell(WORKER, serverEvent("overheard", { who: OTHER }))];
    await Promise.all(asked.map((one) => one.answered));
    const lines = said.slice(before_);
    const queued = lines.filter((line) => line.startsWith("queued ")).map((line) => /^queued \S+ - .+ #(\d+), \d+ waiting$/.exec(line)?.[1]);
    assert.equal(queued.length, 3, lines.join("\n"));
    assert.ok(lines.includes(`wrote ${WORKER} - queue x2 (#${queued[1]}..#${queued[2]}: message, overheard event), 0 waiting`), lines.join("\n"));
  });

  it("says in the log why a frame was not written: the turn open since when, and how many wait", async () => {
    const before_ = said.length;
    const one = tell(WORKER, userFrame("one"));
    const two = tell(WORKER, userFrame("two"));
    await Promise.all([one.answered, two.answered]);
    const lines = said.slice(before_);
    const held = lines.filter((line) => line.startsWith("unwritten "));
    assert.equal(held.length, 1, lines.join("\n"));
    assert.match(held[0], new RegExp(`^unwritten ${WORKER} - turn open since \\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z, 1 waiting$`));
    const after_ = lines.slice(lines.indexOf(held[0]) + 1);
    assert.ok(after_.some((line) => new RegExp(`^wrote ${WORKER} - queue x1 \\(#\\d+: user\\), \\d+ waiting$`).test(line)), lines.join("\n"));
  });

  it("says in the log that a seat on its way out took no new turn, and what it was ending as", async () => {
    const spawned = secretsIn(unarranged).length;
    await seatUp(OTHER, {
      OPENOVAI_STAND_IN_TOOL: JSON.stringify([{ name: "write_desk", arguments: { title: "restart by the stand-in", status: "going" } }]),
      OPENOVAI_STAND_IN_TOOL_ON: 'type="closing"',
    });
    const before_ = said.length;
    try {
      const going = await close(chat, OTHER, "restart");
      const after_ = tell(OTHER, userFrame("after"));
      await going.answered;
      const line = await waitFor(() => said.slice(before_).find((one) => one.startsWith(`unwritten ${OTHER} - ending=`)) ?? null);
      assert.equal(line, `unwritten ${OTHER} - ending=restart, 1 waiting`);
      await after_.answered;
      assert.ok(await waitFor(() => secretsIn(unarranged).length > spawned), "no successor was started");
    } finally {
      await endSeat(OTHER, 500);
    }
  });

  it("says in the log that the interrupt was written, and how long the run took to answer it", async () => {
    await seatUp(OTHER, { OPENOVAI_STAND_IN_SLOW: "4000" });
    const before_ = said.length;
    try {
      const slow = tell(OTHER, userFrame("slowly"));
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(await interrupt(OTHER), true);
      assert.deepEqual(await slow.answered, { interrupted: true, text: "interrupted" });
      const lines = said.slice(before_).filter((line) => line.startsWith("interrupt "));
      assert.equal(lines.length, 2, said.slice(before_).join("\n"));
      assert.match(lines[0], new RegExp(`^interrupt ${OTHER} - written, turn queue x1 \\(#\\d+: user\\)$`));
      assert.match(lines[1], new RegExp(`^interrupt ${OTHER} - result in \\d+ ms$`));
    } finally {
      await endSeat(OTHER, 500);
    }
  });

  it("says in the log when the run never answered the interrupt and the seat was freed anyway", async () => {
    await seatUp(OTHER, { OPENOVAI_STAND_IN_SLOW: "4000", OPENOVAI_STAND_IN_IGNORES_INTERRUPT: "1" });
    const before_ = said.length;
    try {
      const deaf = tell(OTHER, userFrame("deaf"));
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(await interrupt(OTHER, { patience: 300 }), true);
      assert.deepEqual(await deaf.answered, { interrupted: true, text: "interrupted" });
      const lines = said.slice(before_).filter((line) => line.startsWith(`interrupt ${OTHER} - no result`));
      assert.deepEqual(lines, [`interrupt ${OTHER} - no result after 300 ms — seat freed`]);
    } finally {
      await endSeat(OTHER, 500);
    }
  });

  // The User's words go into the turn under way while one of its calls is out, and that turn's one
  // result answers them; with no call out they wait (the stream's "a row typed behind a turn under
  // way" check). The stand-in holds its call out, and reads what arrives then into the turn.
  const CALL_OUT = { OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ name: "Bash", input: { command: "sleep 1" } }]]), OPENOVAI_STAND_IN_CALL_HOLDS: "1500", OPENOVAI_STAND_IN_REPLY: "done" };

  it("writes a User frame into the turn under way while a call is out, and answers it with that turn's one result", async () => {
    await seatUp(OTHER, CALL_OUT);
    const before_ = said.length;
    try {
      const first = tell(OTHER, userFrame("go"));
      await waitFor(() => (running(OTHER) ? true : null));
      await new Promise((resolve) => setTimeout(resolve, 300));
      let firstAnswered = false;
      first.answered.then(() => { firstAnswered = true; });
      let writtenBeforeAnswer = null;
      const joining = tell(OTHER, userFrame("and this"), { written: () => { writtenBeforeAnswer = !firstAnswered; } });
      assert.equal(writtenBeforeAnswer, true, "the User's frame was not written while the call was out");
      const [one, two] = await Promise.all([first.answered, joining.answered]);
      assert.deepEqual(two, one, "the joined frame was not answered by the turn it joined");
      const wrote = said.slice(before_).filter((line) => line.startsWith(`wrote ${OTHER} `));
      assert.equal(wrote.length, 2, wrote.join("\n"));
      assert.match(wrote[1], new RegExp(`^wrote ${OTHER} - queue x1 \\(#\\d+: user\\) into the turn open since \\S+, 0 waiting$`));
    } finally {
      await endSeat(OTHER, 500);
    }
  });

  it("keeps a message told while a call is out waiting, until a User frame pulls it in, in the order it came", async () => {
    await seatUp(OTHER, CALL_OUT);
    const before_ = said.length;
    try {
      const first = tell(OTHER, userFrame("go"));
      await new Promise((resolve) => setTimeout(resolve, 300));
      const message = tell(OTHER, messageFrame(LEADER, "a note"));
      assert.ok(said.slice(before_).some((line) => line.startsWith(`unwritten ${OTHER} - turn open since`)), said.slice(before_).join("\n"));
      assert.ok(!said.slice(before_).some((line) => line.includes("into the turn")), "a message went into the turn on its own");
      const typed = tell(OTHER, userFrame("and this"));
      const joined = said.slice(before_).filter((line) => line.includes("into the turn"));
      assert.equal(joined.length, 1, said.slice(before_).join("\n"));
      assert.match(joined[0], /queue x2 \(#\d+\.\.#\d+: message, user\) into the turn/);
      const [one, two, three] = await Promise.all([first.answered, message.answered, typed.answered]);
      assert.deepEqual([two, three], [one, one]);
    } finally {
      await endSeat(OTHER, 500);
    }
  });

  // The typing hold: a turn about to begin with none of the User's words in it waits while the
  // User types on the seat's panel — until the quiet after the last key, or the cap. The settings
  // are read from the instance at every drain, so a check sets them on the chat's config.
  async function typingOn(settings, check) {
    chat.config.typing = settings;
    await seatUp(OTHER);
    try {
      await check(said.length);
    } finally {
      delete chat.config.typing;
      await endSeat(OTHER, 500);
    }
  }
  const wroteRows = (from) => said.slice(from).filter((line) => line.startsWith(`wrote ${OTHER} `));

  it("holds a message told while the User types, and writes it once the quiet after the last key runs out", async () => {
    await typingOn({ quiet: 0.6, cap: 5 }, async (from) => {
      keyTyped(OTHER);
      const began = Date.now();
      let writtenAt = null;
      const note = tell(OTHER, messageFrame(LEADER, "a note"), { written: () => { writtenAt = Date.now(); } });
      assert.equal(writtenAt, null, "the message was written while the User was typing");
      assert.ok(said.slice(from).includes(`held ${OTHER} - typing, 1 waiting`), said.slice(from).join("\n"));
      await note.answered;
      assert.ok(writtenAt - began >= 500, `written after ${writtenAt - began} ms`);
      assert.match(wroteRows(from)[0], /, after typing held \d+\.\ds \(quiet\)$/);
    });
  });

  it("writes it at the cap however long the User keeps typing", async () => {
    await typingOn({ quiet: 5, cap: 0.6 }, async (from) => {
      keyTyped(OTHER);
      const keys = setInterval(() => keyTyped(OTHER), 100);
      try {
        const began = Date.now();
        await tell(OTHER, messageFrame(LEADER, "a note")).answered;
        assert.ok(Date.now() - began < 3000, "held past the cap");
        assert.match(wroteRows(from)[0], /, after typing held \d+\.\ds \(cap\)$/);
      } finally {
        clearInterval(keys);
      }
    });
  });

  it("never holds the User's own line, which takes what was held in with it", async () => {
    await typingOn({ quiet: 5, cap: 5 }, async (from) => {
      keyTyped(OTHER);
      const note = tell(OTHER, messageFrame(LEADER, "a note"));
      assert.equal(wroteRows(from).length, 0, "the message was not held");
      const line = tell(OTHER, userFrame("here it is"));
      assert.equal(wroteRows(from).length, 1, said.slice(from).join("\n"));
      assert.match(wroteRows(from)[0], /queue x2 \(#\d+\.\.#\d+: message, user\).*, after typing held \d+\.\ds \(user\)$/);
      const [one, two] = await Promise.all([note.answered, line.answered]);
      assert.deepEqual(two, one);
    });
  });

  it("holds nothing when the quiet is 0", async () => {
    await typingOn({ quiet: 0, cap: 30 }, async (from) => {
      keyTyped(OTHER);
      tell(OTHER, messageFrame(LEADER, "a note"));
      assert.equal(wroteRows(from).length, 1, said.slice(from).join("\n"));
      assert.ok(!said.slice(from).some((line) => line.startsWith(`held ${OTHER}`)));
    });
  });

  it("a seat ended during a hold answers what was held unread, and its timer writes nothing after", async () => {
    await typingOn({ quiet: 0.5, cap: 5 }, async (from) => {
      keyTyped(OTHER);
      const note = tell(OTHER, messageFrame(LEADER, "a note"));
      await endSeat(OTHER, 500);
      assert.equal((await note.answered).unread, true);
      await new Promise((resolve) => setTimeout(resolve, 800));
      assert.equal(wroteRows(from).length, 0, said.slice(from).join("\n"));
    });
  });

  it("takes a key from the page for a seat, and refuses one for nobody", async () => {
    assert.equal((await page("POST", `/sessions/${OTHER}/typing`)).status, 204);
    assert.equal((await page("POST", "/sessions/Nobody/typing")).status, 404);
  });

  it("an interrupt answers the frames that joined the turn as interrupted too", async () => {
    await seatUp(OTHER, CALL_OUT);
    try {
      const first = tell(OTHER, userFrame("go"));
      await new Promise((resolve) => setTimeout(resolve, 300));
      const joining = tell(OTHER, userFrame("and this"));
      assert.equal(await interrupt(OTHER), true);
      assert.deepEqual(await first.answered, { interrupted: true, text: "interrupted" });
      assert.deepEqual(await joining.answered, { interrupted: true, text: "interrupted" });
    } finally {
      await endSeat(OTHER, 500);
    }
  });

  // A turn the run began itself — its init finding no turn open — is a turn like any other for the
  // seat: busy while it runs, what is told meanwhile waits behind it, and its result answers
  // nobody. A result with no init before it is said and nothing more.
  const SELF = { OPENOVAI_STAND_IN_SELF_STARTS: "400", OPENOVAI_STAND_IN_REPLY: "done" };

  it("says in the log when the run begins a turn of its own", async () => {
    await seatUp(OTHER, SELF);
    const before_ = said.length;
    try {
      await tell(OTHER, userFrame("go")).answered;
      const line = await waitFor(() => said.slice(before_).find((one) => one.startsWith(`self-started ${OTHER} `)) ?? null);
      assert.equal(line, `self-started ${OTHER} - a turn the run began itself, nothing joined`);
    } finally {
      await endSeat(OTHER, 500);
    }
  });

  it("reads a seat busy while a turn it began itself runs, and idle once that turn's result is in", async () => {
    await seatUp(OTHER, SELF);
    const before_ = said.length;
    try {
      await tell(OTHER, userFrame("go")).answered;
      assert.equal(recordOf(OTHER).turn, null, "the seat was busy before the run began anything");
      await waitFor(() => (said.slice(before_).some((one) => one.startsWith(`self-started ${OTHER} `)) ? true : null));
      assert.notEqual(recordOf(OTHER).turn, null, "the seat read idle while the run's own turn ran");
      await waitFor(() => (recordOf(OTHER).turn === null ? true : null));
      assert.ok(!said.slice(before_).some((one) => one.startsWith(`unpaired ${OTHER} `)), "the run's own result was not paired with its turn");
    } finally {
      await endSeat(OTHER, 500);
    }
  });

  it("keeps what is told during a turn the run began itself waiting behind it, and writes it after that turn's result", async () => {
    await seatUp(OTHER, SELF);
    const before_ = said.length;
    try {
      await tell(OTHER, userFrame("go")).answered;
      await waitFor(() => (said.slice(before_).some((one) => one.startsWith(`self-started ${OTHER} `)) ? true : null));
      const after_ = tell(OTHER, userFrame("after"));
      assert.ok(said.slice(before_).some((one) => one.startsWith(`unwritten ${OTHER} - turn open since`)), said.slice(before_).join("\n"));
      assert.equal((await after_.answered).text, "done");
      const wrote = said.slice(before_).filter((one) => one.startsWith(`wrote ${OTHER} `));
      assert.equal(wrote.length, 2, said.slice(before_).join("\n"));
    } finally {
      await endSeat(OTHER, 500);
    }
  });

  it("says in the log when a result comes with no turn open, and nothing more", async () => {
    await seatUp(OTHER, { ...SELF, OPENOVAI_STAND_IN_UNPAIRED: "1" });
    const before_ = said.length;
    try {
      await tell(OTHER, userFrame("go")).answered;
      const line = await waitFor(() => said.slice(before_).find((one) => one.startsWith(`unpaired ${OTHER} `)) ?? null);
      assert.equal(line, `unpaired ${OTHER} - a result with no turn open`);
      assert.equal(recordOf(OTHER).turn, null);
    } finally {
      await endSeat(OTHER, 500);
    }
  });

  it("refuses a seat with no process, queues nothing, and says so in the log", async () => {
    const before_ = said.length;
    const asked = tell(OTHER, serverEvent("user-typed", { who: WORKER }, "go"));
    assert.deepEqual(asked, { refused: "no process" });
    assert.ok(said.slice(before_).includes(`dropped ${OTHER} - user-typed event, no process`), said.slice(before_).join("\n"));
    const jane = await seatUp(OTHER);
    const first = tell(OTHER, userFrame("hello"));
    await first.answered;
    assert.deepEqual(heardIn(jane.log), ["<user>hello</user>"]);
    await endSeat(OTHER, 500);
  });

  it("reads the answer among whatever else the run says", async () => {
    const noisy = await seatUp(OTHER, { OPENOVAI_STAND_IN_NOISE: "1", OPENOVAI_STAND_IN_REPLY: "found it" });
    const reply = await tell(OTHER, userFrame("look")).answered;
    assert.deepEqual(reply, { text: "found it", failed: false, silent: false });
    assert.ok(noisy.pid > 0);
    await endSeat(OTHER, 500);
  });

  it("says when a turn answered with nothing", async () => {
    await seatUp(OTHER, { OPENOVAI_STAND_IN_EMPTY: "1" });
    const reply = await tell(OTHER, userFrame("well?")).answered;
    assert.deepEqual(reply, { text: "", failed: false, silent: true });
    await endSeat(OTHER, 500);
  });

  it("settles every waiting turn when the process ends mid-turn, and holds nobody past the exit", async () => {
    const dying = await seatUp(OTHER, { OPENOVAI_STAND_IN_DIES: "1" });
    const first = tell(OTHER, userFrame("go"));
    const second = tell(OTHER, userFrame("and then"));
    const replies = await Promise.all([first.answered, second.answered]);
    assert.deepEqual(replies, [
      { ended: true, text: `${OTHER} ended before answering`, err: "" },
      { ended: true, unread: true, text: `${OTHER} ended before answering`, of: { kind: "user", from: null, event: null } },
    ]);
    assert.equal(running(OTHER), false);
    assert.equal(alive(dying.pid), false);
    assert.deepEqual(heardIn(dying.log), ["<user>go</user>"]);
  });

  it("says what the process said on stderr when it fell over saying something", async () => {
    const broken = await seatUp(OTHER, { OPENOVAI_STAND_IN_BROKEN: "1" }, { first: userFrame("go") });
    assert.equal(broken.asked.delivered, true);
    const reply = await broken.asked.answered;
    assert.deepEqual(reply, { ended: true, text: "a model was never reached", err: "a model was never reached" });
    assert.equal(running(OTHER), false);
  });
});

// ---------------------------------------------------------------------------------------------

describe("ending a seat", () => {
  it("closes the conversation, which ends a run between turns, and forgets the secret", async () => {
    const paul = await seatUp(WORKER);
    await tell(WORKER, userFrame("hello")).answered;
    assert.equal(await end(WORKER, 2000), true);
    assert.equal(running(WORKER), false);
    assert.equal(alive(paul.pid), false);
    assert.ok(fs.readFileSync(paul.log, "utf8").includes("\nleft: 1\n"), "the run was not let go of");
    assert.equal((await postPlain(`${url}/mcp/${paul.secret}`, { jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 401);
  });

  it("takes down a run that will not go once patience has run out", async () => {
    const stuck = await seatUp(WORKER, { OPENOVAI_STAND_IN_STUCK: "1" });
    const began = Date.now();
    assert.equal(await end(WORKER, 300), true);
    assert.ok(Date.now() - began >= 300, "it did not wait its patience out");
    assert.equal(alive(stuck.pid), false);
    assert.equal(running(WORKER), false);
  });

  it("answers false for a seat with no process", async () => {
    assert.equal(await end(WORKER, 100), false);
  });

  it("ends every seat at once", async () => {
    await seatUp(WORKER);
    await seatUp(OTHER);
    assert.deepEqual(runningSeats().sort(), [OTHER, WORKER]);
    await endEvery(500);
    assert.deepEqual(runningSeats(), []);
  });
});

// What a session starts ends with it. A process carries the seat it was started under, in its
// environment, and so does everything the process starts; when the session is gone, whatever
// still carries the seat is ended — a browser, a preview server, a process nobody remembers —
// and the log says what was.
describe("what a seat left running", () => {
  it("is told its seat, in its environment", async () => {
    const paul = await seatUp(WORKER);
    assert.deepEqual(seatsIn(paul.log), [WORKER]);
    await end(WORKER, 2000);
  });

  it("ends with its session, however the session ended, and is said in the log", async () => {
    const paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_LEAVES: "1" });
    // The stand-in logs what it left after the secret seatUp waits for, so the pid is waited for too.
    const left = await waitFor(() => leftRunningIn(paul.log)[0]);
    assert.ok(left !== null, "the run left nothing running");
    assert.equal(alive(left), true);
    const logged = said.length;
    assert.equal(await end(WORKER, 2000), true);
    assert.equal(alive(left), false, `pid ${left} is still there`);
    assert.ok(
      said.slice(logged).some((line) => line.startsWith(`leftovers ${WORKER} - ended `) && line.includes(`(pid ${left})`)),
      said.slice(logged).join("\n"),
    );
  });

  it("is ended when the session ends on its own, with nobody asking for it", async () => {
    const paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_LEAVES: "1", OPENOVAI_STAND_IN_DIES: "1" });
    const left = await waitFor(() => leftRunningIn(paul.log)[0]);
    assert.ok(left !== null, "the run left nothing running");
    assert.equal(alive(left), true);
    await tell(WORKER, userFrame("go")).answered;
    assert.ok(await waitFor(() => (running(WORKER) ? null : true)), "the seat is still running");
    assert.ok(await waitFor(() => (alive(left) ? null : true)), `pid ${left} is still there`);
    // A Worker gone on its own is told to the Leader, which starts it: not this check's business.
    await end(LEADER, 500);
  });
});

// ---------------------------------------------------------------------------------------------

describe("the tools a session is served", () => {
  let martin;
  let paul;

  before(async () => {
    martin = await seatUp(LEADER);
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_REPLY: "pong", OPENOVAI_STAND_IN_SLOW: "300" });
  });

  after(async () => {
    await endEvery(500);
  });

  it("serves the Leader exactly what BUILT_IN names but done, and a Worker message, room, index, validate, diff, write_desk and done", async () => {
    assert.deepEqual(await listed(martin.secret), BUILT_IN.filter((name) => name !== "done"));
    assert.deepEqual(await listed(paul.secret), ["message", "room", "index", "validate", "diff", "write_desk", "done"]);
  });

  it("binds who is calling into every tool, so none of them reads it from an argument", () => {
    const tools = toolsFor(chat, { seat: WORKER, role: WORKS });
    for (const one of tools) {
      assert.equal(typeof one.run, "function", `${one.name} has no run`);
      assert.equal(one.run.length <= 1, true, `${one.name} takes more than its arguments`);
    }
  });

  it("says who a message is from by the secret it came over, whatever the arguments claim", async () => {
    const before_ = heardIn(martin.log).length;
    const said_ = await tool(paul.secret, "message", { to: LEADER, text: "hello", from: LEADER });
    assert.equal(said_.refused, false, said_.text);
    const heard = await told(martin.log, before_ + 1);
    assert.equal(heard.at(-1), `<message from="${WORKER}">hello</message>`);
  });

  // The call comes back the moment the addressee has the message; nobody's turn is held for
  // anybody else's, and what the addressee says at the end of its turn is its own — on its
  // panel, never handed back as the call's result.
  it("comes back at once, with nothing of the reply in it", async () => {
    const began = Date.now();
    const before_ = panel(instance, WORKER).length;
    const heard = heardIn(paul.log).length;
    const said_ = await tool(martin.secret, "message", { to: WORKER, text: "ping" });
    assert.equal(said_.refused, false, said_.text);
    assert.equal(said_.text, `sent to ${WORKER}`);
    assert.ok(Date.now() - began < 300, "it waited for the turn");
    assert.equal((await told(paul.log, heard + 1)).at(-1), `<message from="${LEADER}">ping</message>`);
    await waitFor(() => (panel(instance, WORKER).length >= before_ + 2 ? true : null));
    const rows = panel(instance, WORKER).slice(before_);
    assert.deepEqual(rows.map((row) => [row.from, row.to, row.text]), [
      [LEADER, WORKER, "ping"],
      [WORKER, undefined, "pong"],
    ]);
    assert.match(rows[0].msg, /^[0-9a-f-]{36}$/, "the message has an id");
    assert.equal(rows[1].msg, undefined, "what the addressee said is its own reply, not a message back");
  });

  // The call is a row of the caller's own log the moment its outcome is known, under the id the
  // addressee's row carries: the page takes a click on one to the other.
  it("writes the call on the caller's panel with its outcome, under the id the addressee's row carries", () => {
    const mine = panel(instance, LEADER).findLast((row) => row.outcome !== undefined);
    assert.deepEqual([mine.from, mine.to, mine.text, mine.outcome, mine.why], [LEADER, WORKER, "ping", "sent", undefined]);
    assert.equal(mine.msg, panel(instance, WORKER).at(-2).msg, "one id per message, on both logs");
  });

  it("refuses a message to nobody, and delivers nothing to anybody", async () => {
    const before_ = [heardIn(martin.log).length, heardIn(paul.log).length];
    const said_ = await tool(paul.secret, "message", { to: "Nobody", text: "hello" });
    assert.equal(said_.refused, true);
    assert.equal(said_.text, "nobody called Nobody works here");
    assert.deepEqual([heardIn(martin.log).length, heardIn(paul.log).length], before_);
  });

  it("records a message nobody could take as not sent, on the caller's panel only", async () => {
    const leaderRows = panel(instance, LEADER).length;
    await tool(paul.secret, "message", { to: "Nobody", text: "hello" });
    const last = panel(instance, WORKER).at(-1);
    assert.deepEqual([last.from, last.to, last.text, last.outcome, last.why], [WORKER, "Nobody", "hello", "not sent", "nobody called Nobody works here"]);
    assert.equal(panel(instance, LEADER).length, leaderRows, "a row landed on the Leader's panel");
  });

  // The Leader's answer to a Worker is a message the other way, made with the tool, or it stays
  // on the Leader's own panel: nothing goes back to the Worker on its own.
  it("records a Worker's call on its own log and the receipt on the Leader's, and hands nothing back", async () => {
    const mine = panel(instance, WORKER).length;
    const theirs = panel(instance, LEADER).length;
    const said_ = await tool(paul.secret, "message", { to: LEADER, text: "a question" });
    assert.equal(said_.refused, false, said_.text);
    assert.equal(said_.text, `sent to ${LEADER}`);
    const own = panel(instance, WORKER).slice(mine);
    assert.deepEqual(own.map((r) => [r.from, r.to, r.text, r.outcome]), [[WORKER, LEADER, "a question", "sent"]]);
    await waitFor(() => (panel(instance, LEADER).length >= theirs + 2 ? true : null));
    const rows = panel(instance, LEADER).slice(theirs);
    assert.deepEqual(rows.map((r) => [r.from, r.to, r.text, r.outcome]), [
      [WORKER, LEADER, "a question", undefined],
      [LEADER, undefined, "a reply", undefined],
    ]);
    assert.equal(rows[0].msg, own[0].msg, "the question carries one id on both logs");
    assert.equal(rows[1].msg, undefined, "the Leader's reply is its own, not a message back");
    assert.equal(panel(instance, WORKER).length, mine + 1, "something landed on the Worker's panel on its own");
  });

  it("records a refused message on the caller's log with the reason", async () => {
    await tool(paul.secret, "message", { to: WORKER, text: "hello me" });
    const last = panel(instance, WORKER).at(-1);
    assert.deepEqual([last.from, last.to, last.text, last.outcome, last.why], [WORKER, WORKER, "hello me", "refused", "that is you"]);
  });

  it("refuses a message to yourself", async () => {
    const before_ = heardIn(paul.log).length;
    const said_ = await tool(paul.secret, "message", { to: WORKER, text: "hello me" });
    assert.equal(said_.refused, true);
    assert.equal(said_.text, "that is you");
    assert.equal(heardIn(paul.log).length, before_);
  });

  it("refuses a message with nothing in it", async () => {
    const said_ = await tool(paul.secret, "message", { to: LEADER, text: "   " });
    assert.equal(said_.refused, true);
    assert.equal(said_.text, "a message needs some text");
  });

  let othersRows = 0;
  it("never starts a seat for a message: no process is a refusal", async () => {
    othersRows = panel(instance, OTHER).length;
    const logsBefore = fs.readdirSync(standIn).length;
    const said_ = await tool(martin.secret, "message", { to: OTHER, text: "wake up" });
    assert.equal(said_.refused, true);
    assert.equal(said_.text, `${OTHER} has no process`);
    assert.equal(running(OTHER), false);
    assert.equal(fs.readdirSync(standIn).length, logsBefore, "something was started");
  });

  it("a message to a seat without a process is not sent, and says so on the caller's panel", () => {
    const last = panel(instance, LEADER).at(-1);
    assert.deepEqual([last.from, last.to, last.text, last.outcome, last.why], [LEADER, OTHER, "wake up", "not sent", `${OTHER} has no process`]);
    assert.equal(panel(instance, OTHER).length, othersRows, "a row landed on the panel of a seat that got nothing");
  });

  it("says on the addressee's panel when its process ended before answering; the call itself went", async () => {
    await seatUp(OTHER, { OPENOVAI_STAND_IN_DIES: "1" });
    const said_ = await tool(martin.secret, "message", { to: OTHER, text: "go" });
    assert.equal(said_.refused, false, said_.text);
    assert.equal(said_.text, `sent to ${OTHER}`);
    await waitFor(() => (panel(instance, OTHER).at(-1)?.failed === true ? true : null));
    const last = panel(instance, OTHER).at(-1);
    assert.equal(last.from, SERVER);
    assert.equal(last.text, `${OTHER} stopped before answering`);
  });

  // A turn with no words ends with the silent row; a turn that said only `<noop/>` ends with the
  // noop row alone, which the page does not draw, so the panel shows nothing at all.
  it("ends a turn that said only <noop/> with no silent row", async () => {
    const endings = async (environment, ended) => {
      if (running(OTHER)) await endSeat(OTHER, 500);
      await seatUp(OTHER, environment);
      const rows = panel(instance, OTHER).length;
      const said_ = await tool(martin.secret, "message", { to: OTHER, text: "anything?" });
      assert.equal(said_.refused, false, said_.text);
      await waitFor(() => (panel(instance, OTHER).slice(rows).some(ended) ? true : null));
      await new Promise((resolve) => setTimeout(resolve, 300));
      return panel(instance, OTHER).slice(rows).filter((row) => row.from === OTHER).map((row) => [row.noop, row.silent]);
    };
    try {
      assert.deepEqual(await endings({ OPENOVAI_STAND_IN_EMPTY: "1" }, (row) => row.silent === true), [[undefined, true]]);
      assert.deepEqual(await endings({ OPENOVAI_STAND_IN_REPLY: "<noop/>" }, (row) => row.noop === true), [[true, undefined]]);
    } finally {
      if (running(OTHER)) await endSeat(OTHER, 500);
    }
  });

  // "second" and "third" wait behind "first" and go in as one turn; the process ends under it.
  it("says a turn of several frames stopped once, not once a frame", async () => {
    const slow = await seatUp(OTHER, { OPENOVAI_STAND_IN_SLOW: "2000" });
    const rows = panel(instance, OTHER).length;
    for (const text of ["first", "second", "third"]) {
      const said_ = await tool(martin.secret, "message", { to: OTHER, text });
      assert.equal(said_.refused, false, said_.text);
    }
    await waitFor(() => (queuesHeardIn(slow.log).length >= 2 ? true : null));
    assert.equal(childrenOf(queuesHeardIn(slow.log)[1]).length, 2, "the second turn did not hold two frames");
    process.kill(slow.pid, "SIGKILL");
    await waitFor(() => (running(OTHER) ? null : true));
    await new Promise((resolve) => setTimeout(resolve, 300));
    const ended = panel(instance, OTHER).slice(rows).filter((row) => row.failed === true);
    assert.deepEqual(ended.map((row) => row.text), [`${OTHER} stopped before answering`]);
  });

  // The Leader's turn asks Paul something and Paul, before answering, messages the Leader: with
  // nobody's turn held for anybody's, the message is simply the Leader's next turn.
  it("takes a message from the one it is itself messaging: nobody waits, so nothing can wait for itself", async () => {
    const before_ = heardIn(martin.log).length;
    const said_ = await tool(paul.secret, "message", { to: LEADER, text: "one thing first" });
    assert.equal(said_.refused, false, said_.text);
    const heard = await told(martin.log, before_ + 1);
    assert.equal(heard.at(-1), `<message from="${WORKER}">one thing first</message>`);
  });

  it("tells a session who works here, who runs, and which one it is", async () => {
    const room = JSON.parse((await tool(paul.secret, "room")).text);
    assert.deepEqual(
      room.seats.map((seat) => [seat.name, seat.role, seat.model, seat.running, seat.you]),
      [
        [LEADER, LEADS, LEADER_MODEL, true, false],
        [OTHER, WORKS, WORKER_MODEL, false, false],
        [WORKER, WORKS, WORKER_MODEL, true, true],
      ],
    );
  });

  it("serves a tool of the instance's own after its own, handing it who is calling", async () => {
    const seen = [];
    const plugin = {
      name: "weather",
      description: "what it is like outside",
      inputSchema: { type: "object", properties: { where: { type: "string" } } },
      run(args, caller) {
        seen.push({ args, caller });
        return { text: `sunny in ${args.where}` };
      },
    };
    chat.plugins = [plugin];
    try {
      assert.deepEqual(await listed(martin.secret), [...BUILT_IN.filter((name) => name !== "done"), "weather"]);
      const said_ = await tool(paul.secret, "weather", { where: "Oslo" });
      assert.equal(said_.text, "sunny in Oslo");
      assert.deepEqual(seen, [{ args: { where: "Oslo" }, caller: { seat: WORKER, role: WORKS, root: instance, config: chat.config } }]);
      const fromLeader = await tool(martin.secret, "weather", { where: "Rome" });
      assert.equal(fromLeader.text, "sunny in Rome");
      assert.equal(seen.at(-1).caller.role, LEADS);
    } finally {
      chat.plugins = [];
    }
  });

  it("refuses a call whose arguments do not fit what the tool declared, in one line naming the argument, before the tool sees it", async () => {
    const seen = [];
    chat.plugins = [
      {
        name: "brew",
        description: "makes a drink",
        inputSchema: {
          type: "object",
          properties: {
            what: { type: "string" },
            how: { type: "string", enum: ["hot", "cold"] },
            cups: { type: "integer" },
          },
          required: ["what"],
          additionalProperties: false,
        },
        run(args) {
          seen.push(args);
          return { text: `${args.what}, ${args.how ?? "as it comes"}` };
        },
      },
    ];
    try {
      const unfit = async (args) => {
        const said_ = await tool(paul.secret, "brew", args);
        assert.equal(said_.refused, true, JSON.stringify(said_));
        return said_.text;
      };
      assert.equal(await unfit({}), "brew: what is required");
      assert.equal(await unfit({ what: 3 }), "brew: what is not a string");
      assert.equal(await unfit({ what: "tea", how: "warm" }), "brew: how is not one of hot, cold");
      assert.equal(await unfit({ what: "tea", cups: 1.5 }), "brew: cups is not a whole number");
      assert.equal(await unfit({ what: "tea", milk: true }), "brew: milk is not an argument it takes");
      assert.deepEqual(seen, [], "a call that did not fit reached the tool");
      assert.equal((await tool(paul.secret, "brew", { what: "tea", how: "hot", cups: 2 })).text, "tea, hot");
      assert.deepEqual(seen, [{ what: "tea", how: "hot", cups: 2 }]);
      // The chat's own tools are held to the same line, and a refusal about what an argument
      // means stays theirs, after it.
      assert.equal((await tool(paul.secret, "message", { to: LEADER })).text, "message: text is required");
      assert.equal((await tool(paul.secret, "message", { to: LEADER, text: " " })).text, "a message needs some text");
    } finally {
      chat.plugins = [];
    }
  });

  it("refuses for a tool of the instance's own that answers outside the shape", async () => {
    chat.plugins = [{ name: "odd", description: "answers wrongly", inputSchema: { type: "object", properties: {} }, run: () => 42 }];
    try {
      const said_ = await tool(paul.secret, "odd");
      assert.equal(said_.refused, true);
      assert.match(said_.text, /^odd answered with nothing that can be passed on/);
    } finally {
      chat.plugins = [];
    }
  });
});

// ---------------------------------------------------------------------------------------------

// A message from one Worker to another is heard by the Leader the way a line the User types on a
// Worker's panel is: a row on the Leader's panel, `<sender> → <addressee>` with the words, and a
// server event on its next turn. Told, not asked; nothing waits on it; the addressee's delivery is
// what it was. A message to or from the Leader is heard already and gets nothing more.
describe("what one Worker says to another", () => {
  let martin;
  let paul;
  let sam;

  before(async () => {
    remove(panelFile(instance, LEADER), panelFile(instance, WORKER), panelFile(instance, OTHER));
    martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_REPLY: "heard" });
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_REPLY: "on it" });
    sam = await seatUp(OTHER, { OPENOVAI_STAND_IN_REPLY: "got it" });
  });

  after(async () => {
    await endEvery(500);
  });

  it("reaches the addressee as the message it is, and the Leader as an overheard event with the words", async () => {
    const said_ = await tool(paul.secret, "message", { to: OTHER, text: "the fixture is yours" });
    assert.equal(said_.refused, false, said_.text);
    assert.equal(said_.text, `sent to ${OTHER}`);
    assert.deepEqual(await told(sam.log, 1), [`<message from="${WORKER}">the fixture is yours</message>`]);
    assert.deepEqual(await told(martin.log, 1), [`<server-event type="overheard" from="${WORKER}" to="${OTHER}">the fixture is yours</server-event>`]);
  });

  it("lands on the Leader's panel as a row from the sender to the addressee, under the id both ends carry", async () => {
    await waitFor(() => (panel(instance, LEADER).length >= 2 ? true : null));
    const rows = panel(instance, LEADER);
    assert.deepEqual([rows[0].from, rows[0].to, rows[0].text, rows[0].overheard, rows[0].outcome], [WORKER, OTHER, "the fixture is yours", true, undefined]);
    assert.equal(rows[0].msg, panel(instance, WORKER).at(-1).msg, "the sender's row and the Leader's carry one id");
    assert.equal(rows[0].msg, panel(instance, OTHER)[0].msg, "the addressee's row and the Leader's carry one id");
    assert.deepEqual([rows[1].from, rows[1].text], [LEADER, "heard"]);
    const shown = JSON.parse((await page("GET", `/sessions/${LEADER}/messages`)).body).messages;
    assert.deepEqual(shown, read(instance, LEADER));
  });

  it("hears nothing more for a message to or from the Leader", async () => {
    const heard = heardIn(martin.log).length;
    const rows = panel(instance, LEADER).length;
    assert.equal((await tool(martin.secret, "message", { to: WORKER, text: "ping" })).text, `sent to ${WORKER}`);
    assert.equal((await tool(paul.secret, "message", { to: LEADER, text: "a question" })).text, `sent to ${LEADER}`);
    await waitFor(() => (panel(instance, LEADER).length >= rows + 3 ? true : null));
    assert.deepEqual(heardIn(martin.log).slice(heard), [`<message from="${WORKER}">a question</message>`]);
    assert.deepEqual(
      panel(instance, LEADER).slice(rows).map((row) => [row.from, row.to, row.overheard, row.outcome]),
      [[LEADER, WORKER, undefined, "sent"], [WORKER, LEADER, undefined, undefined], [LEADER, undefined, undefined, undefined]],
    );
  });
});

// ---------------------------------------------------------------------------------------------

describe("what the User types", () => {
  let martin;
  let paul;

  before(async () => {
    // Panels are files, and the describes above wrote on them: these checks read rows by position.
    remove(panelFile(instance, LEADER), panelFile(instance, WORKER));
    martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_REPLY: "noted" });
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_REPLY: "on it" });
  });

  after(async () => {
    await endEvery(500);
  });

  it("reaches the seat as the User's own frame, and the Leader as a server event", async () => {
    const answered = await page("POST", `/sessions/${WORKER}/message`, { text: "go" });
    assert.equal(answered.status, 200);
    assert.deepEqual(JSON.parse(answered.body), { delivered: true, leaderTold: true });
    assert.deepEqual(await told(paul.log, 1), ["<user>go</user>"]);
    assert.deepEqual(await told(martin.log, 1), [`<server-event type="user-typed" who="${WORKER}">go</server-event>`]);
  });

  it("lands on the seat's panel as the User's row, with the reply under it", async () => {
    await waitFor(() => (panel(instance, WORKER).length >= 2 ? true : null));
    const rows = panel(instance, WORKER);
    assert.equal(rows[0].from, "user");
    assert.equal(rows[0].text, "go");
    assert.equal(rows[0].delivered, true, "the row is not marked delivered once its frame went in");
    assert.match(rows[0].deliveredAt ?? "", /^\d{4}-\d\d-\d\dT[\d:.]+Z$/, "the row does not carry the time its frame went in");
    assert.ok(Date.parse(rows[0].deliveredAt) >= Date.parse(rows[0].at), "the row went in before it was typed");
    assert.equal(rows[1].from, WORKER);
    assert.equal(rows[1].text, "on it");
    assert.equal(rows[1].delivered, undefined, "a reply is nobody's delivery");
    const shown = JSON.parse((await page("GET", `/sessions/${WORKER}/messages`)).body).messages;
    assert.deepEqual(shown, read(instance, WORKER));
  });

  it("shows the Leader what was typed to whom, and what the Leader made of it", async () => {
    await waitFor(() => (panel(instance, LEADER).length >= 2 ? true : null));
    const rows = panel(instance, LEADER);
    assert.equal(rows[0].from, "user");
    assert.equal(rows[0].typedTo, WORKER);
    assert.equal(rows[0].text, "go");
    assert.equal(rows[1].from, LEADER);
    assert.equal(rows[1].text, "noted");
  });

  it("frames a word to the Leader as the User's own, and tells nobody else", async () => {
    const rows = panel(instance, LEADER).length;
    const answered = await page("POST", `/sessions/${LEADER}/message`, { text: "how is it going" });
    assert.deepEqual(JSON.parse(answered.body), { delivered: true });
    // Once the reply is on the panel the turn is over, and whatever else the Leader was going to
    // be told about this would be in its log by now.
    await waitFor(() => (panel(instance, LEADER).length >= rows + 2 ? true : null));
    assert.deepEqual(heardIn(martin.log), [`<server-event type="user-typed" who="${WORKER}">go</server-event>`, "<user>how is it going</user>"]);
    assert.deepEqual(panel(instance, LEADER).slice(rows).map((row) => [row.from, row.typedTo, row.text]), [["user", undefined, "how is it going"], [LEADER, undefined, "noted"]]);
    assert.deepEqual(heardIn(paul.log), ["<user>go</user>"]);
  });

  // A reference in the line to a row of that panel goes in after the words, the whole row; one
  // that names no row goes in as typed and nothing more. The row is kept exactly as typed. Who
  // wrote the row is named: the seat for its own reply, the User's name for the User's line.
  it("carries every row a reference in the line names, whole, after the words", async () => {
    const before = panel(instance, LEADER);
    // Two rows in one millisecond are one reference, on purpose, and the stand-in answers in the
    // millisecond it was asked in often enough: the rows named are ones no other row shares a time
    // with.
    const alone = (row) => before.filter((other) => refTo(other.at) === refTo(row.at)).length === 1;
    const noted = before.findLast((row) => row.from === LEADER && alone(row));
    const asked = before.findLast((row) => row.from === "user" && alone(row));
    assert.ok(noted !== undefined && asked !== undefined, "no reply and no line of the User's with a time of its own on the panel");
    const text = `${refTo(noted.at)} good. ${refTo(asked.at)} (ref/00:00:00/001) nothing`;
    const queues = queuesHeardIn(martin.log).length;
    await page("POST", `/sessions/${LEADER}/message`, { text });
    await waitFor(() => (queuesHeardIn(martin.log).length > queues ? true : null));
    const heard = queuesHeardIn(martin.log).at(-1);
    const clock = (row) => /^\(ref\/(.+)\)$/.exec(refTo(row.at))[1];
    const ref = (row, from) => `<ref to="${clock(row)}" from="${from}" at="${localAt(row.at).replace(".", "\\.")}">${row.text}</ref>`;
    assert.match(heard, new RegExp(`<user at="\\d\\d:\\d\\d">\\(ref/${clock(noted)}\\) good\\. \\(ref/${clock(asked)}\\) \\(ref/00:00:00/001\\) nothing\\n    ${ref(noted, LEADER)}\\n    ${ref(asked, USER)}\\n  </user>`));
    assert.equal(heard.split("<ref ").length - 1, 2, "a reference that names no row got a <ref>");
    assert.equal(panel(instance, LEADER)[before.length].text, text, "the row is not kept as typed");
  });

  // The Leader is told of a line typed on a Worker's panel, and cannot resolve its references
  // against rows it does not have: they go in the event, resolved against the Worker's.
  it("tells the Leader the rows a line typed on a Worker names, resolved on the Worker's panel", async () => {
    const before = panel(instance, WORKER);
    const onIt = before.findLast((row) => row.from === WORKER);
    const go = before.findLast((row) => row.from === "user");
    const text = `${refTo(onIt.at)} and ${refTo(go.at)}`;
    const queues = queuesHeardIn(martin.log).length;
    await page("POST", `/sessions/${WORKER}/message`, { text });
    await waitFor(() => (queuesHeardIn(martin.log).length > queues ? true : null));
    const heard = queuesHeardIn(martin.log).at(-1);
    const clock = (row) => /^\(ref\/(.+)\)$/.exec(refTo(row.at))[1];
    const ref = (row, from) => `<ref to="${clock(row)}" from="${from}" at="${localAt(row.at).replace(".", "\\.")}">${row.text}</ref>`;
    assert.match(heard, new RegExp(`<server-event type="user-typed" who="${WORKER}"[^>]*>\\(ref/${clock(onIt)}\\) and \\(ref/${clock(go)}\\)\\n    ${ref(onIt, WORKER)}\\n    ${ref(go, USER)}\\n  </server-event>`));
  });

  // A run that cannot go on — not logged in, a window spent — says why as text and then results
  // in the same words as an error: the words land once, as the failed row, not once plain and
  // once failed.
  it("shows a turn that failed in its own words as one failed row, not two", async () => {
    await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_FAILS: "1", OPENOVAI_STAND_IN_REPLY: "Not logged in · Please run /login" });
    const answered = await page("POST", `/sessions/${WORKER}/message`, { text: "go" });
    assert.deepEqual(JSON.parse(answered.body), { delivered: true, leaderTold: true });
    await waitFor(() => (panel(instance, WORKER).some((row) => row.failed === true) ? true : null));
    await new Promise((resolve) => setTimeout(resolve, 100));
    const said = panel(instance, WORKER).filter((row) => row.from === WORKER);
    assert.deepEqual(said.map((row) => [row.text, row.failed]), [["Not logged in · Please run /login", true]], "the failed words landed twice, or not as failed");
  });

  // A sign-in Claude Code could not renew fails every turn in its documented sentence, which does
  // not say what an instance does about it: the server says it after the failed row, once for a
  // run of failures, and again only after a turn the seat answered.
  it("says in plain words to run ovai login after an expired sign-in, once for a run of failures", async () => {
    const expired = "Failed to authenticate: OAuth session expired and could not be refreshed";
    if (running(WORKER)) await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_FAILS: "[false, true, true, false, true]", OPENOVAI_STAND_IN_REPLY: expired });
    for (let turn = 1; turn <= 5; turn++) {
      await page("POST", `/sessions/${WORKER}/message`, { text: `line ${turn}` });
      await waitFor(() => (panel(instance, WORKER).filter((row) => row.from === WORKER).length === turn ? true : null));
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    const shown = panel(instance, WORKER)
      .filter((row) => row.from === WORKER || row.from === SERVER)
      .map((row) => (row.from === SERVER ? row.text : row.failed === true ? "failed" : "answered"));
    assert.deepEqual(shown, ["answered", "failed", SIGN_IN_ROW, "failed", "answered", "failed", SIGN_IN_ROW]);
  });

  // A run the service will not take at all — a model this Claude Code has not got, a key that is
  // not there — answers every turn as an error. The words it said are the only thing that says
  // what to do about it, so they go in the log as they came; and a seat whose very first turn came
  // back that way has never worked and never will, so it is ended rather than left looking well.
  const DEAD = "API Error: 400 Claude Code 2.1.278 does not support this model";

  it("ends a seat whose first turn came back an error from the service, saying what the service said", async () => {
    if (running(WORKER)) await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    const from = said.length;
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_FAILS: "1", OPENOVAI_STAND_IN_REPLY: DEAD });
    const answered = await page("POST", `/sessions/${WORKER}/message`, { text: "go" });
    assert.deepEqual(JSON.parse(answered.body), { delivered: true, leaderTold: true });
    assert.ok(await waitFor(() => (running(WORKER) ? null : true)), `${WORKER} was left running`);
    assert.ok(said.slice(from).includes(`died ${WORKER} - ${DEAD}`), said.slice(from).join("\n"));
  });

  // A seat that has answered before is a seat that works: one turn the service refused is a row
  // and nothing else. Ending it there would cost a round's work over a failure that passes.
  it("keeps a seat whose later turn came back an error: the words are logged and the seat lives", async () => {
    if (running(WORKER)) await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    const from = said.length;
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_FAILS: "[false, true]", OPENOVAI_STAND_IN_REPLY: DEAD });
    await page("POST", `/sessions/${WORKER}/message`, { text: "go" });
    await waitFor(() => (panel(instance, WORKER).some((row) => row.from === WORKER) ? true : null));
    await page("POST", `/sessions/${WORKER}/message`, { text: "again" });
    assert.ok(await waitFor(() => (said.slice(from).includes(`died ${WORKER} - ${DEAD}`) ? true : null)), said.slice(from).join("\n"));
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(running(WORKER), true, "a seat that had already answered was ended by one failed turn");
  });

  // A Leader whose process is gone leaves no row on its panel — the head and the bottom line say so
  // (panels.mjs) — and the next one is a fresh run: no resume, no continue, nothing of the context
  // it had; the desk is its only memory.
  it("leaves no row on the Leader's panel when its process is gone, and starts a fresh one for the event, the event its first line", async () => {
    // The Worker it posts to is its own: the checks above leave a seat whose turns die at the
    // service, and such a seat is now one that ends.
    if (running(WORKER)) await endSeat(WORKER, 500);
    paul = await seatUp(WORKER);
    const rows = panel(instance, LEADER).length;
    const stamps = read(instance, LEADER).filter((row) => row.stamp === true).length;
    await endSeat(LEADER, 500);
    assert.equal(running(LEADER), false);
    await waitFor(() => (read(instance, LEADER).filter((row) => row.stamp === true).length > stamps ? true : null));
    assert.deepEqual(panel(instance, LEADER).slice(rows), [], "a row was left on the panel of a Leader whose process ended");
    assert.ok(!read(instance, LEADER).some((row) => row.divider === true), "a divider row says the Leader left");
    const spawned = await spawnedBy(LEADER, () => page("POST", `/sessions/${WORKER}/message`, { text: "carry on" }));
    assert.deepEqual(JSON.parse(spawned.result.body), { delivered: true, leaderTold: true });
    assert.equal((await told(paul.log, 1)).at(-1), "<user>carry on</user>");
    assert.deepEqual(await told(spawned.log, 1), [`<server-event type="user-typed" who="${WORKER}">carry on</server-event>`]);
    const argv = callsIn(spawned.log)[0];
    assert.ok(!/--resume|--continue/.test(argv), argv);
    assert.deepEqual([panel(instance, LEADER)[rows].from, panel(instance, LEADER)[rows].typedTo], ["user", WORKER], "the typed line is not the first row after the Leader's last");
    martin = spawned;
  });

  it("says when the seat itself has no process, on the panel too", async () => {
    await endSeat(WORKER, 500);
    const answered = await page("POST", `/sessions/${WORKER}/message`, { text: "anybody there" });
    assert.deepEqual(JSON.parse(answered.body), { delivered: false, leaderTold: true });
    const rows = panel(instance, WORKER).slice(-2);
    assert.deepEqual([rows[0].from, rows[0].text, rows[0].delivered], ["user", "anybody there", undefined], "a row nobody took reads delivered");
    assert.deepEqual([rows[1].from, rows[1].text, rows[1].failed], [SERVER, `${WORKER} has no process`, true]);
  });

  it("refuses a message with nothing in it, or nothing it can read", async () => {
    const empty = await page("POST", `/sessions/${LEADER}/message`, { text: " " });
    assert.equal(empty.status, 400);
    assert.deepEqual(JSON.parse(empty.body), { error: "a message needs some text" });
    const broken = await fetch(`${url}/sessions/${LEADER}/message`, {
      method: "POST",
      headers: { cookie: signedIn(), origin: url },
      body: "not json",
    });
    assert.equal(broken.status, 400);
  });
});

// ---------------------------------------------------------------------------------------------

// The stream, read here with fetch on the body the way a browser's EventSource would read it, with
// the session cookie the browser carries. `query` is `&since=…` pairs, as many as the page has
// counts for. Every client opened is closed by the describe that opened it.
const open = [];

async function listen(query = "") {
  const controller = new AbortController();
  const response = await fetch(`${url}/events${query.replace(/^&/, "?")}`, { headers: { cookie: signedIn() }, signal: controller.signal });
  const events = [];
  const client = { status: response.status, type: response.headers.get("content-type"), events, close: () => controller.abort() };
  open.push(client);
  if (response.status !== 200) {
    return client;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }
        rest += decoder.decode(value, { stream: true });
        let at;
        while ((at = rest.indexOf("\n\n")) !== -1) {
          const block = rest.slice(0, at);
          rest = rest.slice(at + 2);
          const fields = {};
          for (const line of block.split("\n")) {
            const colon = line.indexOf(": ");
            fields[line.slice(0, colon)] = line.slice(colon + 2);
          }
          events.push({ id: Number(fields.id), name: fields.event, data: JSON.parse(fields.data) });
        }
      }
    } catch {
      // closed by the check
    }
  })();
  return client;
}

function about(client, name, kind = "seat") {
  return client.events.filter((event) => event.name === kind && (event.data.name ?? event.data.seat) === name);
}

async function until(client, predicate) {
  assert.ok(await waitFor(() => (client.events.some(predicate) ? true : null)), client.events.map((event) => `${event.name} ${JSON.stringify(event.data).slice(0, 120)}`).join("\n"));
}


// ---------------------------------------------------------------------------------------------

// What a Worker's tool calls write: one line per call on its own conversation, as the call is
// made, marked once the call's result comes back as an error; nothing for a call the summary
// says nothing about, nothing for a subagent's call, and never anything for the Leader's own.
describe("what a Worker's calls draw", () => {
  let martin;
  let paul;
  let client;
  const READ = { name: "Read", input: { file_path: "/srv/app/lib/chat/session.mjs" } };
  const FAILING = { name: "Bash", input: { command: "npm test", description: "Run the suite" }, error: "\n  Exit code 1\nnpm error Missing script: \"test\"" };
  const CALLS = JSON.stringify([
    [READ, FAILING],
    [{ name: "ToolSearch", input: { query: "select:Monitor" } }, { name: "mcp__openovai__stop_session", input: {} }],
    [{ ...READ, parent: "call-0-0" }],
    [READ, READ],
  ]);

  let logged;

  before(async () => {
    remove(panelFile(instance, LEADER), panelFile(instance, WORKER));
    logged = said.length;
    martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_REPLY: "noted", OPENOVAI_STAND_IN_CALLS: CALLS });
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_REPLY: "on it", OPENOVAI_STAND_IN_CALLS: CALLS });
    client = await listen();
    await until(client, (event) => event.name === "asking");
  });

  after(async () => {
    for (const opened of open.splice(0)) {
      opened.close();
    }
    await endEvery(500);
  });

  // The rows a turn wrote on a seat's panel: everything after `from`, once the reply is there.
  async function turn(seat, from, text) {
    await page("POST", `/sessions/${seat}/message`, { text });
    await waitFor(() => {
      const last = panel(instance, seat).at(-1);
      return panel(instance, seat).length > from && last.from === seat && typeof last.text === "string" ? true : null;
    });
    return panel(instance, seat).slice(from);
  }

  it("writes one line per call on the Worker's panel as it is made, before the reply: the summary and the call, never the input", async () => {
    const rows = await turn(WORKER, 0, "go");
    assert.deepEqual(rows.map((row) => row.from), ["user", WORKER, WORKER, WORKER]);
    assert.deepEqual(rows.map((row) => row.line), [undefined, "Reading /srv/app/lib/chat/session.mjs", "Run the suite", undefined]);
    assert.deepEqual(rows.map((row) => row.call), [undefined, "call-1-0", "call-1-1", undefined]);
    assert.deepEqual(rows.map((row) => row.text), ["go", undefined, undefined, "on it"]);
    for (const row of rows.slice(1, 3)) {
      assert.deepEqual(Object.keys(row).filter((key) => !["at", "from", "line", "call", "err", "why"].includes(key)), [], JSON.stringify(row));
      assert.match(row.at, /^\d{4}-\d{2}-\d{2}T/);
    }
    assert.equal(rows[1].err, undefined, "a call that went well carries no flag");
  });

  it("marks the line of a call that failed, in the file and on the stream, with the first line its result said as the reason", async () => {
    const rows = panel(instance, WORKER);
    assert.equal(rows[2].line, "Run the suite");
    assert.equal(rows[2].err, true);
    assert.equal(rows[2].why, "Exit code 1", "the reason is the first line with anything on it, trimmed");
    assert.equal(rows[1].err, undefined);
    assert.equal(rows[1].why, undefined);
    // The page was told the row twice: as the line was written, and again — at the same index,
    // marked and explained — as its result came back.
    const index = read(instance, WORKER).findIndex((row) => row.line === "Run the suite");
    await until(client, (event) => event.name === "row" && event.data.seat === WORKER && event.data.index === index && event.data.row.err === true);
    const told = about(client, WORKER, "row").filter((event) => event.data.index === index).map((event) => [event.data.row.line, event.data.row.err, event.data.row.why]);
    assert.deepEqual(told, [["Run the suite", undefined, undefined], ["Run the suite", true, "Exit code 1"]]);
    // The reply came after the mark, so a page drawing the file draws the line red from the start.
    const indexes = about(client, WORKER, "row").map((event) => [event.data.index, event.data.row.err ?? event.data.row.text ?? event.data.row.line]);
    assert.deepEqual(indexes, [[index - 2, "go"], [index - 2, "go"], [index - 1, "Reading /srv/app/lib/chat/session.mjs"], [index, "Run the suite"], [index, true], [index + 1, "on it"]], "the User's row is told twice, typed and delivered, before anything the seat did");
  });

  it("writes no line for the Leader's own calls", async () => {
    // The Leader's panel already holds what was typed to the Worker and what the Leader made of it.
    const rows = await turn(LEADER, panel(instance, LEADER).length, "go");
    assert.deepEqual(rows.map((row) => [row.from, row.text]), [["user", "go"], [LEADER, "noted"]]);
    assert.ok(rows.every((row) => row.line === undefined && row.call === undefined), JSON.stringify(rows));
  });

  // The log takes every seat's calls, the Leader's included — with the path or the command whole,
  // which the panel never shows — and a call that failed with the reason its result gave, under
  // the id and the name of the call it is, so the two rows read as one call.
  it("logs every seat's calls, the Leader's included, and a failed one with its reason under the call's id and name", async () => {
    const lines = said.slice(logged).filter((line) => line.startsWith(`called ${LEADER} `) || line.startsWith(`failed ${LEADER} `));
    // The Leader's second turn: its first was the event that the Worker had been typed to.
    assert.deepEqual(lines, [
      `called ${LEADER} call-2-0 Read /srv/app/lib/chat/session.mjs`,
      `called ${LEADER} call-2-1 Bash: npm test`,
      `failed ${LEADER} call-2-1 Bash: Exit code 1`,
    ]);
    assert.ok(said.slice(logged).includes(`called ${WORKER} call-1-0 Read /srv/app/lib/chat/session.mjs`), "the Worker's call is drawn but not logged");
  });

  it("draws nothing for a search of the tool list or a session's own stop", async () => {
    const rows = await turn(WORKER, panel(instance, WORKER).length, "again");
    assert.deepEqual(rows.map((row) => [row.from, row.text]), [["user", "again"], [WORKER, "on it"]]);
    assert.ok(rows.every((row) => row.line === undefined), JSON.stringify(rows));
    assert.deepEqual(await told(paul.log, 2), ["<user>go</user>", "<user>again</user>"]);
  });

  it("draws nothing for a call made under another call", async () => {
    const rows = await turn(WORKER, panel(instance, WORKER).length, "delegate");
    assert.deepEqual(rows.map((row) => [row.from, row.text]), [["user", "delegate"], [WORKER, "on it"]]);
    assert.ok(rows.every((row) => row.line === undefined), JSON.stringify(rows));
  });

  it("writes two entries for two identical calls: the merge into one line is the page's", async () => {
    const rows = await turn(WORKER, panel(instance, WORKER).length, "twice");
    assert.deepEqual(rows.map((row) => row.line), [undefined, "Reading /srv/app/lib/chat/session.mjs", "Reading /srv/app/lib/chat/session.mjs", undefined]);
    assert.deepEqual(rows.map((row) => row.call), [undefined, "call-4-0", "call-4-1", undefined]);
    const since = read(instance, WORKER).length - rows.length;
    const shown = JSON.parse((await page("GET", `/sessions/${WORKER}/messages?since=${since}`)).body).messages;
    assert.deepEqual(shown, rows, "the page is served the file as it is");
  });
});

// ---------------------------------------------------------------------------------------------

// What the Leader is at, while it is on a turn, is a word on its seat and never a row: the page
// is told the seat at each change — "Working…" as the turn is taken, the call as a Worker's line
// would say it as the call is made, "Working…" again as its result comes back — and the word is
// gone from the seat with the turn. A page opened mid-turn reads it off the snapshot. A Worker's
// seat never carries one: its calls are rows.
describe("what the Leader is at", () => {
  let martin;
  let paul;
  let client;
  const READ = { name: "Read", input: { file_path: "/srv/app/lib/chat/session.mjs" } };
  const FAILING = { name: "Bash", input: { command: "npm test", description: "Run the suite" }, error: "\n  Exit code 1\nnpm error Missing script: \"test\"" };
  const SEARCH = { name: "ToolSearch", input: { query: "select:Monitor" } };
  // The advisor is a tool the service runs: its call and its answer come in assistant frames.
  const ADVISOR = { name: "advisor", server: true };
  const CALLS = JSON.stringify([[READ, SEARCH, ADVISOR, FAILING], [READ, SEARCH, FAILING], [{ ...READ, retries: 2, wait: 300 }]]);

  before(async () => {
    remove(panelFile(instance, LEADER), panelFile(instance, WORKER));
    martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_REPLY: "noted", OPENOVAI_STAND_IN_CALLS: CALLS, OPENOVAI_STAND_IN_SLOW: "1500" });
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_REPLY: "on it", OPENOVAI_STAND_IN_CALLS: CALLS });
    client = await listen();
    await until(client, (event) => event.name === "asking");
  });

  after(async () => {
    for (const opened of open.splice(0)) {
      opened.close();
    }
    await endEvery(500);
  });

  const words = (events) => events.map((event) => [event.data.busy, event.data.doing]);
  // The seat events of `name` since the `heard`th, once one of them says what `saying` asks.
  async function seatsSince(name, heard, saying) {
    await until(client, () => about(client, name).slice(heard).some(saying));
    return about(client, name).slice(heard);
  }

  it("is told on the seat at the turn, at each call and at each result, and gone with the turn — a search the line says nothing about leaves it as it was", async () => {
    const heard = about(client, LEADER).length;
    const rows = panel(instance, LEADER).length;
    await page("POST", `/sessions/${LEADER}/message`, { text: "go" });
    const told = await seatsSince(LEADER, heard, (event) => event.data.busy === false);
    assert.deepEqual(words(told), [
      [true, "Working..."],
      [true, "Reading /srv/app/lib/chat/session.mjs"],
      [true, "Working..."],
      [true, "Asking the advisor"],
      [true, "Working..."],
      [true, "Run the suite"],
      [true, "Working..."],
      [false, undefined],
    ]);
    assert.ok(panel(instance, LEADER).slice(rows).every((row) => row.line === undefined), `a row for what the Leader was at: ${JSON.stringify(panel(instance, LEADER).slice(rows))}`);
  });

  it("is on the snapshot of a page opened mid-turn, and the Worker's seat never carries it", async () => {
    const heard = about(client, LEADER).length;
    await page("POST", `/sessions/${LEADER}/message`, { text: "again" });
    await seatsSince(LEADER, heard, (event) => event.data.doing === "Run the suite");
    const opened = await listen();
    await until(opened, (event) => event.name === "snapshot");
    const listed = opened.events.find((event) => event.name === "snapshot").data.sessions;
    // Between its last result and its answer, the Leader is at whatever the stream said last.
    const said_ = about(client, LEADER).at(-1).data.doing;
    assert.equal(typeof said_, "string", "the stream said nothing of what the Leader is at");
    assert.equal(listed.find((seat) => seat.name === LEADER).doing, said_, "the snapshot says what the Leader is at, as the stream said it last");
    assert.equal("doing" in listed.find((seat) => seat.name === WORKER), false);
    await seatsSince(LEADER, heard, (event) => event.data.busy === false);
    const heardOf = about(client, WORKER).length;
    await page("POST", `/sessions/${WORKER}/message`, { text: "go" });
    const told = await seatsSince(WORKER, heardOf, (event) => event.data.busy === false);
    assert.deepEqual(words(told), [[true, undefined], [false, undefined]]);
  });

  // Claude Code tries a request the service failed again by itself, saying so before each try;
  // the next frame of the turn is the turn moving again.
  it("says each try while Claude Code tries a failed request again, and what it said before once the turn moves", async () => {
    const READ_LINE = "Reading /srv/app/lib/chat/session.mjs";
    const heard = about(client, LEADER).length;
    await page("POST", `/sessions/${LEADER}/message`, { text: "once more" });
    // From the turn's start: the seat may be told once more of the turn before, as it settles.
    const turnOf = (events) => events.slice(events.findIndex((event) => event.data.busy === true));
    await seatsSince(LEADER, heard, (event) => event.data.doing === READ_LINE);
    await until(client, () => about(client, LEADER).at(-1).data.busy === false);
    const told = turnOf(about(client, LEADER).slice(heard));
    assert.deepEqual(words(told), [
      [true, "Working..."],
      [true, "Claude's service failed, trying again (1 of 10)"],
      [true, "Claude's service failed, trying again (2 of 10)"],
      [true, "Working..."],
      [true, READ_LINE],
      [true, "Working..."],
      [false, undefined],
    ]);
    assert.deepEqual(told.map((event) => event.data.retry ?? null), [null, { attempt: 1, of: 10 }, { attempt: 2, of: 10 }, null, null, null, null], "the seat carries the try, for a Worker's head word");
  });
});

// ---------------------------------------------------------------------------------------------

// What a seat says is on its panel as it says it — every text block of a turn, the moment the
// process says it, and not once the turn is over: a Leader that says "hiring somebody for this"
// before a long call is read while the call runs. What is left for the end of the turn is how it
// ended when that was not with words: a run that said nothing at all, a run that failed, a turn
// the page stopped.
describe("what a seat says", () => {
  let paul;

  after(async () => {
    await endEvery(500);
  });

  // A text is a frame of its own, and whether a call follows it is known only at the turn's next
  // block: until then it is on no panel. One no call followed is said, in the order it was written.
  it("holds a text until the next block says no call follows it, then says it in order", async () => {
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_NOISE: "1", OPENOVAI_STAND_IN_SLOW: "400", OPENOVAI_STAND_IN_REPLY: "done" });
    const told_ = tell(WORKER, userFrame("go")).answered;
    await waitFor(() => (heardIn(paul.log).length > 0 ? true : null));
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.deepEqual(panel(instance, WORKER).filter((row) => row.from === WORKER), [], "a text was on the panel before its next block");
    const reply = await told_;
    assert.deepEqual(reply, { text: "done", failed: false, silent: false });
    assert.deepEqual(panel(instance, WORKER).map((row) => [row.from, row.text]), [[WORKER, "thinking"], [WORKER, "done"]]);
    assert.equal(heardIn(paul.log).length, 1);
  });

  it("is silent only when it said nothing in the whole turn, not when its last words were none", async () => {
    await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_NOISE: "1", OPENOVAI_STAND_IN_EMPTY: "1" });
    const reply = await tell(WORKER, userFrame("go")).answered;
    assert.deepEqual(reply, { text: "", failed: false, silent: false });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(panel(instance, WORKER).map((row) => [row.from, row.text, row.silent]), [[WORKER, "thinking", undefined]]);
  });

  // Claude Code asks for a visible response from a turn that ended with no words, so a seat with
  // nothing for the panel says `<noop/>`, alone: kept as a row marked noop, which the page does
  // not draw, and counted as said, so the turn is not a silent one either.
  it("keeps a turn that said exactly <noop/> as a row marked noop, and not as a silent turn", async () => {
    await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_REPLY: "  <noop/>\n" });
    const reply = await tell(WORKER, userFrame("go")).answered;
    assert.equal(reply.silent, false);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(panel(instance, WORKER).map((row) => [row.from, row.text, row.noop, row.silent]), [[WORKER, "  <noop/>\n", true, undefined]]);
  });

  it("shows words that only mention <noop/> as words", async () => {
    await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_REPLY: "a <noop/> turn is not drawn" });
    await tell(WORKER, userFrame("go")).answered;
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(panel(instance, WORKER).map((row) => [row.from, row.text, row.noop]), [[WORKER, "a <noop/> turn is not drawn", undefined]]);
  });

  // A seat that says its words and then `<noop/>` has said the words: the row is the words as
  // they were written, and the marker they end in is not drawn.
  it("shows words that end in <noop/> as the words alone", async () => {
    await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_REPLY: "  Desk updated.\n\n- waiting for Jane\n\n<noop/>\n" });
    await tell(WORKER, userFrame("go")).answered;
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(panel(instance, WORKER).map((row) => [row.from, row.text, row.noop]), [[WORKER, "  Desk updated.\n\n- waiting for Jane", undefined]]);
  });

  // In voice mode an answer ends in its spoken summary: the row is the answer without it, and the
  // summary is the row's `spoken`, which the page plays. One that is not at the end is words.
  it("cuts the spoken summary an answer ends in off its row, into the row's spoken", async () => {
    await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_REPLY: "Two tests fail.\n\n<spoken>\n  Two tests fail. Shall I fix them?\n</spoken>\n" });
    await tell(WORKER, userFrame("go")).answered;
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(panel(instance, WORKER).map((row) => [row.from, row.text, row.spoken]), [[WORKER, "Two tests fail.", "Two tests fail. Shall I fix them?"]]);
    await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_REPLY: "a <spoken>x</spoken> block is said at the end" });
    await tell(WORKER, userFrame("go")).answered;
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(panel(instance, WORKER).map((row) => [row.text, row.spoken]), [["a <spoken>x</spoken> block is said at the end", undefined]]);
  });

  // The summary is the block the text ends in, opened by the last `<spoken>` before its close: a
  // `<spoken>` named earlier, in prose or code, stays words on the row.
  it("takes only the last spoken block as the summary, however often the tag is named before it", () => {
    const words = "The page reads aloud whatever is inside a `<spoken>` tag at the end of an answer, and shows the rest.";
    assert.deepEqual(spokenOf(`${words}\n\n<spoken>\nIt reads the tag at the end aloud.\n</spoken>\n`), { text: words, spoken: "It reads the tag at the end aloud." });
    assert.deepEqual(spokenOf("a <spoken>x</spoken> and b <spoken>y</spoken>"), { text: "a <spoken>x</spoken> and b", spoken: "y" });
    assert.deepEqual(spokenOf("named `<spoken>` once\n<spoken> </spoken>"), { text: "named `<spoken>` once", spoken: null });
    assert.deepEqual(spokenOf("no `<spoken>` block here"), { text: "no `<spoken>` block here", spoken: null });
    // A block followed by `<noop/>` is the summary all the same: the `<noop/>` is no words after it.
    assert.deepEqual(spokenOf("Fixed.\n<spoken>It passes.</spoken>\n<noop/>\n"), { text: "Fixed.", spoken: "It passes." });
  });

  // A progress note is a thinking block that the frame lists in narration_block_indexes: words the
  // model wrote between its calls. A thinking block the frame does not list is a reasoning summary,
  // and nothing of it is shown.
  const NOTE = "Found the cause in the parser; checking the test next.";
  const READING = { name: "Read", input: { file_path: "/srv/app/lib/parser.mjs" } };

  async function noted(notes, extra = {}) {
    await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_NOTES: JSON.stringify([notes]), ...extra });
    await tell(WORKER, userFrame("go")).answered;
    await new Promise((resolve) => setTimeout(resolve, 100));
    return panel(instance, WORKER);
  }

  // A note is held back while its turn runs. It is a row only when it is all the turn said, and
  // then an ordinary one; a turn that went on to answer in text shows that text and not the note.
  it("shows a turn that has a note and then a text as the text alone", async () => {
    const rows = await noted([{ text: NOTE }], { OPENOVAI_STAND_IN_CALLS: JSON.stringify([[READING]]), OPENOVAI_STAND_IN_REPLY: "done" });
    assert.deepEqual(rows.map((row) => [row.from, row.text, row.line]), [[WORKER, undefined, "Reading /srv/app/lib/parser.mjs"], [WORKER, "done", undefined]]);
  });

  // A note's text is the server's summary of what the model wrote, and its row is marked so.
  it("shows a note of a turn that said nothing else as one row marked as a summary", async () => {
    const rows = await noted([{ text: NOTE }], { OPENOVAI_STAND_IN_CALLS: JSON.stringify([[READING]]), OPENOVAI_STAND_IN_EMPTY: "1" });
    assert.deepEqual(rows.map((row) => [row.from, row.text, row.line]), [[WORKER, undefined, "Reading /srv/app/lib/parser.mjs"], [WORKER, NOTE, undefined]]);
    assert.deepEqual(Object.keys(rows[1]).sort(), ["at", "from", "summary", "text"]);
    assert.equal(rows[1].summary, true);
  });

  it("shows the note of a turn whose process ended before a result, as a row marked as a summary", async () => {
    await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_NOTES: JSON.stringify([[{ text: NOTE }]]), OPENOVAI_STAND_IN_DIES: "1" });
    await tell(WORKER, userFrame("go")).answered;
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(panel(instance, WORKER).filter((row) => row.text === NOTE).map((row) => Object.keys(row).sort()), [["at", "from", "summary", "text"]]);
  });

  it("puts no note on the panel while its turn runs", async () => {
    await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_NOTES: JSON.stringify([[{ text: NOTE }]]), OPENOVAI_STAND_IN_CALLS: JSON.stringify([[READING]]), OPENOVAI_STAND_IN_CALL_HOLDS: "400", OPENOVAI_STAND_IN_EMPTY: "1" });
    const told_ = tell(WORKER, userFrame("go")).answered;
    await waitFor(() => panel(instance, WORKER).find((row) => row.line !== undefined) ?? null);
    assert.deepEqual(panel(instance, WORKER).map((row) => row.text), [undefined], "the call is on the panel and the note is not");
    await told_;
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(panel(instance, WORKER).map((row) => row.text), [undefined, NOTE]);
  });

  // An interrupt that gave up waiting frees the seat while the run goes on; the run's late words
  // and result come in with no turn open. The next turn starts afresh: a note that is all it says
  // shows, whatever the late run said.
  it("shows the note of a turn after an interrupt that gave up waiting on a run that went on to answer", async () => {
    await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_SLOW: "600", OPENOVAI_STAND_IN_IGNORES_INTERRUPT: "1", OPENOVAI_STAND_IN_REPLY: "Hello", OPENOVAI_STAND_IN_EMPTY: JSON.stringify([0, 1]), OPENOVAI_STAND_IN_NOTES: JSON.stringify([[], [{ text: NOTE }]]) });
    const deaf = tell(WORKER, userFrame("deaf")).answered;
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(await interrupt(WORKER, { patience: 200 }), true);
    assert.deepEqual(await deaf, { interrupted: true, text: "interrupted" });
    await waitFor(() => panel(instance, WORKER).find((row) => row.text === "Hello") ?? null);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await tell(WORKER, userFrame("go")).answered;
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(panel(instance, WORKER).map((row) => row.text), ["Hello", NOTE]);
  });

  // A turn that ends in `<noop/>` chose to say nothing: what it held is dropped, and its `<noop/>`
  // is what it said.
  it("drops the note of a turn that ends in <noop/>, and keeps the turn as a said one", async () => {
    const rows = await noted([{ text: NOTE }], { OPENOVAI_STAND_IN_REPLY: "<noop/>" });
    assert.deepEqual(rows.map((row) => [row.from, row.text, row.noop, row.silent]), [[WORKER, "<noop/>", true, undefined]]);
  });

  // A text a call follows in the same turn is held like a note.
  const LOOKING = "Now the parser, to see where the line breaks.";

  it("shows a turn that has a text, a call and then a text as the last text alone", async () => {
    const rows = await noted([], { OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ ...READING, text: LOOKING }]]), OPENOVAI_STAND_IN_REPLY: "done" });
    assert.deepEqual(rows.map((row) => [row.from, row.text, row.line]), [[WORKER, undefined, "Reading /srv/app/lib/parser.mjs"], [WORKER, "done", undefined]]);
  });

  it("shows a text a call followed, at the turn's end, when the turn said nothing else", async () => {
    const rows = await noted([], { OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ ...READING, text: LOOKING }]]), OPENOVAI_STAND_IN_EMPTY: "1" });
    assert.deepEqual(rows.map((row) => [row.from, row.text, row.line]), [[WORKER, undefined, "Reading /srv/app/lib/parser.mjs"], [WORKER, LOOKING, undefined]]);
    assert.deepEqual(Object.keys(rows[1]).sort(), ["at", "from", "text"]);
  });

  it("drops a text a call followed in a turn that ends in <noop/>", async () => {
    const rows = await noted([], { OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ ...READING, text: LOOKING }]]), OPENOVAI_STAND_IN_REPLY: "<noop/>" });
    assert.deepEqual(rows.map((row) => [row.from, row.text, row.line, row.noop]), [[WORKER, undefined, "Reading /srv/app/lib/parser.mjs", undefined], [WORKER, "<noop/>", undefined, true]]);
  });

  // A line of the User's goes in while the first call is out: the first text after it answers it,
  // and is shown as it comes, though a call follows it; the text before it is held, and dropped
  // for the turn's last words.
  it("shows the first text after a line that joined the turn at once, and holds the one before", async () => {
    await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    const calls = [{ ...READING, text: LOOKING }, { name: "Read", input: { file_path: "/srv/app/README.md" }, text: "Yes, the README next." }];
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_CALLS: JSON.stringify([calls]), OPENOVAI_STAND_IN_CALL_HOLDS: "400", OPENOVAI_STAND_IN_REPLY: "done" });
    const told_ = tell(WORKER, userFrame("go")).answered;
    await waitFor(() => panel(instance, WORKER).find((row) => row.line !== undefined) ?? null);
    tell(WORKER, userFrame("and the README"));
    await waitFor(() => panel(instance, WORKER).find((row) => row.text === "Yes, the README next.") ?? null);
    assert.ok(!panel(instance, WORKER).some((row) => row.text === "done"), "the text after the line waited for the turn's end");
    await told_;
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(panel(instance, WORKER).filter((row) => row.from === WORKER && row.text !== undefined).map((row) => row.text), ["Yes, the README next.", "done"]);
  });

  // A seat waiting on its advisor says so: the call is a row like any other on a Worker's panel,
  // marked failed when the consultation came back an error, with the service's code as the why.
  it("draws a Worker's advisor call as a row, and marks it when the consultation failed", async () => {
    const ADVISOR = { name: "advisor", server: true };
    const rows = await noted([], { OPENOVAI_STAND_IN_CALLS: JSON.stringify([[ADVISOR]]), OPENOVAI_STAND_IN_REPLY: "done" });
    assert.deepEqual(rows.filter((row) => row.line !== undefined).map((row) => [row.line, row.err]), [["Asking the advisor", undefined]]);
    const failing = await noted([], { OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ ...ADVISOR, error: "overloaded" }]]), OPENOVAI_STAND_IN_REPLY: "done" });
    assert.deepEqual(failing.filter((row) => row.line !== undefined).map((row) => [row.line, row.err, row.why]), [["Asking the advisor", true, "overloaded"]]);
  });

  // The advisor runs inside the request: nothing asks the model again when it is back, so a line
  // of the User's is not written while it is out, as it is while a call of the seat's own is.
  it("writes no line of the User's while the advisor is out, and gives it the next turn", async () => {
    await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ name: "advisor", server: true }], []]), OPENOVAI_STAND_IN_CALL_HOLDS: "600", OPENOVAI_STAND_IN_REPLY: "done" });
    const told_ = tell(WORKER, userFrame("go")).answered;
    await waitFor(() => panel(instance, WORKER).find((row) => row.line === "Asking the advisor") ?? null);
    const second = tell(WORKER, userFrame("and the README")).answered;
    await told_;
    await second;
    const lines = readLog(paul.log).split("\n");
    // The log's entries run over several lines: the first answer, and the second line read.
    const answered = lines.findIndex((entry) => entry.startsWith("answered: "));
    const read = lines.findIndex((entry, at) => entry.startsWith("read: ") && lines.slice(at, at + 3).some((next) => next.includes("and the README")));
    assert.ok(answered !== -1 && read > answered, `the line went in while the advisor was out:\n${lines.join("\n")}`);
  });

  // The Leader's words are rows as they come, as on Claude Code's own command line — a text a call
  // follows is on the panel while the call is out, a note too, and a `<noop/>` at the end takes
  // back nothing already shown. A Worker holds them.
  describe("the Leader's words as they come", () => {
    it("shows the Leader's text and note before a call while the call is out, and keeps them past a <noop/>", async () => {
      await endSeat(LEADER, 500);
      remove(panelFile(instance, LEADER));
      await seatUp(LEADER, {
        OPENOVAI_STAND_IN_NOTES: JSON.stringify([[{ text: NOTE }]]),
        OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ ...READING, text: LOOKING }]]),
        OPENOVAI_STAND_IN_CALL_HOLDS: "400",
        OPENOVAI_STAND_IN_REPLY: "<noop/>",
      });
      const told_ = tell(LEADER, userFrame("go")).answered;
      const words = () => panel(instance, LEADER).filter((row) => row.from === LEADER && row.text !== undefined && row.noop !== true).map((row) => row.text);
      assert.ok(await waitFor(() => (words().includes(LOOKING) ? true : null)), "the text before the call waited for the turn's end");
      assert.ok(words().includes(NOTE), "the note before the call waited for the turn's end");
      await told_;
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.deepEqual(words().sort(), [LOOKING, NOTE].sort(), "the <noop/> took back what was shown");
      const marked = panel(instance, LEADER).filter((row) => row.from === LEADER && (row.text === NOTE || row.text === LOOKING));
      assert.deepEqual(marked.map((row) => [row.text, row.summary]).sort(), [[LOOKING, undefined], [NOTE, true]].sort(), "the note's row is marked as a summary and the text's is not");
      await endSeat(LEADER, 500);
    });

    it("leaves a Worker holding its text a call follows", async () => {
      const rows = await noted([], { OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ ...READING, text: LOOKING }]]), OPENOVAI_STAND_IN_REPLY: "<noop/>" });
      assert.deepEqual(rows.map((row) => [row.from, row.text, row.line, row.noop]), [[WORKER, undefined, "Reading /srv/app/lib/parser.mjs", undefined], [WORKER, "<noop/>", undefined, true]]);
    });
  });

  // A note is held across a line that joins the turn like a text is, and dropped for the turn's
  // last words.
  it("holds a note across a line that joined the turn, and drops it for the turn's last words", async () => {
    await endSeat(WORKER, 500);
    remove(panelFile(instance, WORKER));
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_NOTES: JSON.stringify([[{ text: NOTE }]]), OPENOVAI_STAND_IN_CALLS: JSON.stringify([[READING]]), OPENOVAI_STAND_IN_CALL_HOLDS: "400", OPENOVAI_STAND_IN_REPLY: "done" });
    const told_ = tell(WORKER, userFrame("go")).answered;
    await waitFor(() => panel(instance, WORKER).find((row) => row.line !== undefined) ?? null);
    tell(WORKER, userFrame("and the README"));
    await told_;
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(panel(instance, WORKER).filter((row) => row.from === WORKER && row.text !== undefined).map((row) => row.text), ["done"]);
  });

  // The turns below say no text, so a block the filter wrongly let through would be all the turn
  // said, and would show.

  it("shows nothing for a thinking block the frame does not list", async () => {
    const rows = await noted([{ text: NOTE, listed: false }], { OPENOVAI_STAND_IN_EMPTY: "1" });
    assert.deepEqual(rows.map((row) => row.text), []);
  });

  it("shows nothing for a thinking block in a frame that lists no index", async () => {
    const rows = await noted([{ text: NOTE, listed: [] }], { OPENOVAI_STAND_IN_EMPTY: "1" });
    assert.deepEqual(rows.map((row) => row.text), []);
  });

  it("shows nothing for a listed note with no words in it", async () => {
    const rows = await noted([{ text: " \n" }], { OPENOVAI_STAND_IN_EMPTY: "1" });
    assert.deepEqual(rows.map((row) => row.text), []);
  });

  it("shows nothing for a listed note that is the interrupted sentinel", async () => {
    const rows = await noted([{ text: "This part of the response was interrupted before it finished." }], { OPENOVAI_STAND_IN_EMPTY: "1" });
    assert.deepEqual(rows.map((row) => row.text), []);
  });
});

// ---------------------------------------------------------------------------------------------

// Only one module writes to a session's stdin, and only in the places that put a frame or a
// permission answer there. Read off the code, because the rule is about the code.
// ---------------------------------------------------------------------------------------------

// What the page is made of, beside the script: the modules it draws from, served open beside it,
// the manifest an installed page carries, and what the page never says or loads. The page script
// is read as text and never run here; what a browser alone can show is measured, not claimed.
describe("what the page is made of", () => {
  const source = fs.readFileSync(path.join(repo, "lib", "chat", "page.html"), "utf8");
  const opened = source.indexOf('<script type="module">');
  const script = source.slice(opened, source.indexOf("</script>", opened));
  const modules = ["panels.mjs", "render.mjs"].map((name) => [name, fs.readFileSync(path.join(repo, "lib", "chat", name), "utf8")]);

  it("draws from the two tested modules and the dialog module", () => {
    assert.match(script, /import \{[^}]*\bapplyEvent\b[^}]*\bplace\b[^}]*\} from "\.\/panels\.mjs"/);
    assert.match(script, /import \{[^}]*\brow as rowOf\b[^}]*\} from "\.\/render\.mjs"/);
    assert.match(script, /import \{[^}]*\banswerOf\b[^}]*\bdialogOf\b[^}]*\} from "\.\/dialog\.mjs"/);
    assert.match(script, /place\(/);
    assert.match(script, /rowOf\(/);
  });

  it("serves each module and the parser open, as the file, and nothing else on those routes", async () => {
    for (const name of ["dialog.mjs", "clock.mjs", "panels.mjs", "render.mjs", "marked.mjs"]) {
      const answered = await fetchPlain(`${url}/${name}`);
      assert.equal(answered.status, 200, name);
      assert.equal(answered.body, fs.readFileSync(path.join(repo, "lib", "chat", name), "utf8"), name);
    }
    assert.equal((await fetchPlain(`${url}/server.mjs`)).status, 401);
    assert.equal((await fetchPlain(`${url}/icons/other.png`)).status, 401);
  });

  it("installs as a standalone app: a manifest with three icons that are PNGs of the size they say, one of them maskable, and no service worker", async () => {
    const answered = await fetchPlain(`${url}/manifest.webmanifest`);
    assert.equal(answered.status, 200);
    const manifest = JSON.parse(answered.body);
    assert.equal(manifest.display, "standalone");
    assert.equal(manifest.name, `OpenOv AI ${shownRoot(instance)}`, "the installed app is named as the page's title names it");
    assert.equal(manifest.icons.length, 3);
    for (const icon of manifest.icons) {
      const image = await fetch(`${url}${icon.src}`);
      assert.equal(image.status, 200, icon.src);
      assert.equal(image.headers.get("content-type"), "image/png", icon.src);
      assert.equal(icon.type, "image/png", icon.src);
      const bytes = new Uint8Array(await image.arrayBuffer());
      assert.deepEqual([...bytes.slice(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], icon.src);
      // The IHDR chunk is always first: width and height are the big-endian words at 16 and 20.
      const view = new DataView(bytes.buffer);
      assert.equal(`${view.getUint32(16)}x${view.getUint32(20)}`, icon.sizes, icon.src);
    }
    // One icon is for a mask: an installed app on a platform that cuts icons to its own shape
    // uses it, full-bleed at 512, and is not letterboxed; the other two are for any use.
    assert.deepEqual(manifest.icons.map((icon) => icon.purpose), ["any", "any", "maskable"]);
    assert.equal(manifest.icons[2].sizes, "512x512");
    assert.match(source, /<link rel="manifest" href="\/manifest\.webmanifest">/);
    assert.ok(!source.includes("serviceWorker"));
  });

  // The tab's icon while a panel asks: the same mark with its ring in the warn colour, a fourth
  // PNG the page swaps in; the manifest's three above are the installed app's, which never blink.
  it("serves the asking icon the tab shows while a panel asks, a 192 PNG", async () => {
    const image = await fetch(`${url}/icons/192-asking.png`);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("content-type"), "image/png");
    const bytes = new Uint8Array(await image.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const view = new DataView(bytes.buffer);
    assert.equal(`${view.getUint32(16)}x${view.getUint32(20)}`, "192x192");
    assert.match(source, /<link rel="icon" href="\/icons\/192\.png">/, "the page starts on the plain icon");
  });

  it("carries no lifecycle button and no lifecycle word, and the stop glyph is its one lifecycle control", () => {
    const { words, except } = JSON.parse(fs.readFileSync(path.join(repo, "tests", "forbidden-words.json"), "utf8"));
    for (const [name, whole] of [["page.html", source], ...modules]) {
      const text = except.reduce((left, phrase) => left.replaceAll(phrase, ""), whole);
      for (const word of words) {
        const found = new RegExp(`\\b${word.replace(/ /g, "\\s+")}`, "i").exec(text);
        assert.equal(found, null, `${name} carries "${word}": ${found !== null ? text.slice(Math.max(0, found.index - 40), found.index + 40) : ""}`);
      }
    }
    const labels = [...script.matchAll(/\.textContent = "([^"]*)"/g)].map((found) => found[1]);
    assert.deepEqual(labels, ["(double-click to see the whole message)"], "a word of the page's own other than the pill and the fold's placeholder (the dialog buttons come from dialog.mjs)");
    const pill = [...script.matchAll(/const (?:LATEST|NEW_ROWS) = (?:"([^"]*)"|\(count\) => `([^`]*)`);/g)].map((found) => found[1] ?? found[2]);
    assert.deepEqual(pill, ["↓ Latest", "↓ ${count} new"], "the pill's two words, and no lifecycle word among them");
    assert.deepEqual([...script.matchAll(/\.textContent = ([A-Z_]+);/g)].map((found) => found[1]), ["LATEST", "LATEST", "STATUS_WHO"], "the pill says only its own two words, and the Leader's status its who");
    assert.equal([...script.matchAll(/\.textContent = panel\.unread\.count > 0 \? NEW_ROWS\(panel\.unread\.count\) : LATEST;/g)].length, 1, "the count, or LATEST when only tool lines landed");
    const buttons = [...script.matchAll(/\.className = "(stop|opt|voice)";/g)].map((found) => found[1]);
    assert.deepEqual(buttons, ["opt", "stop"], "a button of the page's own other than a row of the settings sheet and the stop glyph");
    assert.equal(source.split("<button").length - 1, 0, "a button in the markup");
  });

  it("never reads how a process is going: no ending on the page or in panels.mjs, no running read on the page", () => {
    assert.doesNotMatch(source, /\bending\b/);
    assert.doesNotMatch(modules[0][1], /\bending\b/);
    assert.doesNotMatch(source, /\.running\b/);
  });

  it("loads nothing from outside the server and prompts for nothing of its own", () => {
    assert.doesNotMatch(source, /(src|href)="https?:\/\//);
    // The browser's notification permission is asked from a click on a switch, and nowhere else.
    assert.equal(source.match(/Notification\.requestPermission/g).length, 1);
    assert.match(source, /button\.addEventListener\("click", async \(\) => \{[\s\S]{0,300}?await Notification\.requestPermission\(\);/);
    assert.doesNotMatch(source, /serviceWorker/);
    assert.doesNotMatch(source, /import\s*\(|from "https?:/);
  });

  it("answers a panel's rows from an index on", async () => {
    remove(panelFile(instance, OTHER));
    const { append: appendRow } = await import("../lib/chat/conversation.mjs");
    for (const text of ["one", "two", "three"]) {
      appendRow(instance, OTHER, { from: "user", text });
    }
    const all = JSON.parse((await page("GET", `/sessions/${OTHER}/messages`)).body).messages;
    assert.deepEqual(all.map((row) => row.text), ["one", "two", "three"]);
    const rest = JSON.parse((await page("GET", `/sessions/${OTHER}/messages?since=2`)).body).messages;
    assert.deepEqual(rest.map((row) => row.text), ["three"]);
    assert.deepEqual(JSON.parse((await page("GET", `/sessions/${OTHER}/messages?since=9`)).body).messages, []);
  });
});

// ---------------------------------------------------------------------------------------------

// The stream: the page is told what happens as it happens, on one connection, and asks for what
// it missed with the counts it has. Read here with fetch on the body, the way a browser's
// EventSource would read it, except that a browser sends no header — which is why the secret is
// on the query of this one route (measured: the check below sends the bearer and is refused).
describe("the stream", () => {
  let martin;
  let paul;

  before(async () => {
    remove(panelFile(instance, LEADER), panelFile(instance, WORKER), panelFile(instance, OTHER));
    martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_REPLY: "noted" });
  });

  after(async () => {
    for (const client of open) {
      client.close();
    }
    chat.stopping = false;
    await endEvery(500);
  });

  // The usage clock asks only while a page holds a stream: each stream counts itself in and, once
  // it closes, out.
  it("counts a page as looking for as long as its stream is open", async () => {
    const before = usage.watching();
    const client = await listen();
    await until(client, (event) => event.name === "snapshot");
    assert.equal(usage.watching(), before + 1);
    client.close();
    assert.ok(await waitFor(() => (usage.watching() === before ? true : null)), "a closed stream still counts as a page looking");
  });

  it("opens to the session cookie, and to nothing else — not the key on its query, not the bearer", async () => {
    const bare = await fetch(`${url}/events`);
    assert.equal(bare.status, 401);
    const queried = await fetch(`${url}/events?page=${sessionKey(instance)}`);
    assert.equal(queried.status, 401);
    const bearer = await fetch(`${url}/events`, { headers: { authorization: `Bearer ${sessionKey(instance)}` } });
    assert.equal(bearer.status, 401);
    const client = await listen();
    assert.equal(client.status, 200);
    assert.match(client.type, /^text\/event-stream/);
    await until(client, (event) => event.name === "asking");
    const names = client.events.map((event) => event.name);
    assert.equal(names[0], "snapshot");
    assert.deepEqual(names.slice(1), ["rows", "rows", "rows", "asking", "asking", "asking"]);
    assert.deepEqual(client.events.map((event) => event.id), [1, 2, 3, 4, 5, 6, 7]);
    const { data } = client.events[0];
    assert.equal(data.user, USER);
    assert.equal(data.leader, LEADER);
    assert.equal(data.chat, SERVER);
    assert.deepEqual(data.sessions.map((seat) => [seat.name, seat.running, seat.busy]), [[LEADER, true, false], [OTHER, false, false], [WORKER, false, false]]);
    assert.deepEqual(client.events[1].data, { seat: LEADER, since: 0, rows: read(instance, LEADER) });
    assert.ok(!said.some((line) => line.includes("page=")), "the stream's URL was logged");
  });

  it("a new row reaches the page without a poll", async () => {
    const client = await listen();
    await until(client, (event) => event.name === "asking");
    const at = read(instance, LEADER).length;
    await page("POST", `/sessions/${LEADER}/message`, { text: "hello" });
    await until(client, (event) => event.name === "row" && event.data.seat === LEADER && event.data.row.from === LEADER);
    const rows = about(client, LEADER, "row");
    // The User's row twice at its index: once as it was typed, once more once its frame went in.
    assert.deepEqual(rows.map((event) => [event.data.index, event.data.row.from, event.data.row.text, event.data.row.delivered]), [[at, "user", "hello", undefined], [at, "user", "hello", true], [at + 1, LEADER, "noted", undefined]]);
  });


  it("a client connecting with counts gets only the rows after them", async () => {
    const noted = read(instance, LEADER).findIndex((row) => row.text === "noted");
    const client = await listen(`&since=${encodeURIComponent(`${LEADER}:${noted}`)}`);
    await until(client, (event) => event.name === "asking");
    const rows = about(client, LEADER, "rows")[0].data;
    assert.equal(rows.since, noted);
    assert.deepEqual(rows.rows.map((row) => row.text), ["noted"]);
  });

  // The page links a path only when the view shows it, and it learns which from the row: the
  // server adds the paths to a row it sends live, and never to the file. The rows of a connect go
  // as they are written, and the paths of the ones the page draws are asked for by range.
  it("sends a row with the paths in its words the file view shows live, and those of a range on asking", async () => {
    fs.mkdirSync(path.join(instance, "temp"), { recursive: true });
    fs.writeFileSync(path.join(instance, "temp", "view-row.md"), "# Row\n");
    const client = await listen();
    await until(client, (event) => event.name === "asking");
    await seatUp(OTHER, { OPENOVAI_STAND_IN_REPLY: "see `temp/view-row.md:2` and `temp/no-such.md`" });
    await page("POST", `/sessions/${OTHER}/message`, { text: "where?" });
    const answered = (event) => event.name === "row" && event.data.seat === OTHER && event.data.row.from === OTHER;
    await until(client, answered);
    assert.deepEqual(client.events.find(answered).data.row.viewable, ["temp/view-row.md"]);
    const kept = read(instance, OTHER).at(-1);
    assert.equal(kept.viewable, undefined, "the paths were written into the conversation");
    const all = JSON.parse((await page("GET", `/sessions/${OTHER}/messages`)).body).messages;
    assert.equal(all.at(-1).viewable, undefined, "a connect looked up the paths of every row");
    const last = all.length - 1;
    const asked = JSON.parse((await page("GET", `/sessions/${OTHER}/paths?from=${last - 1}&to=${last + 1}`)).body).paths;
    assert.deepEqual(asked, [{ index: last - 1, viewable: [] }, { index: last, viewable: ["temp/view-row.md"] }]);
    const before = JSON.parse((await page("GET", `/sessions/${OTHER}/paths?from=${last - 1}&to=${last}`)).body).paths;
    assert.deepEqual(before, [{ index: last - 1, viewable: [] }], "the range ends where it was asked to");
    await end(OTHER, 500);
  });

  it("tells of a seat's process starting, a turn under way and over, and the process gone", async () => {
    const client = await listen();
    await until(client, (event) => event.name === "asking");
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_REPLY: "on it" });
    await until(client, (event) => event.name === "seat" && event.data.name === WORKER && event.data.running === true);
    await page("POST", `/sessions/${WORKER}/message`, { text: "go" });
    await until(client, (event) => event.name === "row" && event.data.seat === WORKER && event.data.row.from === WORKER);
    const busy = about(client, WORKER).map((event) => [event.data.running, event.data.busy]);
    assert.deepEqual(busy.slice(0, 3), [[true, false], [true, true], [true, false]], JSON.stringify(busy));
    await end(WORKER, 500);
    await until(client, (event) => event.name === "seat" && event.data.name === WORKER && event.data.running === false);
    assert.ok(client.events.every((event) => ["snapshot", "rows", "asking", "row", "seat"].includes(event.name)));
  });

  it("a restart of seconds is two seat events, gone then back, and nothing else for the page", async () => {
    const client = await listen();
    await until(client, (event) => event.name === "asking");
    paul = await seatUp(WORKER, {
      OPENOVAI_STAND_IN_TOOL: JSON.stringify([{ name: "write_desk", arguments: { title: "restart by the stand-in", status: "going" } }]),
      OPENOVAI_STAND_IN_TOOL_ON: 'type="closing"',
    });
    const first = paul.secret;
    const spawned = secretsIn(unarranged).length;
    await close(chat, WORKER, "restart");
    await until(client, (event) => event.name === "seat" && event.data.name === WORKER && event.data.running === false);
    await until(client, (event) => event.name === "seat" && event.data.name === WORKER && event.data.running === true && about(client, WORKER).some((seen) => seen.data.running === false));
    // The successor is the chat's own spawn: a new process under a new secret, in the log nobody
    // arranged for it, and running.
    const successor = await waitFor(() => secretsIn(unarranged)[spawned] ?? null);
    assert.notEqual(successor, null, `no successor was started for ${WORKER}`);
    assert.notEqual(successor, first);
    assert.equal(running(WORKER), true);
    const flags = about(client, WORKER).map((event) => event.data.running);
    assert.ok(flags.indexOf(false) < flags.lastIndexOf(true), JSON.stringify(flags));
    assert.ok(client.events.every((event) => ["snapshot", "rows", "asking", "row", "seat"].includes(event.name)));
    await end(WORKER, 500);
  });

  it("the page's stop glyph interrupts the turn, and the row says so rather than the seat", async () => {
    const client = await listen();
    await until(client, (event) => event.name === "asking");
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_SLOW: "4000", OPENOVAI_STAND_IN_REPLY: "late" });
    await page("POST", `/sessions/${WORKER}/message`, { text: "slowly" });
    await until(client, (event) => event.name === "seat" && event.data.name === WORKER && event.data.busy === true);
    const stopped = await page("POST", `/sessions/${WORKER}/stop`);
    assert.deepEqual(JSON.parse(stopped.body), { interrupted: true });
    await until(client, (event) => event.name === "row" && event.data.seat === WORKER && event.data.row.from === WORKER);
    // The seat's own row; the chat's line about the queue follows it.
    const row = about(client, WORKER, "row").findLast((event) => event.data.row.from === WORKER).data.row;
    assert.equal(row.interrupted, true);
    assert.equal(row.text, "interrupted");
    await until(client, (event) => event.name === "row" && event.data.seat === WORKER && event.data.row.text === "Stopped; nothing waiting");
    await until(client, (event) => event.name === "seat" && event.data.name === WORKER && event.data.busy === false && about(client, WORKER).some((seen) => seen.data.busy === true));
    await end(WORKER, 500);
  });

  // A seat with a queue is busy again the moment it is stopped — with everything that waited, as
  // one turn, which may be older than the press. The panel says so under the stop: how many wait
  // and what they are, in the order they go in — a colleague's message, the User's own line and
  // the server's event, as they arrived.
  it("a stop says on the panel how many wait and what goes in, as one, with when each was told", async () => {
    const client = await listen();
    await until(client, (event) => event.name === "asking");
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_SLOW: "4000", OPENOVAI_STAND_IN_REPLY: "late" });
    const from = panel(instance, WORKER).length;
    try {
      await page("POST", `/sessions/${WORKER}/message`, { text: "slowly" });
      await until(client, (event) => event.name === "seat" && event.data.name === WORKER && event.data.busy === true);
      tell(WORKER, messageFrame(OTHER, "from a colleague"));
      await page("POST", `/sessions/${WORKER}/message`, { text: "and this" });
      tell(WORKER, serverEvent("overheard", { who: OTHER }));
      const stopped = await page("POST", `/sessions/${WORKER}/stop`);
      assert.deepEqual(JSON.parse(stopped.body), { interrupted: true });
      const rows = panel(instance, WORKER).slice(from);
      const said_ = rows.findIndex((row) => row.from === SERVER && row.text.startsWith("Stopped;"));
      assert.notEqual(said_, -1, JSON.stringify(rows.map((row) => row.text)));
      assert.match(
        rows[said_].text,
        new RegExp(`^Stopped; 3 waiting, going in as one: message from ${OTHER} \\(\\d{2}:\\d{2}\\), line from the User \\(\\d{2}:\\d{2}\\), overheard event from the Server \\(\\d{2}:\\d{2}\\)$`),
      );
      assert.ok(rows.slice(0, said_).some((row) => row.interrupted === true), "the stop's own row is not above the line about the queue");
      // All three went in at the stop as one turn, so the seat is busy again with nothing behind
      // it; one more message told now is the whole queue, and a second stop names it alone.
      tell(WORKER, messageFrame(OTHER, "one more"));
      const again = await page("POST", `/sessions/${WORKER}/stop`);
      assert.deepEqual(JSON.parse(again.body), { interrupted: true });
      const line = panel(instance, WORKER).slice(from + rows.length).find((row) => row.from === SERVER && row.text.startsWith("Stopped;"));
      assert.match(line?.text ?? "", new RegExp(`^Stopped; 1 waiting, next: message from ${OTHER} \\(\\d{2}:\\d{2}\\)$`));
    } finally {
      await end(WORKER, 500);
    }
  });

  it("a stop with no turn under way says so on the panel and in the log, and answers interrupted false", async () => {
    const client = await listen();
    await until(client, (event) => event.name === "asking");
    paul = await seatUp(WORKER);
    try {
      const before_ = said.length;
      const stopped = await page("POST", `/sessions/${WORKER}/stop`);
      assert.deepEqual(JSON.parse(stopped.body), { interrupted: false });
      const row = panel(instance, WORKER).at(-1);
      assert.deepEqual([row.from, row.text], [SERVER, "No turn to stop"]);
      assert.ok(said.slice(before_).includes(`stop ${WORKER} - No turn to stop`), said.slice(before_).join("\n"));
    } finally {
      await end(WORKER, 500);
    }
  });

  // A row typed while a turn is under way waits: the stream says it is there, and says it is
  // delivered only once the turn before it has answered and its frame has gone in.
  it("a row typed behind a turn under way is told again as delivered only once that turn is over", async () => {
    const client = await listen();
    await until(client, (event) => event.name === "asking");
    paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_SLOW: "600", OPENOVAI_STAND_IN_REPLY: "done" });
    await page("POST", `/sessions/${WORKER}/message`, { text: "first" });
    await page("POST", `/sessions/${WORKER}/message`, { text: "second" });
    await until(client, (event) => event.name === "row" && event.data.seat === WORKER && event.data.row.text === "second");
    const typed = () => about(client, WORKER, "row").filter((event) => event.data.row.from === "user").map((event) => [event.data.row.text, event.data.row.delivered]);
    assert.deepEqual(typed(), [["first", undefined], ["first", true], ["second", undefined]], "the second row read delivered while the first turn was still under way");
    await until(client, (event) => event.name === "row" && event.data.seat === WORKER && event.data.row.text === "second" && event.data.row.delivered === true);
    const replies = about(client, WORKER, "row").filter((event) => event.data.row.from === WORKER).length;
    assert.equal(replies, 1, "the second frame went in before the first turn had answered, or after the second had");
    await until(client, (event) => event.name === "seat" && event.data.name === WORKER && event.data.busy === false && about(client, WORKER, "row").filter((event) => event.data.row.from === WORKER).length === 2);
    await end(WORKER, 500);
  });

  it("a call stop is pushed as it is parked, and taken down as it is answered", async () => {
    const client = await listen();
    await until(client, (event) => event.name === "asking");
    const jane = await seatUp(OTHER, { OPENOVAI_STAND_IN_ASKS: "Bash", OPENOVAI_STAND_IN_ASKS_INPUT: "git status", OPENOVAI_STAND_IN_ASKS_WAITS: "10000" });
    assert.notEqual(jane.secret, undefined);
    await page("POST", `/sessions/${OTHER}/message`, { text: "look" });
    await until(client, (event) => event.name === "asking" && event.data.seat === OTHER && event.data.pending.length === 1);
    const asked = about(client, OTHER, "asking").at(-1).data.pending[0];
    assert.equal(asked.tool, "Bash");
    assert.deepEqual(asked.input, { command: "git status" });
    // The take-down has to be an asking event AFTER the one that listed the stop: the stream opened
    // with an empty list for this seat, and that one must not count.
    const listed = about(client, OTHER, "asking").length;
    await page("POST", `/sessions/${OTHER}/permission`, { id: asked.id, decision: "allow" });
    await until(client, () => about(client, OTHER, "asking").length > listed && about(client, OTHER, "asking").at(-1).data.pending.length === 0);
    await end(OTHER, 500);
  });

  // A card that was answered leaves no row of its own, so a turn that stood still on one reads,
  // afterwards, as a run that took that long. The wait is written down at both ends in the log;
  // the panel says how long it was only once it is a gap worth explaining (ten seconds, checked on
  // the injected clock in lifecycle.test.mjs) — a card answered at once, as here, draws no row.
  it("a permission wait is logged as asked and answered, and one answered at once draws no row", async () => {
    const client = await listen();
    await until(client, (event) => event.name === "asking");
    const jane = await seatUp(OTHER, { OPENOVAI_STAND_IN_ASKS: "Bash", OPENOVAI_STAND_IN_ASKS_INPUT: "git status", OPENOVAI_STAND_IN_ASKS_WAITS: "10000" });
    assert.notEqual(jane.secret, undefined);
    const logged = said.length;
    const from = panel(instance, OTHER).length;
    try {
      await page("POST", `/sessions/${OTHER}/message`, { text: "look" });
      await until(client, (event) => event.name === "asking" && event.data.seat === OTHER && event.data.pending.length === 1);
      assert.ok(said.slice(logged).includes(`asked ${OTHER} - Bash: git status`), said.slice(logged).join("\n"));
      assert.ok(!said.slice(logged).some((line) => line.startsWith("answered ")), "answered before anybody did");
      const asked = about(client, OTHER, "asking").at(-1).data.pending[0];
      await page("POST", `/sessions/${OTHER}/permission`, { id: asked.id, decision: "allow" });
      const answered = await waitFor(() => said.slice(logged).find((line) => line.startsWith("answered ")) ?? null);
      assert.match(answered ?? "", new RegExp(`^answered ${OTHER} - allow after \\d+ s$`));
      // The row, when there is one, is appended in the same step as the answered line — so once
      // that line is in the log, a missing row is missing for good.
      assert.equal(panel(instance, OTHER).slice(from).find((one) => one.from === SERVER && one.text.startsWith("Waited ")), undefined, "a wait of no time drew a row");
    } finally {
      await end(OTHER, 500);
    }
  });

  it("the Leader's close is told like anybody's, and nothing follows it for the Leader", async () => {
    const client = await listen();
    await until(client, (event) => event.name === "asking");
    await end(LEADER, 500);
    await until(client, (event) => event.name === "seat" && event.data.name === LEADER && event.data.running === false);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(about(client, LEADER).at(-1).data.running, false);
    assert.equal(running(LEADER), false);
  });

  it("the page is told the instance is stopping, and every page route answers 503 from then on", async () => {
    const client = await listen();
    await until(client, (event) => event.name === "asking");
    const { stopping } = await import("../lib/chat/lifecycle.mjs");
    stopping(chat);
    await until(client, (event) => event.name === "stopping");
    assert.equal((await page("POST", `/sessions/${LEADER}/message`, { text: "x" })).status, 503);
    assert.equal((await fetch(`${url}/events`, { headers: { cookie: signedIn() } })).status, 503);
    chat.stopping = false;
  });
});

describe("who writes to a session", () => {
  it("is session.mjs, through the frame writer, the two permission answers, the interrupt, the mode switch and the control requests, and nobody else", () => {
    const found = spawnSync("grep", ["-rn", "stdin.write", path.join(repo, "lib")], { encoding: "utf8" });
    // voice.mjs and speech.mjs write to the speech processes they start, which are no sessions: one
    // line each, and only there.
    const all = found.stdout.trim().split("\n");
    const speech = all.filter((line) => /lib\/chat\/voice\.mjs:\d+:/.test(line));
    assert.equal(speech.length, 1, found.stdout);
    assert.match(speech[0], /own\.child\.stdin\.write\(`\$\{JSON\.stringify\(\{ pcm: /, "the speech process is written one recording at a time");
    const spoken = all.filter((line) => /lib\/chat\/speech\.mjs:\d+:/.test(line));
    assert.equal(spoken.length, 1, found.stdout);
    assert.match(spoken[0], /own\.child\.stdin\.write\(`\$\{JSON\.stringify\(\{ text, voice: said \}\)\}\\n`\)/, "the speaking process is written one sentence at a time, in its voice");
    const lines = all.filter((line) => !speech.includes(line) && !spoken.includes(line));
    assert.equal(lines.length, 6, found.stdout);
    for (const line of lines) {
      assert.match(line, /^.*lib\/chat\/session\.mjs:\d+:/, line);
    }
  });
});

// ---------------------------------------------------------------------------------------------

// The chat as a person starts it: a process of its own, whose secrets die with it.
describe("the chat as a process", () => {
  const own = `${base}-own`;
  let child = null;
  let address = null;

  before(async () => {
    remove(own);
    installed(options(own));
    child = startChat(own, process.env);
    address = await waitForAddress(child);
    assert.ok(address, `the chat never said where it was listening:\n${child.output}`);
  });

  after(async () => {
    await stopChat(child);
    remove(own);
  });

  // The one row a start says: `started`, with the address and — once, here and on no other row —
  // the process's pid, host, user and version, under the moment to the millisecond with the zone's
  // offset. Not the instruction files above the instance — every session is started with that
  // list whether or not anybody read it here — and not the quota windows, which have a default
  // each.
  it("says where it listens, and nothing else: one started row naming the process", () => {
    assert.match(
      child.output.trim(),
      new RegExp(`^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}[+-]\\d{2}:\\d{2} started - - serving ${own} at ${address} pid ${child.pid} host \\S+ user \\S+ version \\S+$`),
    );
  });

  it("makes the session key at its start, and opens the page routes to the cookie that carries it", async () => {
    assert.match(fs.readFileSync(path.join(own, "page-session"), "utf8").trim(), SECRET_SHAPE);
    const answered = await fetch(`${address}/sessions`, { headers: { cookie: signedIn(own, new URL(address).port) } });
    assert.equal(answered.status, 200);
  });

  it("prints no request, no key and no link, whatever the page or a caller asks for", async () => {
    const key = sessionKey(own);
    const token = writeLink(own);
    await fetch(`${address}/?token=${token}`, { redirect: "manual" });
    await postPlain(`${address}/mcp/${key}`, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    await fetch(`${address}/sessions`, { headers: { cookie: signedIn(own, new URL(address).port) } });
    await fetch(`${address}/events?page=not-the-secret`);
    assert.doesNotMatch(child.output, /^(GET|POST) /m, child.output);
    assert.ok(!child.output.includes(key), "the session key is in the output");
    assert.ok(!child.output.includes(token), "the link is in the output");
  });

  // The key is the instance's, kept in its file, so a browser signed in before a restart or an
  // update is signed in after it.
  it("keeps a browser signed in across a restart: the session key is the one it was", async () => {
    const before = sessionKey(own);
    await stopChat(child);
    child = startChat(own, process.env);
    address = await waitForAddress(child);
    assert.ok(address, `the chat never came back:\n${child.output}`);
    assert.equal(sessionKey(own), before);
    assert.equal((await fetchPlain(`${address}/`, { cookie: `openovai-page-${new URL(address).port}=${before}` })).status, 200);
  });
});

// The introduction on the Leader's panel: once per version, whatever restarts come between, and
// again after an update. A row only; nothing is started for it.
describe("the introduction on the Leader's panel", () => {
  const home = scratch("introduce");
  const instance = { root: home, config: { leader: "Martin" } };
  const introductions = () => read(home, "Martin").filter((one) => one.introduction === true);

  before(() => {
    fs.mkdirSync(path.join(home, "lib", "templates"), { recursive: true });
    fs.copyFileSync(path.join(repo, INTRODUCTION_TEMPLATE), path.join(home, INTRODUCTION_TEMPLATE));
    fs.writeFileSync(path.join(home, "lib", "VERSION"), "0.21.0\n");
  });

  after(() => {
    remove(home);
  });

  it("is shown at the first start, not at the next, and again once the version changes", () => {
    assert.equal(introduce(instance), true);
    assert.equal(introduce(instance), false);
    assert.equal(introductions().length, 1);
    assert.match(introductions()[0].text, /^# Welcome to OpenOv AI 0\.21\.0 \(ovai\)/);
    assert.equal(introductions()[0].from, SERVER);

    fs.writeFileSync(path.join(home, "lib", "VERSION"), "0.22.0\n");
    assert.equal(introduce(instance), true);
    assert.equal(introductions().length, 2);
    assert.equal(fs.readFileSync(path.join(home, INTRODUCED_FILE), "utf8"), "0.22.0\n");
  });
});

// The sign-in's end, said on the Leader's panel some days ahead, from the time Claude Code keeps
// in the instance's credential file; anything that cannot be read as that time says nothing.
describe("the sign-in's end on the Leader's panel", () => {
  const home = scratch("sign-in-end");
  const instance = { root: home, config: { leader: "Martin", auth: "login" } };
  const credentials = path.join(home, ".local", ".credentials.json");
  const now = Date.parse("2026-10-19T08:00:00Z");
  const warnings = () => read(home, "Martin").filter((one) => one.from === SERVER);
  const kept = (oauth) => {
    fs.mkdirSync(path.dirname(credentials), { recursive: true });
    fs.writeFileSync(credentials, typeof oauth === "string" ? oauth : JSON.stringify({ claudeAiOauth: { accessToken: "FAKE", ...oauth } }));
  };

  afterEach(() => {
    remove(home);
  });

  it("says when the sign-in expires and what to run, once, inside the days before it", () => {
    const expires = now + 2 * 86_400_000;
    kept({ refreshTokenExpiresAt: now + SIGN_IN_WARN + 60_000 });
    assert.equal(warnSignIn(instance, now), false, "warned before the window");
    kept({ refreshTokenExpiresAt: expires });
    assert.equal(warnSignIn(instance, now), true);
    assert.equal(warnSignIn(instance, now + 86_400_000), false, "warned twice for one sign-in");
    assert.deepEqual(
      warnings().map((row) => [row.text, row.failed]),
      [[`The sign-in expires ${wallClock(new Date(expires)).slice(0, -3)}. Run ovai login in a terminal before then.`, true]],
    );
  });

  it("says nothing, and throws nothing, for a time it cannot read, a sign-in it does not keep, or one already over", () => {
    const soon = now + 86_400_000;
    for (const oauth of [{}, { refreshTokenExpiresAt: new Date(soon).toISOString() }, { refreshTokenExpiresAt: soon / 1000 + 0.5 }, { refreshTokenExpiresAt: null }, { refreshTokenExpiresAt: now - 1 }, "not json", "null"]) {
      kept(oauth);
      assert.equal(warnSignIn(instance, now), false, JSON.stringify(oauth));
    }
    remove(path.join(home, ".local"));
    assert.equal(warnSignIn(instance, now), false, "no file");
    kept({ refreshTokenExpiresAt: soon });
    assert.equal(warnSignIn({ ...instance, config: { ...instance.config, auth: "inherit" } }, now), false, "an instance on the machine's token");
    assert.deepEqual(warnings(), []);
  });
});

// ---------------------------------------------------------------------------------------------

// Auto mode, asked for with two switches on the Leader's head, one for the Leader's session and
// one for the Workers': the server's, shared by every page, on at every start, as the CLI starts in
// auto. A flip reaches the sessions running now with a control request over their pipe and the ones
// started after in their arguments; a call the classifier refuses is a row on its panel.
describe("auto mode", () => {
  let martin = null;
  let paul = null;
  const modesIn = (log) => fs.readFileSync(log, "utf8").split("\n").filter((line) => line.startsWith("mode: "));
  const flip = (who, on) => page("POST", "/auto", { who, on });

  afterEach(async () => {
    await flip("leader", true);
    await flip("workers", true);
    for (const opened of open.splice(0)) {
      opened.close();
    }
    await endEvery(500);
  });

  it("is on for both at the start, in the snapshot every page opens with, and a session starts in it", async () => {
    const client = await listen();
    await until(client, (event) => event.name === "snapshot");
    assert.deepEqual(client.events.find((event) => event.name === "snapshot").data.auto, { leader: true, workers: true });
    martin = await seatUp(LEADER);
    paul = await seatUp(WORKER);
    assert.match(callsIn(martin.log).at(-1), /--permission-mode auto\b/);
    assert.match(callsIn(paul.log).at(-1), /--permission-mode auto\b/);
  });

  it("starts a session in the mode its role's switch is in: the Workers' switch does not touch the Leader", async () => {
    assert.equal((await flip("workers", false)).status, 200);
    martin = await seatUp(LEADER);
    paul = await seatUp(WORKER);
    assert.match(callsIn(martin.log).at(-1), /--permission-mode auto\b/);
    assert.match(callsIn(paul.log).at(-1), /--permission-mode default\b/);
    await endEvery(500);
    await flip("workers", true);
    await flip("leader", false);
    martin = await seatUp(LEADER);
    paul = await seatUp(WORKER);
    assert.match(callsIn(martin.log).at(-1), /--permission-mode default\b/);
    assert.match(callsIn(paul.log).at(-1), /--permission-mode auto\b/);
  });

  it("switches the running sessions of a role at once, with no restart, and leaves the other role's alone", async () => {
    martin = await seatUp(LEADER);
    paul = await seatUp(WORKER);
    const answered = await flip("workers", false);
    assert.deepEqual(JSON.parse(answered.body), { leader: true, workers: false });
    assert.ok(await waitFor(() => (modesIn(paul.log).length > 0 ? true : null)), "the Worker was never switched");
    assert.deepEqual(modesIn(paul.log), ["mode: default"]);
    assert.deepEqual(modesIn(martin.log), []);
    await flip("workers", true);
    assert.ok(await waitFor(() => (modesIn(paul.log).length > 1 ? true : null)));
    assert.deepEqual(modesIn(paul.log), ["mode: default", "mode: auto"]);
    assert.equal(callsIn(paul.log).length, 1, "the process was not started again");
  });

  it("writes nothing to a session for a switch that did not change", async () => {
    paul = await seatUp(WORKER);
    await flip("workers", true);
    await flip("workers", false);
    await flip("workers", false);
    assert.ok(await waitFor(() => (modesIn(paul.log).length > 0 ? true : null)));
    assert.deepEqual(modesIn(paul.log), ["mode: default"]);
  });

  it("tells every page, the one that pressed it too, and a page opened later finds the switches as they are", async () => {
    const first = await listen();
    const second = await listen();
    await until(first, (event) => event.name === "snapshot");
    await until(second, (event) => event.name === "snapshot");
    await flip("leader", false);
    for (const client of [first, second]) {
      await until(client, (event) => event.name === "auto" && event.data.leader === false);
      assert.deepEqual(client.events.findLast((event) => event.name === "auto").data, { leader: false, workers: true });
    }
    const later = await listen();
    await until(later, (event) => event.name === "snapshot");
    assert.deepEqual(later.events.find((event) => event.name === "snapshot").data.auto, { leader: false, workers: true });
  });

  it("is on again when a server starts: the switches are written down nowhere", async () => {
    await flip("leader", false);
    await flip("workers", false);
    const started = await serve({ ...chat, config: { ...chat.config, port: 0 } });
    try {
      assert.deepEqual(JSON.parse((await page("GET", "/sessions")).body).auto, { leader: true, workers: true });
    } finally {
      await new Promise((resolve) => started.close(resolve));
    }
  });

  it("refuses a switch it cannot read", async () => {
    for (const body of [{ who: "everybody", on: true }, { who: "leader", on: "yes" }, { who: "leader" }, {}]) {
      const answered = await page("POST", "/auto", body);
      assert.equal(answered.status, 400, JSON.stringify(body));
    }
    const broken = await fetch(`${url}/auto`, { method: "POST", headers: { cookie: signedIn(), origin: url }, body: "not json" });
    assert.equal(broken.status, 400);
    assert.deepEqual(JSON.parse((await page("GET", "/sessions")).body).auto, { leader: true, workers: true });
  });

  // The one page route that changes every session at once: it takes the page's cookie and an own
  // origin, as every change does, and a request without either changes nothing.
  it("takes a switch only from the page: not without its cookie, not without or with a foreign origin", async () => {
    const body = JSON.stringify({ who: "leader", on: false });
    const port = server.address().port;
    for (const [why, headers, status] of [
      ["no cookie", { origin: url }, 401],
      ["a cookie of another port", { cookie: signedIn(instance, port + 1), origin: url }, 401],
      ["no origin", { cookie: signedIn() }, 403],
      ["a foreign origin", { cookie: signedIn(), origin: "http://attacker.example" }, 403],
      ["another port's origin", { cookie: signedIn(), origin: `http://127.0.0.1:${port + 1}` }, 403],
    ]) {
      const answered = await fetch(`${url}/auto`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body });
      assert.equal(answered.status, status, why);
      assert.deepEqual(JSON.parse((await page("GET", "/sessions")).body).auto, { leader: true, workers: true }, `${why} changed it`);
    }
  });

  it("puts a call the classifier refused on its panel as a row, with its category and the call, one it could not judge as not run, and nothing for a call a rule refused", async () => {
    const calls = JSON.stringify([[
      { name: "Bash", input: { command: "cat creds.txt" }, error: "Permission denied", blocked: "[Credential Exploration]" },
      { name: "Bash", input: { command: "ls build" }, error: "Permission denied", blocked: "Classifier unavailable - blocking for safety" },
      { name: "Bash", input: { command: "echo deny-me" }, error: "Permission denied", blocked: "rule", blockedBy: "rule" },
    ]]);
    martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_REPLY: "ok", OPENOVAI_STAND_IN_CALLS: calls });
    const from = panel(instance, LEADER).length;
    await page("POST", `/sessions/${LEADER}/message`, { text: "go" });
    assert.ok(await waitFor(() => (panel(instance, LEADER).slice(from).some((row) => row.from === LEADER && row.text === "ok") ? true : null)));
    const rows = panel(instance, LEADER).slice(from).filter((row) => row.from === SERVER);
    assert.deepEqual(rows.map((row) => row.text), ["Blocked by auto mode: Credential Exploration — Bash: cat creds.txt", "Not run — auto mode's check gave no verdict — Bash: ls build"]);
  });
});

// The Leader's output style, the setting outputStyle.leader: handed at the Leader's start inside
// the one --settings document, and to a running Leader over its pipe as Claude Code's flag
// settings, only when it changed, whoever changed it. A Worker is never handed one.
describe("output style", () => {
  const flagsIn = (log) => readLog(log).split("\n").filter((line) => line.startsWith("flag: "));
  const settingsArg = (log) => JSON.parse(/--settings (\{.*?\}) --/.exec(callsIn(log).at(-1))?.[1] ?? "null");
  const style = (value) => changeSettings(chat, { "outputStyle.leader": value });

  afterEach(async () => {
    style(null);
    await endEvery(500);
  });

  it("starts the Leader with the style beside the instructions list in the one --settings, and a Worker with neither", async () => {
    style("Concise");
    const martin = await seatUp(LEADER);
    const paul = await seatUp(WORKER);
    const handed = settingsArg(martin.log);
    assert.equal(handed?.outputStyle, "Concise");
    assert.ok(Array.isArray(handed.claudeMdExcludes), "the instructions list is still in the one document");
    assert.equal(handed.autoCompactEnabled, false, "auto-compaction is still off in the one document");
    assert.equal(callsIn(martin.log).at(-1).match(/--settings /g).length, 1);
    assert.doesNotMatch(callsIn(paul.log).at(-1), /outputStyle/);
  });

  it("hands the running Leader its settings tool's change at once, nothing for the same value again, and null for none", async () => {
    const martin = await seatUp(LEADER);
    const paul = await seatUp(WORKER);
    assert.equal(settingsArg(martin.log), null, "no style starts with the instructions file alone");
    await tool(martin.secret, "settings", { change: { "outputStyle.leader": "Explanatory" } });
    assert.ok(await waitFor(() => (flagsIn(martin.log).length > 0 ? true : null)), "the Leader was never handed the style");
    await tool(martin.secret, "settings", { change: { "outputStyle.leader": "Explanatory" } });
    await tool(martin.secret, "settings", { change: { "outputStyle.leader": null } });
    assert.ok(await waitFor(() => (flagsIn(martin.log).length > 1 ? true : null)));
    assert.deepEqual(flagsIn(martin.log), ['flag: {"outputStyle":"Explanatory"}', 'flag: {"outputStyle":null}']);
    assert.deepEqual(flagsIn(paul.log), []);
    assert.equal(callsIn(martin.log).length, 1, "the process was not started again");
  });

  it("hands the style again at the next sync when Claude Code did not take it", async () => {
    const martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_FLAG: "error" });
    await tool(martin.secret, "settings", { change: { "outputStyle.leader": "Concise" } });
    assert.ok(await waitFor(() => said.some((row) => row.startsWith("style ") && row.includes("Concise: error"))), said.filter((row) => row.startsWith("style ")).join("\n"));
    await tool(martin.secret, "settings", { change: { "outputStyle.leader": "Concise" } });
    assert.ok(await waitFor(() => (flagsIn(martin.log).length > 1 ? true : null)), "the refused style was never handed again");
    assert.ok(flagsIn(martin.log).every((line) => line === 'flag: {"outputStyle":"Concise"}'), flagsIn(martin.log).join("\n"));
  });

  it("hands the running Leader a style written into openovai.json by hand, on the server's tick", async () => {
    const martin = await seatUp(LEADER);
    const file = path.join(instance, CONFIG_FILE);
    fs.writeFileSync(file, `${JSON.stringify({ ...configOf(instance), outputStyle: { leader: "Proactive" } }, null, 2)}\n`);
    let found = false;
    for (let tries = 0; tries < 100 && !found; tries += 1) {
      found = flagsIn(martin.log).length > 0;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    assert.deepEqual(flagsIn(martin.log), ['flag: {"outputStyle":"Proactive"}']);
  });
});

// The Leader's status: STATUS.md as it stood when the Leader last called confirm_status, the time
// of that call, and how much has reached the Leader since — one for each child of every queue
// written to it — kept in the chat's own file on its desk, so a server started again shows it.
describe("the Leader's status", () => {
  let martin;
  const written = () => statusFile(instance, LEADER);
  const kept = () => JSON.parse(fs.readFileSync(shownStatusFile(instance, LEADER), "utf8"));
  const snapshotStatus = async () => JSON.parse((await page("GET", "/sessions")).body).status;

  before(async () => {
    fs.rmSync(written(), { force: true });
    fs.rmSync(shownStatusFile(instance, LEADER), { force: true });
    martin = await seatUp(LEADER, { OPENOVAI_STAND_IN_REPLY: "ok", OPENOVAI_STAND_IN_SLOW: "600" });
  });

  after(async () => {
    await endEvery(500);
  });

  it("asks no check and shows nothing before the first confirmation, and refuses one with no STATUS.md", async () => {
    assert.equal(await snapshotStatus(), null);
    assert.equal((await page("POST", "/status/check")).status, 409);
    const refused = await tool(martin.secret, "confirm_status");
    assert.deepEqual([refused.refused, refused.text], [true, `there is no desks/${LEADER}/STATUS.md: write it with the file tools first`]);
    fs.writeFileSync(written(), "  \n");
    assert.equal((await tool(martin.secret, "confirm_status")).refused, true, "an empty one is no status");
    assert.equal(fs.existsSync(shownStatusFile(instance, LEADER)), false);
  });

  it("is offered to the Leader only", async () => {
    const paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_REPLY: "pong" });
    const refused = await tool(paul.secret, "confirm_status");
    assert.deepEqual([refused.refused, refused.text], [true, "confirm_status is not offered to you"]);
    await endSeat(WORKER, 500);
  });

  it("shows STATUS.md as it stood at the call, stamped with it, and not an edit made after", async () => {
    fs.writeFileSync(written(), "Waiting on **Paul**.\n");
    const before_ = Date.now();
    const answered = await tool(martin.secret, "confirm_status");
    assert.equal(answered.refused, false, answered.text);
    fs.writeFileSync(written(), "Something unconfirmed.\n");
    const shown = await snapshotStatus();
    assert.deepEqual([shown.text, shown.since, shown.checking], ["Waiting on **Paul**.", 0, false]);
    assert.ok(Date.parse(shown.at) >= before_ - 1000 && Date.parse(shown.at) <= Date.now(), "stamped with the call");
    assert.deepEqual(kept(), { at: shown.at, text: shown.text, since: 0 }, "kept in the chat's file, so a server started again shows it");
    assert.deepEqual(statusOf(instance, LEADER), { ...kept(), checking: false }, "read back from that file, nothing else");
  });

  it("counts one for each child of every queue written to the Leader, and nothing still waiting", async () => {
    const heard = heardIn(martin.log).length;
    tell(LEADER, messageFrame(WORKER, "one"));
    await told(martin.log, heard + 1);
    assert.equal(kept().since, 1, "one queue, one child");
    tell(LEADER, messageFrame(WORKER, "two"));
    tell(LEADER, serverEvent("idle", { who: WORKER }, "idle"));
    assert.equal(kept().since, 1, "the two wait behind the turn and have not reached it");
    await told(martin.log, heard + 3);
    assert.equal(kept().since, 3, "one queue of two children is two");
    await tool(martin.secret, "confirm_status");
    assert.equal(kept().since, 0);
  });

  it("sends the Leader a status check from the stamp's click, checking until it reaches it, counted once it has", async () => {
    await waitFor(() => (recordOf(LEADER).turn === null ? true : null));
    const heard = heardIn(martin.log).length;
    tell(LEADER, messageFrame(WORKER, "busy"));
    await told(martin.log, heard + 1);
    const asked = await page("POST", "/status/check");
    assert.equal(asked.status, 200, asked.body);
    assert.deepEqual([statusOf(instance, LEADER).checking, kept().since], [true, 1], "queued behind the turn: checking, and not counted yet");
    const frames = await told(martin.log, heard + 2);
    assert.match(frames.at(-1), new RegExp(`<server-event type="status-check">${USER} asks you to check your status: edit desks/${LEADER}/STATUS\\.md if it is out of date, call confirm_status, and reply <noop/>\\.</server-event>`));
    assert.deepEqual([statusOf(instance, LEADER).checking, kept().since], [false, 2], "written: the count says the rest");
  });

  it("asks one check for two clicks while the first waits to reach the Leader", async () => {
    await waitFor(() => (recordOf(LEADER).turn === null ? true : null));
    const heard = heardIn(martin.log).length;
    tell(LEADER, messageFrame(WORKER, "busy again"));
    await told(martin.log, heard + 1);
    assert.equal((await page("POST", "/status/check")).status, 200);
    assert.equal((await page("POST", "/status/check")).status, 200);
    await told(martin.log, heard + 2);
    await waitFor(() => (recordOf(LEADER).turn === null ? true : null));
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(heardIn(martin.log).slice(heard).filter((frame) => frame.includes('<server-event type="status-check">')).length, 1, heardIn(martin.log).slice(heard).join("\n"));
  });

  // A 503 tells the page the instance is stopping, so a check that cannot be sent is a 409 with
  // the reason, which the page says beside the stamp.
  it("refuses a check it cannot send to the Leader with 409 and the reason, and waits on nothing", async () => {
    await endSeat(LEADER, 500);
    const before_ = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = nowhere;
    let answered;
    try {
      answered = await page("POST", "/status/check");
    } finally {
      process.env.XDG_DATA_HOME = before_;
    }
    assert.equal(answered.status, 409, answered.body);
    assert.match(JSON.parse(answered.body).error, /^Claude Code \d+\.\d+\.\d+ is not at .*: run .*\/bin\/ovai start, which fetches it/);
    assert.equal(statusOf(instance, LEADER).checking, false);
  });
});

// A line that joins the Leader's turn while its confirm_status call is out is read only after the
// call's result, so the confirmation does not cover it: it stays counted whether the server sees
// the call before the confirmation reaches it or after.
describe("the Leader's status, confirmed while a line joins at the confirming call", () => {
  const CONFIRM_CALL = "mcp__openovai__confirm_status";
  let martin;
  const kept = () => JSON.parse(fs.readFileSync(shownStatusFile(instance, LEADER), "utf8"));
  const callOut = () => waitFor(() => (recordOf(LEADER)?.open.size > 0 ? true : null));

  before(async () => {
    fs.writeFileSync(statusFile(instance, LEADER), "Waiting on Paul.\n");
    martin = await seatUp(LEADER, {
      OPENOVAI_STAND_IN_CALLS: JSON.stringify([[{ name: CONFIRM_CALL }], [{ name: CONFIRM_CALL, wait: 600 }]]),
      OPENOVAI_STAND_IN_CALL_HOLDS: "800",
      OPENOVAI_STAND_IN_REPLY: "ok",
    });
    await tool(martin.secret, "confirm_status");
  });

  after(async () => {
    await endEvery(500);
  });

  it("keeps the line counted when the call is seen before the confirmation", async () => {
    const turn = tell(LEADER, messageFrame(WORKER, "go"));
    await callOut();
    tell(LEADER, userFrame("and this"));
    assert.equal(kept().since, 2, "the turn's message and the line that joined");
    await tool(martin.secret, "confirm_status");
    assert.equal(kept().since, 1, "the line that joined while the call was out was confirmed away");
    await turn.answered;
    assert.equal(kept().since, 1);
  });

  it("keeps the line counted when the confirmation comes before the call is seen, and nothing stale after", async () => {
    await waitFor(() => (recordOf(LEADER).turn === null ? true : null));
    const heard = heardIn(martin.log).length;
    const turn = tell(LEADER, messageFrame(WORKER, "again"));
    await told(martin.log, heard + 1);
    await tool(martin.secret, "confirm_status");
    assert.equal(kept().since, 0, "confirmed before the call was seen");
    await callOut();
    tell(LEADER, userFrame("and that"));
    await turn.answered;
    assert.equal(kept().since, 1, "the line that joined after the confirmation");
    await tool(martin.secret, "confirm_status");
    assert.equal(kept().since, 0, "a call that came back leaves nothing to count against the next confirmation");
  });
});

// ---------------------------------------------------------------------------------------------

// The server's own buttons on the Leader's head. A restart and an update start a helper that
// outlives the server, which tests/ovai.test.mjs runs for real on an instance of its own; here,
// on port 0, both are refused and nothing is started. The reload asks every running session over
// its pipe, the skills first, and says on each panel what it answered.
describe("the page's restart, update and reload", () => {
  const reloadsIn = (log) => fs.readFileSync(log, "utf8").split("\n").filter((line) => line.startsWith("reload: "));
  const lastRow = (seat) => read(instance, seat).at(-1);

  afterEach(async () => {
    for (const opened of open.splice(0)) {
      opened.close();
    }
    await endEvery(500);
  });

  it("refuses a restart and an update on port 0, starts nothing, and the snapshot says so", async () => {
    const client = await listen();
    await until(client, (event) => event.name === "snapshot");
    assert.equal(client.events.find((event) => event.name === "snapshot").data.restartable, false);
    for (const route of ["/restart", "/update"]) {
      const answered = await page("POST", route);
      assert.equal(answered.status, 409, route);
      assert.match(JSON.parse(answered.body).error, /needs a fixed port: on port 0 the server comes back on another one$/);
    }
    assert.ok(!said.some((row) => row.startsWith("helper ")), said.filter((row) => row.includes("helper")).join("\n"));
    assert.ok(!client.events.some((event) => event.name === "going"));
  });

  it("asks every running session for its skills, then its plugins held on the cache, and writes one row per panel", async () => {
    const martin = await seatUp(LEADER);
    const paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_RELOAD: "held" });
    const answered = await page("POST", "/reload");
    assert.equal(answered.status, 200);
    assert.deepEqual(JSON.parse(answered.body).asked.sort(), [LEADER, WORKER].sort());
    assert.deepEqual(reloadsIn(martin.log), ["reload: reload_skills", "reload: reload_plugins hold"]);
    assert.deepEqual(reloadsIn(paul.log), ["reload: reload_skills", "reload: reload_plugins hold"]);
    assert.deepEqual(lastRow(LEADER), { ...lastRow(LEADER), from: SERVER, text: "Skills and plugins reloaded" });
    assert.equal(lastRow(WORKER).text, "Skills reloaded; plugins held, since loading them would change the tools this conversation's cache rests on — they load at the next start (1 plugin error, in /plugin)");
    assert.equal(callsIn(martin.log).length, 1, "the process was not started again");
  });

  it("does not ask for the plugins when the skills were refused, and says why", async () => {
    const paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_RELOAD: "error" });
    assert.equal((await page("POST", "/reload")).status, 200);
    assert.deepEqual(reloadsIn(paul.log), ["reload: reload_skills"]);
    assert.equal(lastRow(WORKER).text, "Skills and plugins not reloaded: skills unreadable");
  });

  it("says a session that never answered did not, and asks nobody with no session running", async () => {
    assert.equal(reloadLine(null, null), "Skills and plugins not reloaded: the session did not answer");
    assert.equal(reloadLine({ subtype: "success", response: {} }, null), "Skills and plugins not reloaded: the session did not answer");
    assert.equal(reloadLine({ subtype: "success", response: {} }, { subtype: "success", response: { error_count: 2, held: false } }), "Skills and plugins reloaded (2 plugin errors, in /plugin)");
    const answered = await page("POST", "/reload");
    assert.deepEqual(JSON.parse(answered.body), { asked: [] });
  });

  it("does nothing for a second press while a reload is under way", async () => {
    const paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_RELOAD: "silent" });
    const first = page("POST", "/reload");
    assert.ok(await waitFor(() => (reloadsIn(paul.log).length > 0 ? true : null)), "the first reload never asked");
    const second = await page("POST", "/reload");
    assert.equal(second.status, 409);
    assert.equal(JSON.parse(second.body).error, "a reload is already on its way");
    assert.equal((await first).status, 200);
    assert.deepEqual(reloadsIn(paul.log), ["reload: reload_skills"], "asked once");
  });

  // The press waits the whole patience (10 s) for a session that never answers; the control under
  // it is run here with a short one. The wait is read on the monotonic clock, to the fraction of a
  // millisecond, and a timer counts whole milliseconds from the loop's own reading of that clock,
  // taken a moment before this one: a 200 ms patience can be over at 199.x ms of this reading. The
  // bound keeps a millisecond more than that floor; a patience cut by 5 ms still fails it.
  it("gives up on a session that does not answer its control request once the patience is over", async () => {
    const paul = await seatUp(WORKER, { OPENOVAI_STAND_IN_RELOAD: "silent" });
    const asked = performance.now();
    const answer = await Promise.race([control(WORKER, { subtype: "reload_skills" }, 200), new Promise((resolve) => setTimeout(() => resolve("still waiting"), 3000))]);
    const waited = performance.now() - asked;
    assert.equal(answer, null);
    assert.ok(waited >= 198, `answered after ${waited.toFixed(1)} ms`);
    assert.deepEqual(reloadsIn(paul.log), ["reload: reload_skills"]);
    assert.equal(recordOf(WORKER).controls.size, 0, "the unanswered request is still waited for");
  });
});

// A rule for one seat (the User, 2026-11-19: "a rule asked for one Worker's task belongs to that
// seat, shows in the listing with its seat, and goes when the desk is retired"): asked with
// `permission` and `for`, on a card that names the seat's task, Allow or Deny; held in
// .claude/seat-rules.json, never in the instance's lists; handed to that seat alone over its pipe
// as Claude Code's flag settings, at every start and after every change, the whole list each time.
describe("a rule for one seat", () => {
  const SEAT = "Rita";
  const RULE = "Bash(cmake --build build)";
  const OTHER_RULE = "Bash(ctest --test-dir build)";
  const flagsIn = (log) => readLog(log).split("\n").filter((line) => line.startsWith("flag: "));
  const store = () => JSON.parse(fs.readFileSync(path.join(instance, ".claude", "seat-rules.json"), "utf8"));
  const allowed = () => JSON.parse(fs.readFileSync(path.join(instance, ".claude", "settings.json"), "utf8")).permissions.allow;
  const ledger = () => fs.readFileSync(path.join(instance, ".claude", "allowed.md"), "utf8").split("\n").filter((line) => line.startsWith("- `"));
  const cards = async () => JSON.parse((await page("GET", `/sessions/${LEADER}/permissions`)).body).permissions;
  let martin;
  let rita;

  before(async () => {
    hire(instance, SEAT);
    martin = await seatUp(LEADER);
    rita = await seatUp(SEAT);
  });

  after(async () => {
    await endEvery(500);
  });

  it("refuses a rule for the Leader or for a name with no desk", async () => {
    const forLeader = await tool(martin.secret, "permission", { rule: RULE, why: "x", for: LEADER });
    assert.equal(forLeader.refused, true);
    assert.match(forLeader.text, /Leader/);
    const forNobody = await tool(martin.secret, "permission", { rule: RULE, why: "x", for: "Nobody" });
    assert.equal(forNobody.refused, true);
    assert.match(forNobody.text, /no desk/);
  });

  it("asks on a card that names the seat and its task, settled by Allow or Deny alone", async () => {
    const asked = await tool(martin.secret, "permission", { rule: RULE, why: "the whisper.cpp build", for: SEAT });
    assert.equal(asked.refused, false, asked.text);
    const card = (await cards()).find((one) => one.rule === RULE);
    assert.equal(card.for, SEAT);
    assert.equal(card.task, deskTitle(instance, SEAT));
    const ask = await page("POST", `/sessions/${LEADER}/permission`, { id: card.id, decision: "ask" });
    assert.equal(ask.status, 400, ask.body);
    const from = heardIn(martin.log).length;
    const pressed = await page("POST", `/sessions/${LEADER}/permission`, { id: card.id, decision: "allow" });
    assert.equal(pressed.status, 200, pressed.body);
    assert.ok(await waitFor(() => (heardIn(martin.log).length > from ? true : null)), "the Leader was never told");
    assert.equal(heardIn(martin.log).at(-1), `<server-event type="permission" decision="allow" who="${LEADER}" for="${SEAT}">${RULE}</server-event>`);
    assert.deepEqual(store()[SEAT], [RULE]);
    assert.ok(!allowed().includes(RULE), "a seat's rule is not the instance's");
    assert.match(ledger().at(-1), new RegExp(`^- \`${RULE.replace(/[()]/g, "\\$&")}\` \\(allow for ${SEAT}\\) — ${LEADER}, `));
  });

  it("hands the seat its whole list over its pipe after the press, and nothing to anybody else", async () => {
    assert.ok(await waitFor(() => (flagsIn(rita.log).length > 0 ? true : null)), "the seat was never handed its rule");
    assert.deepEqual(flagsIn(rita.log), [`flag: ${JSON.stringify({ permissions: { allow: [RULE] } })}`]);
    assert.deepEqual(flagsIn(martin.log), []);
  });

  it("lists the seat's rules beside the instance's lists", async () => {
    const listing = JSON.parse((await tool(martin.secret, "permission", {})).text);
    assert.deepEqual(listing.seats[SEAT].map(({ rule }) => rule), [RULE]);
    assert.match(listing.seats[SEAT][0].line, /\(allow for Rita\)/);
  });

  it("hands the whole list again at the seat's next start", async () => {
    await tool(martin.secret, "permission", { rule: OTHER_RULE, why: "the tests", for: SEAT });
    const card = (await cards()).find((one) => one.rule === OTHER_RULE);
    await page("POST", `/sessions/${LEADER}/permission`, { id: card.id, decision: "allow" });
    assert.ok(await waitFor(() => (flagsIn(rita.log).length > 1 ? true : null)));
    assert.equal(flagsIn(rita.log).at(-1), `flag: ${JSON.stringify({ permissions: { allow: [RULE, OTHER_RULE] } })}`);
    await endSeat(SEAT, 500);
    rita = await seatUp(SEAT);
    assert.ok(await waitFor(() => (flagsIn(rita.log).length > 0 ? true : null)), "the started seat was never handed its rules");
    assert.deepEqual(flagsIn(rita.log), [`flag: ${JSON.stringify({ permissions: { allow: [RULE, OTHER_RULE] } })}`]);
    assert.doesNotMatch(callsIn(rita.log).at(-1), /cmake/, "the rules are not in the --settings document, which the pipe cannot take back");
  });

  it("takes one out with remove_rule and the seat, at once, handing the shorter list", async () => {
    const notHeld = await tool(martin.secret, "remove_rule", { rule: "Bash(make:*)", why: "x", for: SEAT });
    assert.equal(notHeld.refused, true);
    const removed = await tool(martin.secret, "remove_rule", { rule: RULE, why: "the build is done", for: SEAT });
    assert.equal(removed.refused, false, removed.text);
    assert.deepEqual(store()[SEAT], [OTHER_RULE]);
    assert.match(ledger().at(-1), /\(removed for Rita\) — Martin, /);
    assert.equal(panel(instance, LEADER).filter((row) => row.from === SERVER).at(-1)?.text, `Removed for ${SEAT}: ${RULE} — the build is done`, "the User sees the removal on the Leader's panel");
    assert.ok(await waitFor(() => (flagsIn(rita.log).length > 1 ? true : null)));
    assert.equal(flagsIn(rita.log).at(-1), `flag: ${JSON.stringify({ permissions: { allow: [OTHER_RULE] } })}`);
  });

  it("writes nothing on Deny and tells the Leader", async () => {
    await tool(martin.secret, "permission", { rule: "Bash(rm -rf build)", why: "a clean build", for: SEAT });
    const card = (await cards()).find((one) => one.rule === "Bash(rm -rf build)");
    const from = heardIn(martin.log).length;
    await page("POST", `/sessions/${LEADER}/permission`, { id: card.id, decision: "deny" });
    assert.ok(await waitFor(() => (heardIn(martin.log).length > from ? true : null)));
    assert.match(heardIn(martin.log).at(-1), /decision="deny" who="Martin" for="Rita"/);
    assert.deepEqual(store()[SEAT], [OTHER_RULE]);
  });

  // Two Workers blocked on the same call are two cards, one for each, and a rule asked for one
  // seat does not hold back the instance-wide ask of the same rule.
  it("asks the same rule for two seats and for the instance, each on a card of its own, and once each", async () => {
    const rule = "Bash(ninja:*)";
    hire(instance, "Iris");
    const forRita = await tool(martin.secret, "permission", { rule, why: "the build", for: SEAT });
    assert.equal(forRita.refused, false, forRita.text);
    const again = await tool(martin.secret, "permission", { rule, why: "the build", for: SEAT });
    assert.equal(again.refused, true, "the same rule for the same seat was asked twice");
    const forIris = await tool(martin.secret, "permission", { rule, why: "the build", for: "Iris" });
    assert.equal(forIris.refused, false, forIris.text);
    const forAll = await tool(martin.secret, "permission", { rule, why: "the build" });
    assert.equal(forAll.refused, false, forAll.text);
    const asked = (await cards()).filter((one) => one.rule === rule);
    assert.deepEqual(asked.map((one) => one.for ?? null), [SEAT, "Iris", null]);
    for (const card of asked) {
      await page("POST", `/sessions/${LEADER}/permission`, { id: card.id, decision: "deny" });
    }
  });

  // Claude Code reads deny before ask and ask before allow, so a rule the instance denies or asks
  // about stays denied or asked for a seat whatever the seat is allowed: it is not offered as if
  // Allow would let the call through.
  it("refuses a rule for a seat that the instance's deny or ask list holds, and says which wins", async () => {
    for (const [rule, list] of [["Bash(meson:*)", "deny"], ["Bash(scons:*)", "ask"]]) {
      await tool(martin.secret, "permission", { rule, why: "the build" });
      const card = (await cards()).find((one) => one.rule === rule && one.for === undefined);
      await page("POST", `/sessions/${LEADER}/permission`, { id: card.id, decision: list });
      const forRita = await tool(martin.secret, "permission", { rule, why: "the build", for: SEAT });
      assert.equal(forRita.refused, true, `${rule} in the ${list} list was asked for ${SEAT}`);
      assert.match(forRita.text, new RegExp(`instance's ${list} list`));
      assert.match(forRita.text, new RegExp(`${list} wins`));
    }
  });

  // A card asked for the seat and not yet pressed goes with the desk: pressed later, it would
  // write the rule for the name just freed, and the next Worker given that name would start with it.
  it("drops the seat's rules, and the cards asked for it, when its desk is retired", async () => {
    const rule = "Bash(cmake --install build)";
    await tool(martin.secret, "permission", { rule, why: "the install", for: SEAT });
    const card = (await cards()).find((one) => one.rule === rule);
    await endSeat(SEAT, 500);
    const retired = await tool(martin.secret, "retire", { name: SEAT });
    assert.equal(retired.refused, false, retired.text);
    assert.ok(retired.text.includes(rule), `the Leader was not told the card went: ${retired.text}`);
    assert.equal((await cards()).find((one) => one.id === card.id), undefined, "the card is still on the panel");
    const pressed = await page("POST", `/sessions/${LEADER}/permission`, { id: card.id, decision: "allow" });
    assert.equal(pressed.status, 409, pressed.body);
    assert.equal(store()[SEAT], undefined);
    assert.match(ledger().at(-1), /^- `Bash\(ctest --test-dir build\)` \(removed for Rita\) — /);
  });
});
