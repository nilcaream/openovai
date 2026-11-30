// One stray exception in the peer code must not end the process the page runs in. A fault is
// thrown on purpose inside each entry point — a new connection, a handshake, a pairing call, an API
// call, the tick, the collector — synchronously and from inside an await; each is caught, said, and
// what it means at that point is done; and the service goes on answering.

import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import tls from "node:tls";
import { after, describe, it } from "node:test";

import { cardFields, peerSaid } from "../lib/chat/peers.mjs";
import { LIMITS, createPeers } from "../lib/peer/service.mjs";
import { WAKES } from "../lib/peer-ovai.mjs";
import * as store from "../lib/peer/store.mjs";
import { fingerprint, issue } from "../lib/peer/x509.mjs";
import { remove, scratch, waitFor } from "./helpers.mjs";
import { call, confirm, newClient, pairUpTo } from "./peer-client.mjs";

const base = scratch("peer-guard");
after(() => remove(base));
const settle = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Where the next fault is thrown: the name of a hook, "clock", or "limits".
let faultAt = null;
const fault = (where) => {
  if (faultAt === where) {
    faultAt = null;
    throw new Error(`planted fault in ${where}`);
  }
};

const lines = [];
const cards = new Map();
let card = 0;
const hooks = {
  ready: () => (fault("ready"), true),
  deliver: () => (fault("deliver"), "delivered"),
  message: () => fault("message"),
  notice(code, data) {
    const told = peerSaid(code, data);
    if (told.line !== undefined) lines.push(told.line);
  },
  confirm(pairing) {
    fault("confirm");
    card += 1;
    cards.set(String(card), { id: String(card), ...cardFields(pairing) });
    return String(card);
  },
  dismiss: (id) => cards.delete(id),
};
const limits = new Proxy(LIMITS, {
  get(target, key) {
    if (key === "openPerEntry") fault("limits");
    return target[key];
  },
});

const root = path.join(base, "instance");
remove(root);
fs.mkdirSync(root, { recursive: true });
const peers = createPeers({ root, name: "instance", wakes: WAKES, hooks, ports: [0], limits, clock: () => (fault("clock"), Date.now()) });

async function pairedClient(as) {
  const client = newClient();
  const port = peers.where().port;
  peers.internals.opened.length = 0;
  assert.equal(peers.openWindow({ from: "127.0.0.1", as }).refused, undefined);
  await pairUpTo(port, client, { name: as });
  const shown = await waitFor(() => [...cards.values()].find((one) => one.kind === "peer-pair") ?? null);
  const confirmed = confirm(port, client);
  await settle(100);
  peers.answer(shown.window, "pair");
  const answer = await confirmed;
  cards.clear();
  return { client, token: answer.body.token };
}

const faults = () => lines.filter((line) => line.startsWith("A fault in the peer code"));

describe("a fault in the peer code", () => {
  let paired = null;
  let port = null;

  it("is set up", async () => {
    await peers.start();
    await peers.listen("127.0.0.1");
    port = peers.where().port;
    paired = await pairedClient("curl");
    assert.match(paired.token ?? "", /^[A-Za-z0-9_-]{43}$/);
  });

  after(() => peers.stop());

  const stillServes = async () => {
    const answer = await call(port, paired.client, { path: "/v1/messages", token: paired.token });
    assert.equal(answer.status, 200, "the service no longer answers");
  };

  it("in a new connection, thrown at once: that connection is dropped, and the next is served", async () => {
    const before = faults().length;
    faultAt = "clock";
    const dropped = await call(port, paired.client, { path: "/v1/messages", token: paired.token });
    assert.equal(dropped.reset, true);
    assert.equal(faults().length, before + 1);
    await stillServes();
  });

  it("in a handshake: that socket ends, and the next is served", async () => {
    const before = faults().length;
    faultAt = "limits";
    assert.equal((await call(port, paired.client, { path: "/v1/messages", token: paired.token })).reset, true);
    assert.equal(faults().length, before + 1);
    await stillServes();
  });

  it("in an API call, from inside an await: that socket ends, and the next is served", async () => {
    const before = faults().length;
    faultAt = "message";
    const answer = await call(port, paired.client, { method: "POST", path: "/v1/messages", body: { text: "x" }, token: paired.token });
    assert.equal(answer.reset, true);
    assert.equal(faults().length, before + 1);
    await stillServes();
  });

  it("in a pairing call: the window ends with nothing stored", async () => {
    const before = faults().length;
    peers.internals.opened.length = 0;
    peers.openWindow({ from: "127.0.0.1", as: "broken" });
    faultAt = "confirm";
    const steps = await pairUpTo(port, newClient(), { name: "broken" });
    assert.equal(steps.revealed.reset, true);
    assert.equal(peers.internals.window, null);
    assert.equal(peers.internals.table.peers.broken, undefined);
    assert.equal(faults().length, before + 1);
    await stillServes();
  });

  it("on the tick: nothing is taken from disk, and the next tick runs", async () => {
    const before = faults().length;
    faultAt = "ready";
    peers.tick();
    assert.equal(faults().length, before + 1);
    peers.tick();
    assert.equal(faults().length, before + 1);
  });

  it("in the collector: it backs off and comes back", async () => {
    const made = issue();
    let served = 0;
    const router = http.createServer((request, response) => {
      served += 1;
      const text = JSON.stringify({ messages: [{ id: String(served), text: `m${served}`, at: new Date().toISOString() }] });
      response.writeHead(200, { "content-type": "application/json", "content-length": Buffer.byteLength(text) });
      response.end(text);
    });
    const server = tls.createServer({ key: made.key, cert: made.cert, minVersion: "TLSv1.3", requestCert: true, rejectUnauthorized: false }, (socket) => router.emit("connection", socket));
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const fp = fingerprint(made.der);
    peers.internals.commit((next) => {
      next.peers.other = { cert: `sha256:${fp}`, dial: { address: "127.0.0.1", port: server.address().port }, claimed: "other", paired: new Date().toISOString(), until: new Date(Date.now() + 86_400_000).toISOString(), wake: "no", in: { ...store.DEFAULT_IN }, out: { ...store.DEFAULT_OUT }, blocked: false };
    });
    store.writeFilePrivate(store.tokenFile(root, fp), `${"t".repeat(43)}\n`);
    const before = faults().length;
    faultAt = "deliver";
    peers.internals.dialled.start("other");
    assert.ok(await waitFor(() => (served >= 2 ? true : null)), "the collector did not come back after the fault");
    assert.equal(faults().length, before + 1);
    peers.remove("other");
    server.close();
    await stillServes();
  });
});
