// Two instances on one machine, each its own server process, pairing and talking: one listens on
// 127.0.0.1 at the first free port of the list, the other dials it; the Users press Pair on two
// cards; the two Leaders send each other a message over the one token; and after both servers are
// stopped and started again, the listener is back on its kept port and the dialling side collects
// what waited, handing it to its Leader only once the Leader runs.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

import { networkOf } from "../lib/peer/network.mjs";
import { PORTS } from "../lib/peer/store.mjs";
import { confirm, newClient, pairUpTo } from "./peer-client.mjs";
import { storm } from "./peer-storm.mjs";
import { heardIn, installed, pageCookie, remove, scratch, secretsIn, source, standInEnvironment, startChat, stopChat, waitFor, waitForAddress, writeStandIn } from "./helpers.mjs";

const base = scratch("peer-two");
const standIn = `${base}-stand-in`;
writeStandIn(standIn);
after(() => remove(base, standIn));

const LEADER = "Martin";

function install(name) {
  const root = path.join(base, name);
  remove(root);
  installed({ "--root": root, "--source": source(), "--user": "Mike", "--leader": LEADER, "--leader-model": "opus", "--worker-model": "sonnet", "--port": 0, "--auth": "login" });
  return root;
}

// One instance served: its process, its page address, and a way to drive it as the page and as its
// Leader. `log` is where its stand-in seats write.
async function serve(root, run) {
  const log = path.join(standIn, `${path.basename(root)}-${run}.txt`);
  const child = startChat(root, standInEnvironment(standIn, log));
  const url = await waitForAddress(child);
  assert.ok(url, child.output);
  const headers = { cookie: pageCookie(root, url), origin: url, "content-type": "application/json" };
  const page = async (method, route, body) => {
    const answered = await fetch(`${url}${route}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: answered.status, body: await answered.json().catch(() => null) };
  };
  const one = { root, child, url, log, page, secret: null };
  one.leader = async () => {
    if (one.secret === null) {
      await page("POST", `/sessions/${LEADER}/message`, { text: "hello" });
      one.secret = await waitFor(() => secretsIn(log)[0] ?? null);
    }
    return one.secret;
  };
  one.tool = async (name, args) => {
    const secret = await one.leader();
    const answered = await fetch(`${url}/mcp/${secret}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
    const body = await answered.json();
    return { text: body.result?.content?.[0]?.text, refused: body.result?.isError === true };
  };
  one.card = (kind) => waitFor(async () => (await page("GET", `/sessions/${LEADER}/permissions`)).body?.permissions?.find((card) => card.kind === kind) ?? null);
  one.press = (card, decision) => page("POST", `/sessions/${LEADER}/permission`, { id: card.id, decision });
  return one;
}

describe("two instances on one machine", () => {
  const a = { root: install("a") };
  const b = { root: install("b") };
  let A = null;
  let B = null;
  let port = null;

  after(async () => {
    await stopChat(A?.child);
    await stopChat(B?.child);
  });

  it("pair: B listens, A dials, both Users press Pair on the same six digits", { timeout: 60_000 }, async () => {
    A = await serve(a.root, 1);
    B = await serve(b.root, 1);
    assert.equal((await B.tool("peer", { listen: "127.0.0.1", why: "pair with a" })).refused, false);
    await B.press(await B.card("peer-listen"), "allow");
    const listener = JSON.parse((await B.tool("peer", {})).text).listener;
    port = listener.port;
    assert.ok(PORTS.includes(port), `the listener took ${port}, not a port of the list`);
    assert.equal((await B.tool("peer", { pair: "open", from: "127.0.0.1", as: "alpha" })).refused, false);
    const dialled = await A.tool("peer", { pair: { address: "127.0.0.1", port }, as: "beta" });
    assert.equal(dialled.refused, false, dialled.text);
    const mine = await A.card("peer-dial");
    const theirs = await B.card("peer-pair");
    assert.equal(mine.digits, theirs.digits);
    await A.press(mine, "pair");
    await B.press(theirs, "pair");
    assert.ok(await waitFor(async () => JSON.parse((await A.tool("peer", {})).text).peers.some((one) => one.name === "beta") || null));
  });

  it("the two Leaders send each other a message over the one token", { timeout: 60_000 }, async () => {
    const sent = await A.tool("peer_send", { to: "beta", text: "Hello from A." });
    assert.equal(sent.text, "beta's Leader has it");
    assert.ok(await waitFor(() => heardIn(B.log).includes('<peer from="alpha">Hello from A.</peer>') || null));
    const back = await B.tool("peer_send", { to: "alpha", text: "Hello from B." });
    assert.match(back.text, /queued/);
    assert.ok(await waitFor(() => heardIn(A.log).includes('<peer from="beta">Hello from B.</peer>') || null));
  });

  it("after a restart the listener is on its kept port, and what waited reaches A's Leader once it runs", { timeout: 90_000 }, async () => {
    await stopChat(A.child);
    await stopChat(B.child);
    B = await serve(b.root, 2);
    assert.equal(JSON.parse((await B.tool("peer", {})).text).listener.port, port);
    await B.tool("peer_send", { to: "alpha", text: "While you were away." });
    A = await serve(a.root, 2);
    // A's collector takes it; A's Leader is not running, so it waits on disk and starts nobody.
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    assert.equal(secretsIn(A.log).length, 0, "a peer's message started A's Leader");
    await A.leader();
    assert.ok(await waitFor(() => heardIn(A.log).includes('<peer from="beta">While you were away.</peer>') || null));
  });
});

// The gate before a listener binds anything but loopback (design §12, 2): the storm and the
// malformed input against a real server listening on a network address of this machine, and the
// page checked after. Skipped where no address of this machine has a readable gateway.
const lan = Object.values(os.networkInterfaces()).flat().find((one) => one && (one.family === "IPv4" || one.family === 4) && !one.internal && networkOf(one.address).problem === undefined)?.address ?? null;

describe("a listener on a network address of this machine", { skip: lan === null ? "no address here has a readable default gateway" : false }, () => {
  const c = { root: install("c") };
  let C = null;

  after(async () => {
    await stopChat(C?.child);
  });

  it("goes up at the Allow on a card that names its network, pairs a client from that network, and survives the storm", { timeout: 120_000 }, async (t) => {
    C = await serve(c.root, 1);
    assert.equal((await C.tool("peer", { listen: "0.0.0.0", why: "everywhere" })).refused, true);
    assert.equal((await C.tool("peer", { listen: lan, why: "pair a machine on this network" })).refused, false);
    const card = await C.card("peer-listen");
    const shown = networkOf(lan);
    assert.deepEqual([card.device, card.gateway, card.mac], [shown.device, shown.gateway, shown.mac]);
    await C.press(card, "allow");
    const listener = JSON.parse((await C.tool("peer", {})).text).listener;
    assert.equal(listener.address, lan);
    const port = listener.port;
    assert.equal(JSON.parse(fs.readFileSync(path.join(c.root, "peers.json"), "utf8")).listen.gateway, shown.mac);
    // A client on this machine reaches a network address from that address.
    assert.equal((await C.tool("peer", { pair: "open", from: lan, as: "storm" })).refused, false);
    const client = newClient();
    const steps = await pairUpTo(port, client, { host: lan, name: "storm" });
    assert.equal(steps.revealed?.status, 200, JSON.stringify(steps));
    const confirmed = confirm(port, client, { host: lan });
    await C.press(await C.card("peer-pair"), "pair");
    const token = (await confirmed).body.token;
    const lines = [];
    const { sent, slowEnded } = await storm({ port, host: lan, client, token, say: (line) => lines.push(line) });
    for (const line of lines) t.diagnostic(line);
    assert.ok(sent, lines.join("\n"));
    assert.ok(slowEnded, lines.join("\n"));
    assert.equal((await fetch(`${C.url}/health`)).status, 200, "the page answers after the storm");
    assert.equal(C.child.exitCode, null, "the server process lives");
  });
});
