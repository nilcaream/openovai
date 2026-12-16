// The peer API of one instance: a second listener, off by default, speaking HTTPS with mutual TLS
// 1.3 only, and what stands behind it — the pairing window, the table of paired clients and
// dialled ovais, what waits each way, and the limits.
//
// It is a library: it imports nothing but node: builtins and its siblings, and the program that runs
// it (ovai, through lib/chat/peers.mjs, or any other) hands it `hooks` — where a message goes, how a
// person says yes to a pairing, what the program is told, as codes and data it words itself. The
// public surface and the hooks are described in lib/peer/index.mjs. That keeps the one rule this module
// lives by checkable in one file: every entry point goes through `guard`, every socket, request
// and response gets an `error` listener the moment it is made, and nothing is left unawaited, so
// one bad byte from the network never ends the process the page runs in.
//
// Every request is decided against the table as it is now, not as it was when its connection
// opened: a block, a removal, a renewal, an expiry and a window's end each destroy the sockets they
// concern at once, and a socket kept open from before is checked again at its next request.

import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import tls from "node:tls";

import * as client from "./client.mjs";
import * as network from "./network.mjs";
import { HEX64, NAME, TOKEN, commitmentOf, digitsOf, exactly, ID, newToken, nonce as newNonce, same, textProblem, tokenHash } from "./pairing.mjs";
import * as store from "./store.mjs";
import { derOf, fingerprint } from "./x509.mjs";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
// How long trouble with a peer lasts before it is said, by default: `quiet` overrides it.
export const QUIET = 5 * MINUTE;
const DAY = 24 * HOUR;

// Instance-wide constants: configuration, never part of the API.
export const LIMITS = Object.freeze({
  openInAll: 64,
  openPerAddress: 8,
  openPerEntry: 2,
  newPerAddressPerMinute: 60,
  newInAllPerMinute: 600,
  handshakeTimeout: 3_000,
  headersTimeout: 10_000,
  requestTimeout: 10_000,
  unauthorisedPerMinute: 10,
  perTurn: 10,
  perTurnBytes: 65_536,
  answerBytes: 524_288,
  window: 120_000,
  pressKept: 30_000,
  opensPerHour: 3,
  longestWait: 30,
  pairingBody: 1_024,
  warnAhead: 30 * DAY,
});

const STATES = Object.freeze(["delivered", "waiting"]);

// Every fault the guard catches is told once: where, and the error's own message cut short. Never
// a body, never a value from a request.
function faultMessage(error) {
  return String(error?.message ?? error).replace(/\s+/g, " ").slice(0, 160);
}

const nothing = () => {};

// The hooks a program hands in, each one it leaves out filled with what a program that never
// starts a reader and says nothing would do. `deliver` is the one every program writes; `confirm`
// is the one a program that pairs writes.
function hooksOf(given = {}) {
  const known = ["deliver", "ready", "starts", "confirm", "dismiss", "notice", "message", "secrets", "log"];
  const unknown = Object.keys(given).filter((key) => !known.includes(key));
  if (unknown.length > 0) throw new TypeError(`unknown peer hooks: ${unknown.join(", ")}`);
  if (typeof given.deliver !== "function") throw new TypeError("the peer hooks need deliver");
  return {
    deliver: given.deliver,
    ready: given.ready ?? (() => true),
    starts: given.starts ?? (() => false),
    confirm: given.confirm ?? null,
    dismiss: given.dismiss ?? nothing,
    notice: given.notice ?? nothing,
    message: given.message ?? nothing,
    secrets: given.secrets ?? (() => []),
    log: given.log ?? nothing,
  };
}

export function createPeers({ root, name: own, wakes = ["no"], nameProblem = () => null, hooks: given, clock = Date.now, ports = store.PORTS, limits = LIMITS, networkOf = network.networkOf, quiet = () => QUIET }) {
  if (typeof own !== "string" || !NAME.test(own)) throw new TypeError("name is 1-32 characters of a-z, 0-9 and -, starting with a letter or digit");
  store.checkWakes(wakes);
  const hooks = hooksOf(given);

  // ------------------------------------------------------------------------------- the guard

  // One wrapper for every entry point: a synchronous throw and a rejection of what it calls are
  // caught, logged, told as a "fault" notice, and `fallback` runs — what a fault means at that point, so a
  // fault never turns a check into a skipped one.
  function guard(where, fn, fallback = () => {}) {
    return (...args) => {
      const caught = (error) => {
        try {
          hooks.log(`peer fault at ${where}: ${error?.stack ?? error}`);
          hooks.notice("fault", { where, message: faultMessage(error) });
        } catch {
          // Saying it failed too; the fallback still runs.
        }
        try {
          fallback(error, ...args);
        } catch {
          // A fallback that throws is not a second fault to chase.
        }
        return undefined;
      };
      try {
        const result = fn(...args);
        return result !== null && typeof result?.then === "function" ? result.catch(caught) : result;
      } catch (error) {
        return caught(error);
      }
    };
  }

  const destroy = (socket) => {
    try {
      socket?.destroy();
    } catch {
      // Gone already.
    }
  };

  // ------------------------------------------------------------------------------- the table

  let table = store.emptyTable();
  let stamp = "missing";
  let self = null; // { key, cert, der, fS, notAfter }

  function entries() {
    return Object.entries(table.peers);
  }

  function byFingerprint(fp) {
    if (fp === null) return null;
    for (const [name, entry] of entries()) {
      if (entry.cert === `sha256:${fp}`) return { name, entry, fp };
    }
    return null;
  }

  const fpOfEntry = (entry) => entry.cert.slice("sha256:".length);

  // The file looked at: a stat, and only when it moved, a read. What it says beyond a narrowing is
  // written back at once and said. Before every request and answer, on the tick, and before every
  // write.
  function look() {
    const now = store.stampOf(root);
    if (now === stamp) return;
    const disk = store.readTable(root, wakes);
    const found = store.narrow(table, disk.table, disk.raw, wakes);
    const before = table;
    table = found.table;
    stamp = disk.stamp;
    for (const [name, entry] of Object.entries(before.peers)) {
      const after = table.peers[name];
      if (after === undefined) {
        ended(fpOfEntry(entry), "removed");
        dialled.stop(name);
        store.forget(root, fpOfEntry(entry));
      } else if (after.blocked && !entry.blocked) {
        ended(fpOfEntry(entry), "blocked");
        dialled.stop(name);
        dropQueues(fpOfEntry(entry));
      }
    }
    if (before.listen !== undefined && table.listen === undefined) {
      closeListener();
    }
    if (found.undone.length > 0) writeBack();
    if (found.taken.length > 0 || found.undone.length > 0) {
      hooks.notice("table-changed", { taken: found.taken, undone: found.undone });
    }
  }

  function writeBack() {
    for (let tries = 0; tries < 5; tries += 1) {
      const written = store.writeTable(root, table, store.stampOf(root));
      if (written !== null) {
        stamp = written;
        return;
      }
    }
    throw new Error(`${store.PEERS_FILE} kept changing while it was written`);
  }

  // A change of the server's own: the file looked at first, so a terminal's block not yet read is
  // never undone by it; then written over the stamp it was read at, or read again and done again.
  function commit(change) {
    for (let tries = 0; tries < 5; tries += 1) {
      look();
      const next = structuredClone(table);
      change(next);
      const written = store.writeTable(root, next, stamp);
      if (written !== null) {
        table = next;
        stamp = written;
        return;
      }
    }
    throw new Error(`${store.PEERS_FILE} kept changing while it was written`);
  }

  // ------------------------------------------------------------------------------- sockets

  const sockets = new Map(); // fingerprint -> Set of admitted TLS sockets
  const pairingSockets = new Set();
  const waiters = new Map(); // fingerprint -> Set of held GETs { answer, timer }

  function track(fp, socket) {
    if (!sockets.has(fp)) sockets.set(fp, new Set());
    sockets.get(fp).add(socket);
    socket.once("close", () => {
      sockets.get(fp)?.delete(socket);
      clearTimeout(socket.deadline);
    });
  }

  // Everything open for one certificate ends now: its sockets, and so its held GETs.
  function ended(fp) {
    for (const socket of sockets.get(fp) ?? []) destroy(socket);
    for (const held of waiters.get(fp) ?? []) clearTimeout(held.timer);
    waiters.delete(fp);
  }

  // What waits each way for one entry, dropped: { in, out } counted first.
  function dropQueues(fp) {
    const waitingIn = store.readLines(store.waitingFile(root, fp)).length;
    const waitingOut = store.readLines(store.outboxFile(root, fp)).length;
    fs.rmSync(store.waitingFile(root, fp), { force: true });
    fs.rmSync(store.outboxFile(root, fp), { force: true });
    return { in: waitingIn, out: waitingOut };
  }

  // ------------------------------------------------------------------------------- answers

  function json(response, status, body, headers = {}) {
    if (response.headersSent || response.destroyed) return;
    const text = `${JSON.stringify(body)}\n`;
    response.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text), ...headers });
    response.end(text);
  }

  const fail = (response, status, sentence, headers) => json(response, status, { error: sentence }, headers);

  // A body read with a hard stop in bytes, counted as read: over it, null and the socket ends.
  function readBody(request, most) {
    return new Promise((resolve) => {
      const chunks = [];
      let size = 0;
      let done = false;
      const finish = (value) => {
        if (!done) {
          done = true;
          resolve(value);
        }
      };
      request.on("data", (chunk) => {
        size += chunk.length;
        if (size > most) {
          finish(null);
          destroy(request.socket);
          return;
        }
        chunks.push(chunk);
      });
      request.on("end", () => finish(Buffer.concat(chunks)));
      request.on("error", () => finish(null));
      request.on("close", () => finish(null));
    });
  }

  function parsed(buffer) {
    if (buffer === null) return undefined;
    const text = buffer.toString("utf8");
    if (text.trim() === "") return {};
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  }

  // --------------------------------------------------------------------------- counting

  // Times in the last span, per key: what a rate is counted from.
  function recent(list, span, now) {
    while (list.length > 0 && list[0].at <= now - span) list.shift();
    return list;
  }

  const inbound = new Map(); // fingerprint -> [{ at, bytes }]
  const outbound = new Map(); // name -> [{ at, bytes }]
  const unauthorised = new Map(); // fingerprint -> [{ at }]
  const lockedUntil = new Map(); // fingerprint -> ms

  // Seconds until a rate frees, or 0 when this one fits: per minute, per hour, bytes per hour.
  function overRate(list, limit, bytes, now, { perMinute = null } = {}) {
    recent(list, HOUR, now);
    if (perMinute !== null) {
      const minute = list.filter((one) => one.at > now - MINUTE);
      if (minute.length >= perMinute) return Math.ceil((minute[0].at + MINUTE - now) / 1000);
    }
    if (list.length >= limit.perHour) return Math.ceil((list[0].at + HOUR - now) / 1000);
    const used = list.reduce((sum, one) => sum + one.bytes, 0);
    if (used + bytes > limit.bytesPerHour) {
      let freed = 0;
      for (const one of list) {
        freed += one.bytes;
        if (used - freed + bytes <= limit.bytesPerHour) return Math.max(1, Math.ceil((one.at + HOUR - now) / 1000));
      }
      return 3600;
    }
    return 0;
  }

  // --------------------------------------------------------------------------- the window

  let window = null;
  const opened = []; // { at } of every window and dial-out, for the 3 an hour

  function opensLeft(now) {
    recent(opened, HOUR, now);
    return opened.length < limits.opensPerHour ? 0 : Math.ceil((opened[0].at + HOUR - now) / 1000);
  }

  function closeWindow(why) {
    if (window === null) return;
    const closing = window;
    window = null;
    clearTimeout(closing.timer);
    if (closing.card !== null) hooks.dismiss(closing.card);
    if (closing.confirm !== null) {
      const held = closing.confirm;
      closing.confirm = null;
      fail(held, 403, "Not paired.");
    }
    for (const socket of pairingSockets) {
      // A held answer goes out before its socket ends.
      socket.end();
      setTimeout(() => destroy(socket), 1_000).unref();
    }
    pairingSockets.clear();
    if (why !== "paired") {
      hooks.notice("not-paired", { as: closing.as, why });
    }
  }

  function armWindow(ms) {
    clearTimeout(window.timer);
    window.timer = setTimeout(
      guard("the pairing window's end", () => closeWindow(window?.pressed ? "the client's confirm did not come within 30 seconds of Pair" : "the window ended with no Pair")),
      ms,
    );
    window.timer.unref();
  }

  function windowAdmits(fp, address) {
    if (window === null || clock() >= window.until) return false;
    if (address !== window.from) return false;
    return window.bound === null || window.bound === fp;
  }

  // The token handed over to the certificate the window was bound to, and the entry written first,
  // so a token is never given for an entry that is not there.
  function handOver(response) {
    const attempt = window.attempt;
    const token = newToken();
    const now = clock();
    const renewal = table.peers[window.as];
    commit((next) => {
      const kept = next.peers[window.as];
      next.peers[window.as] = {
        cert: `sha256:${attempt.fC}`,
        token: tokenHash(token),
        claimed: attempt.name,
        paired: new Date(now).toISOString(),
        until: store.untilOf(attempt.notAfter, now),
        wake: kept?.wake ?? wakes[0],
        in: kept?.in ?? { ...store.DEFAULT_IN },
        out: kept?.out ?? { ...store.DEFAULT_OUT },
        blocked: kept?.blocked ?? false,
      };
    });
    if (renewal !== undefined && fpOfEntry(renewal) !== attempt.fC) {
      ended(fpOfEntry(renewal));
      store.carry(root, fpOfEntry(renewal), attempt.fC);
    }
    const as = window.as;
    response.once("finish", guard("pairing, after confirm", () => {
      closeWindow("paired");
      hooks.notice("paired", { as });
    }));
    json(response, 200, { token });
  }

  // A router is handed its sockets and never listens, and Node checks headersTimeout and
  // requestTimeout only for a server that listens. So each admitted socket has a deadline of its
  // own: a whole request, headers and body, within requestTimeout of the socket's admission or of
  // the end of the answer before, or the socket ends. A byte every few seconds does not move it.
  function armDeadline(socket) {
    clearTimeout(socket.deadline);
    socket.deadline = setTimeout(guard("a request's deadline", () => destroy(socket)), limits.requestTimeout);
    socket.deadline.unref();
  }

  function requestRead(request, response) {
    const socket = request.socket;
    request.once("end", () => clearTimeout(socket.deadline));
    response.once("finish", () => {
      if (!socket.destroyed) armDeadline(socket);
    });
  }

  const ROUTER = { headersTimeout: limits.headersTimeout, requestTimeout: limits.requestTimeout };
  const pairingRouter = http.createServer(ROUTER);
  pairingRouter.on(
    "request",
    guard(
      "a pairing request",
      async (request, response) => {
        request.on("error", () => {});
        response.on("error", () => {});
        requestRead(request, response);
        const socket = request.socket;
        const fp = socket.peerFingerprint ?? null;
        // Decided again at every request: a socket kept from before is no exception.
        if (!windowAdmits(fp, socket.remoteAddress) || byFingerprint(fp) !== null) {
          destroy(socket);
          return;
        }
        const body = parsed(await readBody(request, limits.pairingBody));
        if (window === null || !windowAdmits(fp, socket.remoteAddress)) {
          destroy(socket);
          return;
        }
        if (request.method !== "POST" || !["/v1/pairing/start", "/v1/pairing/reveal", "/v1/pairing/confirm"].includes(request.url)) {
          fail(response, 404, "No such route.");
          return;
        }
        if (body === undefined) {
          fail(response, 400, "The body is not JSON.");
          return;
        }
        if (request.url === "/v1/pairing/start") {
          if (window.bound !== null) {
            fail(response, 409, "This pairing window has had its start.");
            return;
          }
          if (!exactly(body, { name: (v) => typeof v === "string" && NAME.test(v), commitment: (v) => typeof v === "string" && HEX64.test(v) })) {
            fail(response, 400, "start takes exactly a name (1-32 of a-z, 0-9, -) and a commitment (64 lowercase hex digits).");
            return;
          }
          window.bound = fp;
          for (const other of pairingSockets) {
            if (other.peerFingerprint !== fp) destroy(other);
          }
          window.attempt = { fC: fp, name: body.name, commitment: body.commitment, nS: newNonce(), step: "started", notAfter: socket.peerNotAfter };
          json(response, 200, { name: own, nonce: window.attempt.nS });
          return;
        }
        const attempt = window.attempt;
        if (request.url === "/v1/pairing/reveal") {
          if (attempt?.step !== "started") {
            fail(response, 409, "That pairing call is out of order.");
            return;
          }
          if (!exactly(body, { nonce: (v) => typeof v === "string" && HEX64.test(v) })) {
            fail(response, 400, "reveal takes exactly a nonce (64 lowercase hex digits).");
            return;
          }
          if (!same(commitmentOf(attempt.fC, self.fS, body.nonce), attempt.commitment)) {
            response.once("finish", guard("pairing, after a mismatch", () => closeWindow("the client's nonce did not match its commitment")));
            fail(response, 409, "The nonce does not match the commitment.");
            return;
          }
          attempt.nC = body.nonce;
          attempt.step = "revealed";
          const renewal = table.peers[window.as];
          window.card = hooks.confirm({
            id: window.id,
            side: "listening",
            as: window.as,
            claimed: attempt.name,
            address: window.from,
            digits: digitsOf({ fC: attempt.fC, fS: self.fS, nC: attempt.nC, nS: attempt.nS, nameC: attempt.name, nameS: own }),
            ...(renewal === undefined ? {} : { renewal: { paired: renewal.paired.slice(0, 10), wake: renewal.wake, blocked: renewal.blocked } }),
          });
          json(response, 200, {});
          return;
        }
        // confirm
        if (attempt?.step !== "revealed" || window.confirm !== null) {
          fail(response, 409, "That pairing call is out of order.");
          return;
        }
        if (!(typeof body === "object" && body !== null && !Array.isArray(body) && Object.keys(body).length === 0)) {
          fail(response, 400, "confirm takes no body.");
          return;
        }
        if (window.pressed) {
          handOver(response);
          return;
        }
        window.confirm = response;
        response.once("close", () => {
          if (window?.confirm === response) window.confirm = null;
        });
      },
      // A fault in a pairing call ends the window with nothing stored.
      (error, request) => {
        destroy(request?.socket);
        closeWindow("a fault in the pairing code");
      },
    ),
  );

  // ------------------------------------------------------------------------------- the API

  function sentenceFor(entry) {
    if (entry.blocked) return "This client is blocked.";
    return "This pairing has ended.";
  }

  function active(entry, now = clock()) {
    return !entry.blocked && Date.parse(entry.until) > now;
  }

  const apiRouter = http.createServer(ROUTER);
  apiRouter.on(
    "request",
    guard("an API request", async (request, response) => {
      request.on("error", () => {});
      response.on("error", () => {});
      requestRead(request, response);
      // A body nobody reads is still read to its end, so the deadline sees the request finish.
      if (request.method !== "POST") request.resume();
      const socket = request.socket;
      look();
      const found = byFingerprint(socket.peerFingerprint ?? null);
      if (found === null || found.entry.token === undefined) {
        destroy(socket);
        return;
      }
      const { name, entry, fp } = found;
      const now = clock();
      if (!active(entry, now)) {
        fail(response, 403, sentenceFor(entry));
        return;
      }
      if ((lockedUntil.get(fp) ?? 0) > now) {
        fail(response, 429, "Too many unauthorised calls.", { "retry-after": String(Math.ceil((lockedUntil.get(fp) - now) / 1000)) });
        return;
      }
      const presented = /^Bearer ([A-Za-z0-9_-]{1,64})$/.exec(request.headers.authorization ?? "")?.[1] ?? "";
      if (!same(tokenHash(presented), entry.token)) {
        if (!unauthorised.has(fp)) unauthorised.set(fp, []);
        const list = recent(unauthorised.get(fp), MINUTE, now);
        list.push({ at: now });
        if (list.length >= limits.unauthorisedPerMinute) {
          lockedUntil.set(fp, now + MINUTE);
          unauthorised.set(fp, []);
        }
        fail(response, 401, "Not authorised.");
        return;
      }
      const url = new URL(request.url, "https://ovai");
      if (url.pathname === "/v1/messages" && request.method === "POST") {
        await received(name, entry, fp, request, response);
        return;
      }
      if (url.pathname === "/v1/messages" && request.method === "GET") {
        collect(name, entry, fp, url, request, response);
        return;
      }
      fail(response, 404, "No such route.");
    }, (error, request) => destroy(request?.socket)),
  );

  // A text from a peer, held to what any text that may reach a session is held to, and to the
  // entry's own limits. Answers the error to give, or null.
  function inboundProblem(entry, fp, text, now) {
    const problem = textProblem(text);
    if (problem !== null) return { status: 400, sentence: `The ${problem}.` };
    const bytes = Buffer.byteLength(text, "utf8");
    if (bytes > Math.min(entry.in.bytes, store.LONGEST_TEXT)) return { status: 413, sentence: "The text is over this client's size limit." };
    if (!inbound.has(fp)) inbound.set(fp, []);
    const wait = overRate(inbound.get(fp), entry.in, bytes, now, { perMinute: entry.in.perMinute });
    if (wait > 0) return { status: 429, sentence: "Over this client's rate limit.", retry: wait };
    return null;
  }

  function waitingRoom(entry, fp, bytes) {
    const queued = store.readLines(store.waitingFile(root, fp));
    const used = queued.reduce((sum, one) => sum + Buffer.byteLength(one.text, "utf8"), 0);
    return queued.length < entry.in.waiting && used + bytes <= entry.in.waitingBytes;
  }

  // One text into this instance, whoever brought it (a client's POST, or the collector from an
  // ovai this instance dials): the program's reader has it now, or it waits on disk. Answers the state, or
  // { status, sentence, retry } when it is refused.
  function arrive(name, entry, fp, text, now) {
    const problem = inboundProblem(entry, fp, text, now);
    if (problem !== null) return problem;
    const bytes = Buffer.byteLength(text, "utf8");
    const queued = store.readLines(store.waitingFile(root, fp)).length > 0;
    const takes = !queued && hooks.ready();
    if (!takes && !waitingRoom(entry, fp, bytes)) {
      return { status: 429, sentence: "Too many messages wait here.", retry: 60 };
    }
    inbound.get(fp).push({ at: now, bytes });
    hooks.message({ direction: "in", name, text });
    if (takes) {
      const state = hooks.deliver(name, text);
      if (state !== "no") return { state };
    }
    const one = { id: crypto.randomUUID(), text, at: new Date(now).toISOString() };
    store.appendLine(store.waitingFile(root, fp), one);
    // A wake that starts the program's reader: the message is on disk first and leaves it only once
    // the reader has it, so a start the program holds back still survives a restart.
    if (!takes && !queued && hooks.starts(entry.wake) && inFlight.size === 0) {
      return { state: offerWaiting(name, entry, fp, one) === "delivered" ? "delivered" : "waiting" };
    }
    return { state: "waiting" };
  }

  async function received(name, entry, fp, request, response) {
    const buffer = await readBody(request, Math.min(entry.in.bytes, store.LONGEST_TEXT) * 6 + 256);
    if (buffer === null) return;
    const body = parsed(buffer);
    look();
    const now = clock();
    const current = table.peers[name];
    if (current === undefined || current.cert !== entry.cert) {
      destroy(request.socket);
      return;
    }
    if (!active(current, now)) {
      fail(response, 403, sentenceFor(current));
      return;
    }
    if (body === undefined || !exactly(body, { text: (v) => typeof v === "string" })) {
      fail(response, 400, 'The body must be exactly {"text": "..."}.');
      return;
    }
    const outcome = arrive(name, current, fp, body.text, now);
    if (outcome.status !== undefined) {
      fail(response, outcome.status, outcome.sentence, outcome.retry === undefined ? {} : { "retry-after": String(outcome.retry) });
      return;
    }
    const id = store.nextId(root, fp, "in");
    json(response, 202, { id, state: outcome.state });
  }

  // What waits for a client, oldest first, up to the size an answer stops adding at.
  function outboxAnswer(fp) {
    const queued = store.readLines(store.outboxFile(root, fp));
    const messages = [];
    let size = 0;
    for (const one of queued) {
      const cost = Buffer.byteLength(JSON.stringify(one), "utf8");
      if (messages.length > 0 && size + cost > limits.answerBytes) break;
      messages.push({ id: one.id, text: one.text, at: one.at });
      size += cost;
    }
    return messages;
  }

  function collect(name, entry, fp, url, request, response) {
    const keys = [...url.searchParams.keys()];
    const after = url.searchParams.get("after");
    const waitText = url.searchParams.get("wait");
    if (keys.some((key) => key !== "after" && key !== "wait") || new Set(keys).size !== keys.length) {
      fail(response, 400, "GET /v1/messages takes after and wait, nothing else.");
      return;
    }
    if (waitText !== null && !(/^[0-9]{1,2}$/.test(waitText) && Number(waitText) <= limits.longestWait)) {
      fail(response, 400, `wait is a whole number of seconds, 0 to ${limits.longestWait}.`);
      return;
    }
    if (after !== null) {
      if (!ID.test(after) || BigInt(after) > BigInt(store.idsOf(root, fp).out)) {
        fail(response, 400, "after names an id that was never given.");
        return;
      }
      const queued = store.readLines(store.outboxFile(root, fp));
      const kept = queued.filter((one) => BigInt(one.id) > BigInt(after));
      if (kept.length !== queued.length) store.writeLines(store.outboxFile(root, fp), kept);
    }
    const messages = outboxAnswer(fp);
    const wait = waitText === null ? 0 : Number(waitText);
    if (messages.length > 0 || wait === 0) {
      json(response, 200, { messages });
      return;
    }
    if (!waiters.has(fp)) waiters.set(fp, new Set());
    const held = {
      answer: () => {
        clearTimeout(held.timer);
        waiters.get(fp)?.delete(held);
        look();
        const current = table.peers[name];
        if (current === undefined || current.cert !== entry.cert || !active(current)) {
          destroy(request.socket);
          return;
        }
        json(response, 200, { messages: outboxAnswer(fp) });
      },
      timer: null,
    };
    held.timer = setTimeout(guard("a held GET's end", held.answer, () => destroy(request.socket)), wait * 1000);
    held.timer.unref();
    waiters.get(fp).add(held);
    response.once("close", () => {
      clearTimeout(held.timer);
      waiters.get(fp)?.delete(held);
    });
  }

  for (const router of [pairingRouter, apiRouter]) {
    router.on("clientError", (error, socket) => destroy(socket));
  }

  // ----------------------------------------------------------------------------- the listener

  let listener = null;
  const openBy = new Map(); // address -> count
  let openInAll = 0;
  const newBy = new Map(); // address -> [{ at }]
  const newInAll = [];

  function makeListener() {
    const server = tls.createServer({
      key: self.key,
      cert: self.cert,
      minVersion: "TLSv1.3",
      requestCert: true,
      rejectUnauthorized: false,
      handshakeTimeout: limits.handshakeTimeout,
      secureOptions: crypto.constants.SSL_OP_NO_TICKET,
    });
    // Counted at TCP accept, before any TLS work: over a cap the socket is dropped unread.
    server.on(
      "connection",
      guard(
        "a new connection",
        (raw) => {
          raw.on("error", () => {});
          const address = raw.remoteAddress ?? "";
          const now = clock();
          if (!newBy.has(address)) newBy.set(address, []);
          const mine = recent(newBy.get(address), MINUTE, now);
          recent(newInAll, MINUTE, now);
          if (
            openInAll >= limits.openInAll ||
            (openBy.get(address) ?? 0) >= limits.openPerAddress ||
            mine.length >= limits.newPerAddressPerMinute ||
            newInAll.length >= limits.newInAllPerMinute
          ) {
            destroy(raw);
            return;
          }
          mine.push({ at: now });
          newInAll.push({ at: now });
          openInAll += 1;
          openBy.set(address, (openBy.get(address) ?? 0) + 1);
          raw.once("close", () => {
            openInAll -= 1;
            const left = (openBy.get(address) ?? 1) - 1;
            if (left <= 0) openBy.delete(address);
            else openBy.set(address, left);
            if (mine.length === 0) newBy.delete(address);
          });
        },
        (error, raw) => destroy(raw),
      ),
    );
    // Decided right after the handshake, before any HTTP byte is read.
    server.on(
      "secureConnection",
      guard("a handshake", (socket) => {
        socket.on("error", () => {});
        const peer = socket.getPeerCertificate();
        const raw = peer?.raw;
        const fp = raw === undefined ? null : fingerprint(raw);
        socket.peerFingerprint = fp;
        socket.peerNotAfter = peer?.valid_to === undefined ? null : new Date(peer.valid_to).toISOString();
        if (fp === null) {
          destroy(socket);
          return;
        }
        look();
        const found = byFingerprint(fp);
        if (found !== null) {
          // A dial entry is an ovai we are the client of: it never comes in.
          if (found.entry.token === undefined || (sockets.get(fp)?.size ?? 0) >= limits.openPerEntry) {
            destroy(socket);
            return;
          }
          track(fp, socket);
          armDeadline(socket);
          apiRouter.emit("connection", socket);
          return;
        }
        if (windowAdmits(fp, socket.remoteAddress)) {
          if ([...pairingSockets].some((other) => other.peerFingerprint === fp && window.bound === fp)) {
            destroy(socket);
            return;
          }
          pairingSockets.add(socket);
          socket.once("close", () => {
            pairingSockets.delete(socket);
            clearTimeout(socket.deadline);
          });
          armDeadline(socket);
          pairingRouter.emit("connection", socket);
          return;
        }
        destroy(socket);
      }, (error, socket) => destroy(socket)),
    );
    server.on("tlsClientError", guard("a failed handshake", (error, socket) => destroy(socket)));
    server.on("error", guard("the listener", (error) => hooks.log(`peer listener error: ${error?.code ?? error}`)));
    return server;
  }

  function bind(address, port) {
    return new Promise((resolve) => {
      const server = makeListener();
      const failed = (error) => {
        server.close();
        resolve({ error });
      };
      server.once("error", failed);
      server.listen({ host: address, port, exclusive: true }, () => {
        server.off("error", failed);
        resolve({ server });
      });
    });
  }

  function closeListener() {
    if (listener === null) return;
    const closing = listener;
    listener = null;
    closing.close();
    closeWindow("the listener turned off");
    for (const fp of sockets.keys()) ended(fp);
  }

  // Where the listener is, or null.
  function where() {
    if (listener === null) return null;
    const { address, port } = listener.address();
    return { address, port };
  }

  // ------------------------------------------------------------------------------- outbound

  // Every secret this instance holds that a text must not carry out, with what it is called.
  function secretsHeld() {
    const held = [];
    for (const one of hooks.secrets()) held.push(one);
    if (self === null) return held.filter((one) => typeof one.value === "string" && one.value.length >= 16);
    const keyText = self.key.trim();
    const der = crypto.createPrivateKey(self.key).export({ type: "pkcs8", format: "der" });
    const seed = der.subarray(der.length - 32);
    held.push({ kind: "this instance's private key", value: keyText });
    held.push({ kind: "this instance's private key", value: der.toString("base64") });
    for (const form of [seed.toString("hex"), seed.toString("base64"), seed.toString("base64url"), seed.toString("base64").replace(/=+$/, "")]) {
      held.push({ kind: "this instance's private key", value: form });
    }
    for (const [, entry] of entries()) {
      if (entry.dial !== undefined) {
        const token = store.readText(store.tokenFile(root, fpOfEntry(entry)));
        if (token) held.push({ kind: "a peer token", value: token });
      }
    }
    return held.filter((one) => typeof one.value === "string" && one.value.length >= 16);
  }

  function secretIn(text) {
    const lower = text.toLowerCase();
    for (const { kind, value } of secretsHeld()) {
      if (text.includes(value) || (/^[0-9a-f]+$/.test(value) && lower.includes(value))) return kind;
    }
    return null;
  }

  // The program's send: refused for a limit or a secret, said why in the library's words; queued
  // for a client to collect, or posted to an ovai this instance dials. A message hook either way.
  async function send(to, text) {
    look();
    const entry = typeof to === "string" ? table.peers[to] : undefined;
    const refuse = (why) => {
      if (entry !== undefined) hooks.message({ direction: "out", name: to, text, outcome: "refused", why });
      return { refused: why };
    };
    if (entry === undefined) return { refused: `no peer is called ${to} here` };
    const now = clock();
    if (entry.blocked) return refuse(`${to} is blocked`);
    if (Date.parse(entry.until) <= now) return refuse(`the pairing with ${to} has ended; pair again`);
    const problem = textProblem(text);
    if (problem !== null) return refuse(problem);
    const bytes = Buffer.byteLength(text, "utf8");
    if (bytes > Math.min(entry.out.bytes, store.LONGEST_TEXT)) return refuse(`the text is ${bytes} bytes, over the ${entry.out.bytes} this instance sends ${to}`);
    if (!outbound.has(to)) outbound.set(to, []);
    const wait = overRate(outbound.get(to), entry.out, bytes, now);
    if (wait > 0) return refuse(`over what this instance sends ${to} in an hour; try again in ${wait} s`);
    const secret = secretIn(text);
    if (secret !== null) return refuse(`the text holds ${secret}; nothing was sent`);
    const fp = fpOfEntry(entry);
    if (entry.token !== undefined) {
      const queued = store.readLines(store.outboxFile(root, fp));
      if (queued.length >= entry.out.waiting) return refuse(`${queued.length} messages already wait for ${to} to collect`);
      outbound.get(to).push({ at: now, bytes });
      const id = store.nextId(root, fp, "out");
      store.appendLine(store.outboxFile(root, fp), { id, text, at: new Date(now).toISOString() });
      hooks.message({ direction: "out", name: to, text, outcome: "sent" });
      for (const held of [...(waiters.get(fp) ?? [])]) held.answer();
      return { queued: { to, id } };
    }
    outbound.get(to).push({ at: now, bytes });
    return dialled.send(to, entry, text);
  }

  // --------------------------------------------------------------- an ovai this instance dials

  const isId = (value) => typeof value === "string" && ID.test(value);
  const isAt = (value) => typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(value) && !Number.isNaN(Date.parse(value));
  const isState = (value) => STATES.includes(value);
  const isError = (value) => exactly(value, { error: (v) => typeof v === "string" });

  function dialCall(entry, options) {
    return client.request({ address: entry.dial.address, port: entry.dial.port, identity: self, pin: fpOfEntry(entry), ...options });
  }

  const collectors = new Map(); // name -> { stopped, timer, pause, failures: [{ at }], trouble, held }

  const dialled = {
    // A POST to the other ovai: its state, or ovai's own sentence for what went wrong.
    async send(to, entry, text) {
      const fp = fpOfEntry(entry);
      const token = store.readText(store.tokenFile(root, fp));
      const sent = (outcome, why) => hooks.message({ direction: "out", name: to, text, outcome, ...(why === undefined ? {} : { why }) });
      if (!token) {
        sent("not sent", "this instance holds no token for it");
        return { refused: `this instance holds no token for ${to}; pair again` };
      }
      ensureSelf();
      const answer = await dialCall(entry, { method: "POST", path: "/v1/messages", body: { text }, token, most: client.CLIENT_LIMITS.otherBytes, timeout: client.CLIENT_LIMITS.call });
      look();
      if (answer.error !== undefined) {
        sent("not sent", answer.error);
        return { refused: `${answer.error}; the message may not have arrived` };
      }
      if (answer.status === 202 && exactly(answer.body, { id: isId, state: isState })) {
        sent("sent");
        return { sent: { to, state: answer.body.state } };
      }
      if (answer.status >= 400 && isError(answer.body)) {
        const why = client.sentenceForStatus(answer.status, client.retryOf(answer.headers));
        sent("not sent", why);
        return { refused: why };
      }
      const why = "the other ovai's answer was not understood; the message may or may not have arrived";
      sent("not sent", why);
      return { refused: why };
    },

    start(name) {
      const entry = table.peers[name];
      if (entry?.dial === undefined || !active(entry) || self === null) return;
      if (collectors.has(name) && !collectors.get(name).stopped) return;
      const state = { stopped: false, timer: null, pause: 0, failures: [], trouble: lasting(), held: lasting(), cert: entry.cert };
      collectors.set(name, state);
      schedule(name, state, 0);
    },

    stop(name) {
      const state = collectors.get(name);
      if (state === undefined) return;
      state.stopped = true;
      clearTimeout(state.timer);
      clearTimeout(state.trouble.timer);
      clearTimeout(state.held.timer);
      state.current?.();
      collectors.delete(name);
    },

    stopAll() {
      for (const name of [...collectors.keys()]) dialled.stop(name);
    },
  };

  function schedule(name, state, ms) {
    clearTimeout(state.timer);
    state.timer = setTimeout(guard("the collector", () => collectOnce(name, state), () => backOff(name, state, "a fault in the collector")), ms);
    state.timer.unref();
  }

  const MOST_PAUSE = 5 * MINUTE;

  function backOff(name, state, why, retry = null) {
    if (state.stopped) return;
    state.pause = retry !== null ? retry * 1000 : Math.min(MOST_PAUSE, Math.max(1_000, state.pause * 2));
    if (why !== null) lasts(name, state, state.trouble, "collect-failed", { why });
    schedule(name, state, state.pause);
  }

  // Trouble with a peer — no contact, or its messages held at the other end — is said once it has
  // lasted `quiet()` milliseconds with nothing better in between, and not before: a blip that clears
  // within that time leaves no row. Said once, with what the latest attempt met and since when; and
  // once more when it clears, as `again`. The collector's retries go on whatever is said. A failure
  // is said at most six times an hour, however often contact comes and goes.
  function lasting() {
    return { since: null, said: false, timer: null, data: null };
  }

  function lasts(name, state, trouble, code, data) {
    if (state.stopped || trouble.said) return;
    const now = clock();
    trouble.since ??= now;
    trouble.data = data;
    const left = trouble.since + quiet() - now;
    if (left > 0) {
      if (trouble.timer === null) {
        trouble.timer = setTimeout(guard("a peer's trouble, said late", () => {
          trouble.timer = null;
          lasts(name, state, trouble, code, trouble.data);
        }), left);
        trouble.timer.unref();
      }
      return;
    }
    clearTimeout(trouble.timer);
    trouble.timer = null;
    if (code === "collect-failed") {
      recent(state.failures, HOUR, now);
      if (state.failures.length >= 6) return;
      state.failures.push({ at: now });
    }
    trouble.said = true;
    hooks.notice(code, { name, ...trouble.data, since: new Date(trouble.since).toISOString() });
  }

  function cleared(name, trouble, again) {
    clearTimeout(trouble.timer);
    trouble.timer = null;
    trouble.since = null;
    trouble.data = null;
    if (!trouble.said) return;
    trouble.said = false;
    hooks.notice(again, { name });
  }

  // One held GET to the other ovai, and what it answered taken as a POST to our own listener is:
  // through T8 and the entry's in limits, ids strictly increasing; over a limit nothing more is
  // taken and the rest stays at the other end; a message that fails its own checks is skipped.
  async function collectOnce(name, state) {
    if (state.stopped) return;
    look();
    const entry = table.peers[name];
    if (entry === undefined || entry.dial === undefined || entry.cert !== state.cert || !active(entry)) {
      dialled.stop(name);
      return;
    }
    const fp = fpOfEntry(entry);
    const token = store.readText(store.tokenFile(root, fp));
    const after = store.readText(store.afterFile(root, fp));
    const wait = limits.longestWait;
    const began = clock();
    const cancel = {};
    state.current = () => cancel.now?.();
    const pending = dialCall(entry, {
      cancel,
      method: "GET",
      path: `/v1/messages?${after ? `after=${after}&` : ""}wait=${wait}`,
      token: token ?? "",
      most: client.CLIENT_LIMITS.getBytes,
      timeout: wait * 1000 + client.CLIENT_LIMITS.waitExtra,
    });
    const answer = await pending;
    state.current = null;
    if (state.stopped) return;
    // The file looked at before an answer is used: a block in a terminal bites here.
    look();
    const now = table.peers[name];
    if (now === undefined || now.cert !== state.cert || !active(now)) {
      dialled.stop(name);
      return;
    }
    if (answer.error !== undefined) {
      backOff(name, state, answer.error);
      return;
    }
    if (answer.status !== 200) {
      const retry = answer.status === 429 ? client.retryOf(answer.headers) : null;
      backOff(name, state, isError(answer.body) ? client.sentenceForStatus(answer.status, retry ?? 60) : `the other ovai answered ${answer.status}`, retry);
      return;
    }
    const messages = answer.body?.messages;
    if (!exactly(answer.body, { messages: Array.isArray }) || !messages.every((one) => exactly(one, { id: isId, text: (v) => typeof v === "string", at: isAt }))) {
      backOff(name, state, "the other ovai's answer was not understood");
      return;
    }
    let last = after === null || after === "" ? 0n : BigInt(after);
    for (const one of messages) {
      if (BigInt(one.id) <= last) {
        backOff(name, state, "the other ovai repeated or went back on an id");
        return;
      }
      last = BigInt(one.id);
    }
    // An answer that reads: the other ovai is reached.
    cleared(name, state.trouble, "collect-works");
    let taken = after;
    let held = null;
    for (const one of messages) {
      const outcome = arrive(name, now, fp, one.text, clock());
      if (outcome.status === 429) {
        held = outcome;
        break;
      }
      if (outcome.status !== undefined) {
        hooks.notice("collected-refused", { name, sentence: outcome.sentence });
        inbound.get(fp)?.push({ at: clock(), bytes: Buffer.byteLength(one.text, "utf8") });
      }
      taken = one.id;
    }
    if (taken !== after && taken !== null) store.writeFilePrivate(store.afterFile(root, fp), `${taken}\n`);
    if (held !== null) {
      lasts(name, state, state.held, "collect-held", { sentence: held.sentence });
      backOff(name, state, null, held.retry ?? 60);
      return;
    }
    cleared(name, state.held, "collect-unheld");
    if (messages.length > 0) {
      state.pause = 0;
      schedule(name, state, 0);
      return;
    }
    // Nothing, and sooner than asked: an honest ovai holds the GET.
    if (clock() - began < (wait - 1) * 1000) {
      backOff(name, state, null);
      return;
    }
    state.pause = 0;
    schedule(name, state, 0);
  }

  // --------------------------------------------------------------- dialling out to pair

  let dial = null; // { id, as, address, port, card, fS, notAfter, attempt, timer }

  function onWhichNetwork(address) {
    if (net.isIP(address) === 0) return "a name, looked up each time it is dialled";
    if (address.startsWith("127.") || address === "::1") return "this machine";
    if (net.isIP(address) === 4) {
      const toNumber = (ip) => ip.split(".").reduce((sum, part) => sum * 256 + Number(part), 0);
      for (const list of Object.values(os.networkInterfaces())) {
        for (const one of list ?? []) {
          if (one.family !== "IPv4" || one.internal) continue;
          const mask = toNumber(one.netmask);
          if ((toNumber(one.address) & mask) >>> 0 === (toNumber(address) & mask) >>> 0) return `on this machine's network ${one.address}/${one.cidr?.split("/")[1] ?? ""}`;
        }
      }
    }
    return "on none of this machine's networks";
  }

  const HOST_NAME = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;

  function endDial(why) {
    if (dial === null) return;
    const ending = dial;
    dial = null;
    clearTimeout(ending.timer);
    if (ending.card !== null) hooks.dismiss(ending.card);
    if (why !== null) hooks.notice("not-paired", { as: ending.as, why });
  }

  // Both pairings need a way to ask a person, and refuse without one.
  const noConfirm = () => (hooks.confirm === null ? { refused: "this program has no confirm hook, so it cannot pair" } : null);

  // The dialling side's three calls: the other side's certificate from a first handshake, pinned
  // for the rest; the commitment before its nonce; the digits on a card of our own. Nothing is
  // stored until both Users have pressed Pair and the token has come back.
  async function pair({ address, port, as }) {
    const cannot = noConfirm();
    if (cannot !== null) return cannot;
    look();
    const now = clock();
    const problem = store.nameProblem(as, { own, also: nameProblem });
    if (problem !== null) return { refused: problem };
    if (table.peers[as] !== undefined) return { refused: `${as} is already a peer here: remove it first to pair again` };
    if (typeof address !== "string" || !(net.isIP(address) !== 0 || HOST_NAME.test(address))) return { refused: "address is an IP address or a host name" };
    if (!Number.isInteger(port) || port < 1 || port > 65535) return { refused: "port is the other ovai's listener port" };
    if (dial !== null || dialling) return { refused: "a pairing with another ovai is already under way" };
    if (window !== null) return { refused: "a pairing window is open" };
    const wait = opensLeft(now);
    if (wait > 0) return { refused: `three windows and dial-outs an hour at most; the next may open in ${wait} s` };
    opened.push({ at: now });
    ensureSelf();
    dialling = true;
    try {
      const first = await client.request({ address, port, identity: self, method: null, timeout: client.CLIENT_LIMITS.connect });
      if (first.error !== undefined) return { refused: `could not reach ${address}:${port}: ${first.error}` };
      const fS = first.fS;
      if (byFingerprint(fS) !== null) return { refused: "that ovai's certificate is already pinned here under another name" };
      if (fS === self.fS) return { refused: "that is this instance" };
      const nC = newNonce();
      const call = (path, body) => client.request({ address, port, identity: self, pin: fS, method: "POST", path, body, most: client.CLIENT_LIMITS.otherBytes, timeout: client.CLIENT_LIMITS.call });
      const started = await call("/v1/pairing/start", { name: own, commitment: commitmentOf(self.fS, fS, nC) });
      if (started.error !== undefined) return { refused: `start failed: ${started.error}` };
      if (started.status !== 200 || !exactly(started.body, { name: (v) => typeof v === "string" && NAME.test(v), nonce: (v) => typeof v === "string" && HEX64.test(v) })) {
        return { refused: started.status === 200 ? "the other ovai's answer to start was not understood" : `the other ovai answered start with ${started.status}: is a window open there for this machine's address?` };
      }
      const revealed = await call("/v1/pairing/reveal", { nonce: nC });
      if (revealed.error !== undefined) return { refused: `reveal failed: ${revealed.error}` };
      if (revealed.status !== 200 || !exactly(revealed.body, {})) return { refused: `the other ovai answered reveal with ${revealed.status}` };
      dial = {
        id: crypto.randomUUID(),
        as,
        address,
        port,
        fS,
        notAfter: first.notAfter,
        claimed: started.body.name,
        card: null,
        timer: null,
      };
      dial.card = hooks.confirm({
        id: dial.id,
        side: "dialling",
        as,
        claimed: started.body.name,
        address,
        port,
        network: onWhichNetwork(address),
        digits: digitsOf({ fC: self.fS, fS, nC, nS: started.body.nonce, nameC: own, nameS: started.body.name }),
      });
      dial.timer = setTimeout(guard("a dial-out's end", () => endDial("nobody pressed Pair within two minutes")), limits.window);
      dial.timer.unref();
      return { confirming: dial.id };
    } finally {
      dialling = false;
    }
  }

  function dialAnswered(decision) {
    if (decision !== "pair" && decision !== "dont-pair") return { status: 400, error: "a decision on a pairing is pair or dont-pair" };
    hooks.dismiss(dial.card);
    dial.card = null;
    if (decision === "dont-pair") {
      endDial("the User pressed Don't pair");
      return { status: 200 };
    }
    clearTimeout(dial.timer);
    const going = dial;
    // Answered once the other side's User presses, or its window ends.
    (async () => {
      const answer = await client.request({ address: going.address, port: going.port, identity: self, pin: going.fS, method: "POST", path: "/v1/pairing/confirm", most: client.CLIENT_LIMITS.otherBytes, timeout: client.CLIENT_LIMITS.confirm });
      if (dial !== going) return;
      if (answer.error !== undefined) {
        endDial(`confirm failed: ${answer.error}`);
        return;
      }
      if (answer.status !== 200 || !exactly(answer.body, { token: (v) => typeof v === "string" && TOKEN.test(v) })) {
        endDial(answer.status === 403 ? "the other side did not pair" : answer.status === 200 ? "the other ovai's token was not understood" : `the other ovai answered confirm with ${answer.status}`);
        return;
      }
      const now = clock();
      const fp = going.fS;
      store.writeFilePrivate(store.tokenFile(root, fp), `${answer.body.token}\n`);
      fs.rmSync(store.afterFile(root, fp), { force: true });
      commit((next) => {
        next.peers[going.as] = {
          cert: `sha256:${fp}`,
          dial: { address: going.address, port: going.port },
          claimed: going.claimed,
          paired: new Date(now).toISOString(),
          until: store.untilOf(going.notAfter, now),
          wake: wakes[0],
          in: { ...store.DEFAULT_IN },
          out: { ...store.DEFAULT_OUT },
          blocked: false,
        };
      });
      dial = null;
      hooks.notice("paired", { as: going.as });
      dialled.start(going.as);
    })().catch((error) => {
      try {
        hooks.log(`peer fault at a dial-out's confirm: ${error?.stack ?? error}`);
        hooks.notice("fault", { where: "a dial-out's confirm", message: faultMessage(error) });
      } finally {
        endDial("a fault in the pairing code");
      }
    });
    return { status: 200 };
  }

  // --------------------------------------------------------------------- what waits, handed over

  const inFlight = new Set(); // "<fp>\0<id>" of waiting messages offered and not yet written

  // One message from the waiting file handed to `deliver` — the reader started for it when the
  // entry's wake allows — and taken off the file once `written` is called: "delivered", "waiting"
  // (the program holds it), or "no" (nobody took it; it stays on the file).
  function offerWaiting(name, entry, fp, one) {
    const file = store.waitingFile(root, fp);
    const key = `${fp}\0${one.id}`;
    inFlight.add(key);
    const state = hooks.deliver(name, one.text, {
      wake: entry.wake,
      written: guard("a waiting message, written", () => {
        inFlight.delete(key);
        const left = store.readLines(file).filter((other) => other.id !== one.id);
        store.writeLines(file, left);
      }),
      unread: () => inFlight.delete(key),
    });
    if (state === "no") inFlight.delete(key);
    return state;
  }

  // What waits is handed over while the program is `ready`, at most `perTurn` messages at a time;
  // for an entry whose wake `starts` the reader, also then — tried at most once a minute, so a
  // reader that can't be started is not tried on every tick.
  let startTried = -Infinity;

  function flush() {
    if (inFlight.size > 0) return;
    const takes = hooks.ready();
    let count = 0;
    let bytes = 0;
    for (const [name, entry] of entries()) {
      if (!takes && !hooks.starts(entry.wake)) continue;
      const fp = fpOfEntry(entry);
      const queued = store.readLines(store.waitingFile(root, fp));
      if (queued.length === 0) continue;
      if (!takes) {
        if (clock() - startTried < MINUTE) return;
        startTried = clock();
      }
      for (const one of queued) {
        const size = Buffer.byteLength(one.text, "utf8");
        if (count >= limits.perTurn || (count > 0 && bytes + size > limits.perTurnBytes)) return;
        if (offerWaiting(name, entry, fp, one) === "no") return;
        count += 1;
        bytes += size;
      }
    }
  }

  // ------------------------------------------------------------------------------- the tick

  const warned = new Set();

  function tick() {
    look();
    const now = clock();
    for (const [name, entry] of entries()) {
      const end = Date.parse(entry.until);
      if (end <= now) {
        ended(fpOfEntry(entry));
        dialled.stop(name);
      } else if (end - now <= limits.warnAhead && !warned.has(`${name}\0${entry.until}`)) {
        warned.add(`${name}\0${entry.until}`);
        hooks.notice("pairing-ends", { name, until: entry.until }, { once: true });
      }
    }
    if (self !== null && Date.parse(self.notAfter) - now <= limits.warnAhead && !warned.has("self")) {
      warned.add("self");
      hooks.notice("certificate-ends", { until: self.notAfter }, { once: true });
    }
    if (window !== null && now >= window.until) {
      closeWindow(window.pressed ? "the client's confirm did not come within 30 seconds of Pair" : "the window ended with no Pair");
    }
    flush();
  }

  // ------------------------------------------------------------------------------- the tools

  function list() {
    look();
    const now = clock();
    const rows = entries().map(([name, entry]) => ({
      name,
      kind: entry.dial === undefined ? "client" : "ovai this instance dials",
      ...(entry.dial === undefined ? {} : { address: entry.dial.address, port: entry.dial.port }),
      wake: entry.wake,
      in: entry.in,
      out: entry.out,
      blocked: entry.blocked,
      ends: entry.until,
      ...(Date.parse(entry.until) <= now ? { ended: true } : {}),
    }));
    return { listener: where() ?? "off", ...(window === null ? {} : { window: { from: window.from, as: window.as, until: new Date(window.until).toISOString() } }), peers: rows };
  }

  // The listener: an address the program names, after a person allowed it — 127.0.0.1, or one of
  // this machine's own IPv4 addresses on an interface with a readable default gateway (T18); a
  // wildcard or a name never. Answers the problem in words, or null.
  function addressProblem(address) {
    if (address === network.LOOPBACK) return null;
    if (typeof address !== "string" || net.isIP(address) !== 4 || address === "0.0.0.0" || address.startsWith("127.")) {
      return "the listener binds 127.0.0.1 or one of this machine's own IPv4 addresses, never a wildcard or a name";
    }
    return networkOf(address).problem ?? null;
  }

  function listenProblem(address) {
    if (listener !== null) return `the listener is already on ${where().address}:${where().port}`;
    return addressProblem(address);
  }

  // What the listen card shows of the address: its interface and its gateway, or nothing for
  // 127.0.0.1.
  function listenNetwork(address) {
    if (address === network.LOOPBACK) return null;
    const found = networkOf(address);
    return found.problem === undefined ? found : null;
  }

  // Whether the kept listen may be up now: null, or why not. A loopback listen always may; any other
  // only on the interface and the gateway it was allowed on (T18).
  function networkProblem(kept) {
    if (kept.address === network.LOOPBACK) return null;
    const found = networkOf(kept.address);
    if (found.problem !== undefined) return found.problem;
    if (found.mac !== kept.gateway) return `${found.device}'s gateway is not the one it was allowed on: another network`;
    return null;
  }

  // `mac` is the gateway the card showed: the listener goes up only on the network the User allowed.
  async function listen(address, { mac } = {}) {
    const problem = listenProblem(address);
    if (problem !== null) return { refused: problem };
    const found = listenNetwork(address);
    if (found !== null && found.mac !== mac) return { refused: "this machine is not on the network the card showed any more" };
    ensureSelf();
    const kept = table.listen?.port;
    const tried = kept === undefined ? ports : [kept];
    for (const port of tried) {
      const bound = await bind(address, port);
      if (bound.server !== undefined) {
        listener = bound.server;
        offByNetwork = false;
        const chosen = listener.address().port;
        commit((next) => {
          next.listen = { address, port: chosen, ...(found === null ? {} : { gateway: found.mac }) };
        });
        sayListener("listener-on", { address, port: chosen, ...(found === null ? {} : { device: found.device, gateway: found.gateway, mac: found.mac }) });
        return { text: `listening on ${address}:${chosen}` };
      }
    }
    return { refused: kept === undefined ? `none of the ports ${ports.join(", ")} is free on ${address}` : `the kept port ${kept} is taken; turn the listener off and on to move it` };
  }

  function listenOff() {
    if (table.listen === undefined && listener === null) return { text: "the listener is already off" };
    commit((next) => {
      delete next.listen;
    });
    closeListener();
    offByNetwork = false;
    sayListener("listener-off", {});
    return { text: "the listener is off" };
  }

  // ------------------------------------------------------------------- the network check (T18)

  // Closed by the check and kept: it comes back by itself once the check holds again. One line per
  // change, never one per tick.
  let offByNetwork = false;
  let reopening = false;
  let lastSaid = null;

  function sayListener(code, data) {
    const said = JSON.stringify([code, data]);
    if (said === lastSaid) return;
    lastSaid = said;
    hooks.notice(code, data);
  }

  function checkNetwork() {
    const kept = table.listen;
    if (kept === undefined || kept.address === network.LOOPBACK) return;
    const problem = networkProblem(kept);
    if (problem !== null) {
      if (listener !== null) {
        closeListener();
        offByNetwork = true;
        sayListener("listener-closed", { address: kept.address, port: kept.port, problem });
      }
      return;
    }
    if (listener !== null || !offByNetwork || reopening) return;
    reopening = true;
    return bind(kept.address, kept.port)
      .then((bound) => {
        if (bound.server === undefined) {
          sayListener("listener-port-taken", { address: kept.address, port: kept.port });
          return;
        }
        // Still the same listen, still on its network, and nobody opened one meanwhile.
        const now = table.listen;
        if (listener !== null || now === undefined || now.address !== kept.address || now.port !== kept.port || networkProblem(now) !== null) {
          bound.server.close();
          return;
        }
        listener = bound.server;
        offByNetwork = false;
        sayListener("listener-back", { address: kept.address, port: kept.port });
      })
      .finally(() => {
        reopening = false;
      });
  }

  function openWindow({ from, as }) {
    const cannot = noConfirm();
    if (cannot !== null) return cannot;
    look();
    const now = clock();
    if (listener === null) return { refused: "the listener is off: turn it on first" };
    if (typeof from !== "string" || net.isIP(from) === 0) return { refused: "from is the IP address the client connects from, never a name" };
    const problem = store.nameProblem(as, { own, also: nameProblem });
    if (problem !== null) return { refused: problem };
    if (table.peers[as]?.dial !== undefined) return { refused: `${as} is an ovai this instance dials` };
    if (window !== null) return { refused: "a pairing window is already open" };
    if (busyDialling()) return { refused: "a pairing with another ovai is under way" };
    const wait = opensLeft(now);
    if (wait > 0) return { refused: `three windows and dial-outs an hour at most; the next may open in ${wait} s` };
    opened.push({ at: now });
    window = { id: crypto.randomUUID(), from, as, until: now + limits.window, bound: null, attempt: null, card: null, confirm: null, pressed: false, timer: null };
    armWindow(limits.window);
    return { open: { from, until: new Date(window.until).toISOString() } };
  }

  let dialling = false;
  const busyDialling = () => dialling || dial !== null;

  // A person's answer to a pairing the program was asked to confirm: "pair" or "dont-pair", for the
  // id `confirm` was given. Answers { status } and, on a 4xx, { error }.
  function answer(id, decision) {
    if (window !== null && window.id === id) return windowAnswered(decision);
    if (dial !== null && dial.id === id) return dialAnswered(decision);
    return { status: 409, error: "nothing is waiting on that any more" };
  }

  // On the listening side: Pair hands the token over now, or keeps the press 30 s for the bound
  // certificate's one confirm; Don't pair ends the window.
  function windowAnswered(decision) {
    if (decision !== "pair" && decision !== "dont-pair") return { status: 400, error: "a decision on a pairing is pair or dont-pair" };
    hooks.dismiss(window.card);
    window.card = null;
    if (decision === "dont-pair") {
      closeWindow("the User pressed Don't pair");
      return { status: 200 };
    }
    window.pressed = true;
    if (window.confirm !== null) {
      const held = window.confirm;
      window.confirm = null;
      handOver(held);
      return { status: 200 };
    }
    // Narrowed, not closed: the bound certificate's one confirm, for 30 s from the press, even past
    // the window's own end.
    window.until = clock() + limits.pressKept;
    armWindow(limits.pressKept);
    return { status: 200 };
  }

  function block(name) {
    look();
    const entry = table.peers[name];
    if (entry === undefined) return { refused: `no peer is called ${name} here` };
    if (entry.blocked) return { text: `${name} is already blocked` };
    commit((next) => {
      if (next.peers[name] !== undefined) next.peers[name].blocked = true;
    });
    const fp = fpOfEntry(entry);
    ended(fp);
    dialled.stop?.(name);
    const done = { name, dropped: dropQueues(fp) };
    hooks.notice("blocked", done);
    return { blocked: done };
  }

  function unblock(name) {
    look();
    if (table.peers[name] === undefined) return { refused: `no peer is called ${name} here` };
    commit((next) => {
      if (next.peers[name] !== undefined) next.peers[name].blocked = false;
    });
    dialled.start?.(name);
    hooks.notice("unblocked", { name });
    return { text: `unblocked ${name}` };
  }

  function remove(name) {
    look();
    const entry = table.peers[name];
    if (entry === undefined) return { refused: `no peer is called ${name} here` };
    const fp = fpOfEntry(entry);
    commit((next) => {
      delete next.peers[name];
    });
    ended(fp);
    dialled.stop?.(name);
    const done = { name, dropped: dropQueues(fp) };
    store.forget(root, fp);
    hooks.notice("removed", done);
    return { removed: done };
  }

  // ------------------------------------------------------------- one peer's configuration

  const CHANGEABLE = Object.freeze(["wake", "in", "out", "address", "port"]);

  // A change the program asks for, read against the entry as it is now: { refused }, or the
  // changes it makes, each { field, from, to }, and whether any of them widens. A wider wake (later
  // in `wakes`), a higher limit, and any new address or port (N8) widen; the program decides what
  // a widening needs before it calls applyChange (ovai: a card).
  function changeOf(name, change) {
    look();
    const entry = table.peers[name];
    if (entry === undefined) return { refused: `no peer is called ${name} here` };
    if (change === null || typeof change !== "object" || Array.isArray(change) || Object.keys(change).length === 0) {
      return { refused: "change is an object with any of wake, in, out, and for an ovai this instance dials address and port" };
    }
    const unknown = Object.keys(change).filter((key) => !CHANGEABLE.includes(key));
    if (unknown.length > 0) return { refused: `change takes wake, in, out, address and port, not ${unknown.join(", ")}` };
    const changes = [];
    let widens = false;
    if (Object.hasOwn(change, "wake")) {
      if (!wakes.includes(change.wake)) return { refused: `wake is ${wakes.length === 1 ? wakes[0] : `${wakes.slice(0, -1).join(", ")} or ${wakes.at(-1)}`}` };
      if (change.wake !== entry.wake) {
        changes.push({ field: "wake", from: entry.wake, to: change.wake });
        widens ||= wakes.indexOf(change.wake) > wakes.indexOf(entry.wake);
      }
    }
    for (const side of ["in", "out"]) {
      if (!Object.hasOwn(change, side)) continue;
      const ceilings = side === "in" ? store.CEILING_IN : store.CEILING_OUT;
      const given = change[side];
      if (given === null || typeof given !== "object" || Array.isArray(given) || Object.keys(given).length === 0) {
        return { refused: `${side} is an object of limits: ${Object.keys(ceilings).join(", ")}` };
      }
      for (const [key, value] of Object.entries(given)) {
        if (!Object.hasOwn(ceilings, key)) return { refused: `${side} has no limit ${key}; its limits are ${Object.keys(ceilings).join(", ")}` };
        if (!Number.isInteger(value) || value < 0 || value > ceilings[key]) return { refused: `${side}.${key} is a whole number from 0 to ${ceilings[key]}` };
        if (value !== entry[side][key]) {
          changes.push({ field: `${side}.${key}`, from: entry[side][key], to: value });
          widens ||= value > entry[side][key];
        }
      }
    }
    if (Object.hasOwn(change, "address") || Object.hasOwn(change, "port")) {
      if (entry.dial === undefined) return { refused: `${name} is a client of this instance: it has no address or port here` };
      if (Object.hasOwn(change, "address")) {
        const address = change.address;
        if (typeof address !== "string" || !(net.isIP(address) !== 0 || HOST_NAME.test(address))) return { refused: "address is an IP address or a host name" };
        if (address !== entry.dial.address) changes.push({ field: "address", from: entry.dial.address, to: address });
      }
      if (Object.hasOwn(change, "port")) {
        if (!Number.isInteger(change.port) || change.port < 1 || change.port > 65535) return { refused: "port is the other ovai's listener port" };
        if (change.port !== entry.dial.port) changes.push({ field: "port", from: entry.dial.port, to: change.port });
      }
      widens ||= changes.some((one) => one.field === "address" || one.field === "port");
    }
    if (changes.length === 0) return { refused: `${name} has that already` };
    return { cert: entry.cert, changes, widens };
  }

  // The changes made: at once for a narrowing, at the User's Allow for the rest. Only to the entry
  // they were asked for — a peer removed or paired again since is not changed.
  function applyChange(name, cert, changes) {
    look();
    if (table.peers[name]?.cert !== cert) return { refused: `${name} is not the peer this was asked for any more` };
    commit((next) => {
      const kept = next.peers[name];
      if (kept === undefined) return;
      for (const { field, to } of changes) {
        if (field === "wake") kept.wake = to;
        else if (field === "address") kept.dial.address = to;
        else if (field === "port") kept.dial.port = to;
        else {
          const [side, key] = field.split(".");
          kept[side][key] = to;
        }
      }
    });
    if (changes.some((one) => one.field === "address" || one.field === "port")) {
      // The collector dials the new address from its next call on.
      dialled.stop(name);
      dialled.start(name);
    }
    hooks.notice("changed", { name, changes });
    flush();
    return { text: `Changed the peer ${name}: ${changes.map((one) => `${one.field} ${one.from} → ${one.to}`).join(", ")}.` };
  }

  // ------------------------------------------------------------------------------- start, stop

  function ensureSelf() {
    if (self !== null) return self;
    const made = store.identity(root, clock());
    const der = derOf(made.cert);
    self = { ...made, der, fS: fingerprint(der), notAfter: new Date(new crypto.X509Certificate(made.cert).validTo).toISOString() };
    return self;
  }

  async function start() {
    const read = store.readTable(root, wakes);
    table = read.table ?? store.emptyTable();
    stamp = read.stamp;
    if (read.raw !== null && read.raw !== store.serialise(table)) {
      hooks.notice("table-rewritten", {});
      writeBack();
    }
    // Read here and nowhere later: a key changed on disk while the server runs is not taken. Made
    // only once something needs it — a listener or a dial-out — so an instance with no peers holds
    // no key.
    if (store.hasIdentity(root)) ensureSelf();
    if (table.listen !== undefined) {
      ensureSelf();
      const kept = table.listen;
      const problem = addressProblem(kept.address) ?? networkProblem(kept);
      if (problem !== null) {
        // Kept: the tick brings it back once this machine is on its network again.
        offByNetwork = true;
        sayListener("listener-stays-off", { address: kept.address, port: kept.port, problem });
      } else {
        const bound = await bind(kept.address, kept.port);
        if (bound.server === undefined) {
          sayListener("listener-port-taken", { address: kept.address, port: kept.port });
        } else {
          listener = bound.server;
          sayListener("listener-on", { address: kept.address, port: kept.port });
        }
      }
    }
    // Every ovai this instance dials is collected from while the server runs.
    for (const [name, entry] of entries()) {
      if (entry.dial !== undefined && active(entry)) {
        ensureSelf();
        dialled.start(name);
      }
    }
  }

  // A clean stop: the file looked at once more, so a widening planted while the server ran does
  // not survive the restart; then everything open ends.
  function stop() {
    try {
      look();
    } catch (error) {
      hooks.log(`peer stop: ${error.message}`);
    }
    closeWindow("the server stopped");
    endDial(null);
    if (listener !== null) {
      const closing = listener;
      listener = null;
      closing.close();
    }
    for (const fp of sockets.keys()) ended(fp);
    dialled.stopAll?.();
  }

  return {
    guard,
    start,
    stop,
    // A fault on the tick takes nothing from disk: the server's table is written back. A fault in
    // the network check closes the listener: the check never turns into a skipped one.
    tick: () => {
      guard("the tick", tick, () => writeBack())();
      return guard("the network check", checkNetwork, () => {
        if (table.listen?.address !== network.LOOPBACK && listener !== null) {
          closeListener();
          offByNetwork = true;
        }
      })();
    },
    look,
    list,
    // The table as it stands, a copy: { listen?, peers: { name: entry } }.
    table: () => structuredClone(table),
    listen,
    listenOff,
    listenProblem,
    listenNetwork,
    openWindow,
    answer,
    pair,
    block,
    unblock,
    remove,
    changeOf,
    applyChange,
    whereIs: onWhichNetwork,
    send,
    arrive,
    flush,
    where,
    // For the client module and the tests: what is inside.
    internals: {
      get table() {
        return table;
      },
      get self() {
        return self;
      },
      get window() {
        return window;
      },
      own,
      quiet,
      ensureSelf,
      commit,
      dialled,
      opened,
      opensLeft,
      setDialling: (on) => {
        dialling = on;
      },
      busyWindow: () => window !== null,
      byFingerprint,
      ended,
      dropQueues,
      fpOfEntry,
      inbound,
      secretIn,
      states: STATES,
    },
  };
}
