// The peer listener on a network address: which network an address is on, read from what the
// system already says (Linux's /proc, macOS's route and arp), and a listener that is up only while
// the machine is on the network the User allowed it on — closing by itself elsewhere and coming
// back by itself, at a start and on the tick.

import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

import { dialogOf } from "../lib/chat/dialog.mjs";
import { gatewayFromRoute, gatewayFromRouteGet, interfaceOf, macFromArp, macFromArpN, networkOf } from "../lib/peer/network.mjs";
import { peerSaid } from "../lib/chat/peers.mjs";
import { createPeers } from "../lib/peer/service.mjs";
import { readTable } from "../lib/peer/store.mjs";
import { WAKES } from "../lib/peer-ovai.mjs";
import { remove, scratch } from "./helpers.mjs";

const base = scratch("peer-network");
after(() => remove(base));

// As a Linux laptop gives them: its Wi-Fi's default route and its gateway's ARP entry, a
// second interface with no default route, and an incomplete entry.
const ROUTE = [
  "Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT",
  "wlp0s20f3\t00000000\t0101A8C0\t0003\t0\t0\t600\t00000000\t0\t0\t0",
  "wlp0s20f3\t0000A8C0\t00000000\t0001\t0\t0\t600\t00FCFFFF\t0\t0\t0",
  "eth1\t0000010A\t00000000\t0001\t0\t0\t0\tFCFFFFFF\t0\t0\t0",
  "tun0\t00000000\t0100080A\t0001\t0\t0\t50\t00000000\t0\t0\t0",
].join("\n");
const ARP = [
  "IP address       HW type     Flags       HW address            Mask     Device",
  "192.168.1.61     0x1         0x2         00:00:5e:00:53:0b     *        wlp0s20f3",
  "192.168.1.1      0x1         0x2         00:00:5e:00:53:0a     *        wlp0s20f3",
  "10.8.0.1         0x1         0x0         00:00:5e:00:53:55     *        tun0",
  "10.8.0.2         0x1         0x2         00:00:00:00:00:00     *        tun0",
].join("\n");
const INTERFACES = {
  lo: [{ family: "IPv4", address: "127.0.0.1", internal: true }],
  wlp0s20f3: [{ family: "IPv4", address: "192.168.1.64", internal: false }, { family: "IPv6", address: "fe80::1", internal: false }],
  eth1: [{ family: "IPv4", address: "10.1.0.1", internal: false }],
  tun0: [{ family: "IPv4", address: "10.8.0.6", internal: false }],
};
const linux = { platform: "linux", read: (file) => (file.endsWith("route") ? ROUTE : ARP), interfaces: INTERFACES };

describe("which network an address is on", () => {
  it("reads Linux's default route and its gateway's hardware address", () => {
    assert.equal(gatewayFromRoute(ROUTE, "wlp0s20f3"), "192.168.1.1");
    assert.equal(gatewayFromRoute(ROUTE, "eth1"), null);
    assert.equal(gatewayFromRoute(ROUTE, "tun0"), null, "a default route with no gateway flag");
    assert.equal(macFromArp(ARP, "192.168.1.1", "wlp0s20f3"), "00:00:5e:00:53:0a");
    assert.equal(macFromArp(ARP, "192.168.1.1", "eth1"), null, "another interface's entry");
    assert.equal(macFromArp(ARP, "10.8.0.1", "tun0"), null, "an incomplete entry");
    assert.equal(macFromArp(ARP, "10.8.0.2", "tun0"), null, "an all-zero address");
    assert.deepEqual(networkOf("192.168.1.64", linux), { device: "wlp0s20f3", gateway: "192.168.1.1", mac: "00:00:5e:00:53:0a" });
  });

  it("reads macOS's route and arp, putting back the zeros arp leaves out", () => {
    const route = "   route to: default\ndestination: default\n       mask: default\n    gateway: 192.168.1.1\n  interface: en0\n";
    assert.equal(gatewayFromRouteGet(route), "192.168.1.1");
    assert.equal(gatewayFromRouteGet("route: writing to routing socket: not in table"), null);
    assert.equal(macFromArpN("? (192.168.1.1) at 0:0:5e:0:53:a on en0 ifscope [ethernet]", "192.168.1.1", "en0"), "00:00:5e:00:53:0a");
    assert.equal(macFromArpN("? (192.168.1.1) at (incomplete) on en0 ifscope [ethernet]", "192.168.1.1", "en0"), null);
    const mac = { platform: "darwin", interfaces: { en0: [{ family: "IPv4", address: "192.168.1.20", internal: false }] }, run: (command) => (command === "route" ? route : "? (192.168.1.1) at 0:0:5e:0:53:a on en0 ifscope [ethernet]") };
    assert.deepEqual(networkOf("192.168.1.20", mac), { device: "en0", gateway: "192.168.1.1", mac: "00:00:5e:00:53:0a" });
  });

  it("fails closed: no interface, no gateway, no hardware address, an unreadable table, and Windows", () => {
    assert.equal(interfaceOf("127.0.0.1", INTERFACES), null, "loopback never counts");
    assert.match(networkOf("192.168.1.99", linux).problem, /not on any of this machine's network interfaces/);
    assert.match(networkOf("10.1.0.1", linux).problem, /eth1 has no default gateway/);
    assert.match(networkOf("192.168.1.64", { ...linux, read: (file) => (file.endsWith("route") ? ROUTE : ARP.split("\n")[0]) }).problem, /not known yet/);
    assert.match(networkOf("192.168.1.64", { ...linux, read: () => { throw new Error("EACCES"); } }).problem, /could not be read/);
    assert.match(networkOf("192.168.1.64", { ...linux, platform: "win32" }).problem, /127\.0\.0\.1 only/);
  });

  it("shows the interface and its gateway on the listen card", () => {
    const drawn = dialogOf({ kind: "peer-listen", address: "192.168.1.64", device: "wlp0s20f3", gateway: "192.168.1.1", mac: "00:00:5e:00:53:0a", why: "pair laptop" }, "Martin");
    const lines = drawn.lines.map((line) => line.text).join("\n");
    assert.match(lines, /On wlp0s20f3, the network whose gateway is 192\.168\.1\.1 \(00:00:5e:00:53:0a\)/);
    assert.match(lines, /closes by itself on any other/);
  });
});

// A listener on a real address of this machine, with the network it is on played by the test.
const lan = Object.values(os.networkInterfaces()).flat().find((one) => one && (one.family === "IPv4" || one.family === 4) && !one.internal)?.address ?? null;

function standIn() {
  const said = { lines: [] };
  said.hooks = {
    deliver: () => "delivered",
    notice(code, data) {
      const told = peerSaid(code, data);
      if (told.line !== undefined) said.lines.push(told.line);
    },
    confirm: () => "1",
  };
  return said;
}

// Whether a TCP connection to the port is taken at all.
function reachable(address, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: address, port }, () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
  });
}

describe("a listener on the network", { skip: lan === null ? "this machine has no IPv4 address but loopback" : false }, () => {
  const root = path.join(base, "lan");
  const home = { device: "eth-test", gateway: "192.0.2.1", mac: "00:00:5e:00:53:01" };
  let now = { ...home };
  const networkOf = (address) => (address === lan ? now : { problem: `${address} is not on any of this machine's network interfaces now` });
  let said = null;
  let peers = null;
  let port = null;
  const start = async () => {
    said = standIn();
    peers = createPeers({ root, name: "instance", wakes: WAKES, hooks: said.hooks, ports: [0], networkOf });
    await peers.start();
  };

  it("is refused for a wildcard, a name, another loopback, and an address not on this machine", async () => {
    remove(root);
    fs.mkdirSync(root, { recursive: true });
    await start();
    for (const address of ["0.0.0.0", "::", "127.0.0.2", "localhost", "203.0.113.9", "::1"]) {
      assert.notEqual(peers.listenProblem(address), null, address);
    }
    assert.equal(peers.listenProblem(lan), null);
  });

  it("goes up only on the network the card showed, and records its gateway", async () => {
    assert.match((await peers.listen(lan, { mac: "00:00:5e:00:53:99" })).refused, /not on the network the card showed/);
    const done = await peers.listen(lan, { mac: home.mac });
    assert.equal(done.refused, undefined, JSON.stringify(done));
    port = peers.where().port;
    assert.deepEqual(readTable(root, WAKES).table.listen, { address: lan, port, gateway: home.mac });
    assert.equal(await reachable(lan, port), true);
    assert.ok(said.lines.some((line) => line.includes(`on eth-test, while its gateway is 192.0.2.1 (${home.mac})`)));
  });

  it("closes on another network, keeps its listen, and says so once", async () => {
    now = { ...home, mac: "00:00:5e:00:53:02" };
    await peers.tick();
    await peers.tick();
    assert.equal(peers.where(), null);
    assert.equal(await reachable(lan, port), false);
    assert.equal(said.lines.filter((line) => line.includes("closed: eth-test's gateway is not the one it was allowed on")).length, 1);
    assert.deepEqual(readTable(root, WAKES).table.listen, { address: lan, port, gateway: home.mac });
    now = { problem: "eth-test has no default gateway" };
    await peers.tick();
    assert.equal(peers.where(), null);
  });

  it("comes back by itself on its own port once the machine is on its network again", async () => {
    now = { ...home };
    await peers.tick();
    await peers.tick();
    assert.deepEqual(peers.where(), { address: lan, port });
    assert.equal(await reachable(lan, port), true);
    assert.equal(said.lines.filter((line) => line.includes("is back on")).length, 1);
  });

  it("stays off at a start on another network, and comes back on the tick", async () => {
    peers.stop();
    now = { ...home, mac: "00:00:5e:00:53:03" };
    await start();
    assert.equal(peers.where(), null);
    assert.ok(said.lines.some((line) => line.includes("stays off: eth-test's gateway is not the one it was allowed on")));
    now = { ...home };
    await peers.tick();
    assert.deepEqual(peers.where(), { address: lan, port });
  });

  it("closes when the network check itself fails", async () => {
    now = null;
    await peers.tick();
    assert.equal(peers.where(), null);
    assert.ok(said.lines.some((line) => line.includes("the network check")));
    now = { ...home };
    await peers.tick();
    assert.deepEqual(peers.where(), { address: lan, port });
    peers.listenOff();
    assert.equal(readTable(root, WAKES).table.listen, undefined);
    peers.stop();
  });
});
