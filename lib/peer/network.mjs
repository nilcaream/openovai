// Which network the peer listener is on: the network check that keeps a listener on a LAN address
// up only while the machine is on the network the User allowed it on.
//
// A listener on 127.0.0.1 needs no check. One on any other address records, at the User's Allow,
// the hardware address (MAC) of the default gateway of the interface that holds the address — of
// that interface, not of whatever holds the machine's default route, so a VPN that takes the
// default route does not move it. It is up only while all three hold: the address is still on an
// interface, that interface has a default gateway, and the gateway's MAC can be read and is the
// recorded one. Anything that can't be read means off: the check fails closed.
//
// Linux reads /proc/net/route and /proc/net/arp, which need no root. macOS asks `route` and `arp`.
// Windows is not supported beyond 127.0.0.1 yet. IPv4 only.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";

export const LOOPBACK = "127.0.0.1";
export const MAC = /^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/;
const NO_MAC = "00:00:00:00:00:00";

// The interface that holds an IPv4 address now, or null. Loopback interfaces never count.
export function interfaceOf(address, interfaces = os.networkInterfaces()) {
  for (const [name, list] of Object.entries(interfaces)) {
    for (const one of list ?? []) {
      if ((one.family === "IPv4" || one.family === 4) && !one.internal && one.address === address) return name;
    }
  }
  return null;
}

// /proc/net/route: the gateway of `device`'s default route (destination 0), or null. Addresses are
// little-endian hex: 0101A8C0 is 192.168.1.1.
export function gatewayFromRoute(text, device) {
  for (const line of String(text).split("\n").slice(1)) {
    const [iface, destination, gateway, flags] = line.trim().split(/\s+/);
    if (iface !== device || destination !== "00000000" || !/^[0-9A-Fa-f]{8}$/.test(gateway ?? "")) continue;
    // RTF_UP (1) and RTF_GATEWAY (2).
    if ((Number.parseInt(flags, 16) & 3) !== 3) continue;
    const bytes = gateway.match(/../g).map((pair) => Number.parseInt(pair, 16)).reverse();
    return bytes.join(".");
  }
  return null;
}

// /proc/net/arp: the MAC of `ip` on `device`, complete (flag 0x2), or null.
export function macFromArp(text, ip, device) {
  for (const line of String(text).split("\n").slice(1)) {
    const [address, , flags, mac, , iface] = line.trim().split(/\s+/);
    if (address !== ip || iface !== device) continue;
    if ((Number.parseInt(flags, 16) & 2) === 0) continue;
    const said = String(mac).toLowerCase();
    return MAC.test(said) && said !== NO_MAC ? said : null;
  }
  return null;
}

// macOS `route -n get default -ifscope <interface>`: its `gateway:` line, or null.
export function gatewayFromRouteGet(text) {
  const found = /^\s*gateway:\s*(\d{1,3}(?:\.\d{1,3}){3})\s*$/m.exec(String(text));
  return found === null ? null : found[1];
}

// macOS `arp -n <ip>`: "? (192.168.1.1) at 0:0:5e:0:53:a on en0 ifscope [ethernet]" — octets
// without their leading zero, put back here. Null for "(incomplete)" or anything else.
export function macFromArpN(text, ip, device) {
  for (const line of String(text).split("\n")) {
    const found = /^\S+ \(([\d.]+)\) at ([0-9a-fA-F:]+) on (\S+)/.exec(line.trim());
    if (found === null || found[1] !== ip || found[3] !== device) continue;
    const parts = found[2].toLowerCase().split(":");
    if (parts.length !== 6 || parts.some((part) => !/^[0-9a-f]{1,2}$/.test(part))) return null;
    const said = parts.map((part) => part.padStart(2, "0")).join(":");
    return said === NO_MAC ? null : said;
  }
  return null;
}

const ASKED = { encoding: "utf8", timeout: 2_000, stdio: ["ignore", "pipe", "ignore"] };

// What macOS says, asked with each command named where it is started.
function askMacOs(command, args) {
  if (command === "route") return execFileSync("route", ["-n", "get", "default", "-ifscope", args[0]], ASKED);
  if (command === "arp") return execFileSync("arp", ["-n", args[0]], ASKED);
  throw new Error(`not asked: ${command}`);
}

// Where an address is now: { device, gateway, mac }, or { problem } in words for the panel and the
// card. `platform`, `read`, `run` and `interfaces` are there for the tests.
export function networkOf(address, { platform = process.platform, read = (file) => fs.readFileSync(file, "utf8"), run = askMacOs, interfaces = os.networkInterfaces() } = {}) {
  if (platform !== "linux" && platform !== "darwin") return { problem: "on this system the listener binds 127.0.0.1 only in this version" };
  const device = interfaceOf(address, interfaces);
  if (device === null) return { problem: `${address} is not on any of this machine's network interfaces now` };
  let gateway = null;
  let mac = null;
  try {
    if (platform === "linux") {
      gateway = gatewayFromRoute(read("/proc/net/route"), device);
      if (gateway !== null) mac = macFromArp(read("/proc/net/arp"), gateway, device);
    } else {
      gateway = gatewayFromRouteGet(run("route", [device]));
      if (gateway !== null) mac = macFromArpN(run("arp", [gateway]), gateway, device);
    }
  } catch {
    return { problem: `the network of ${device} could not be read` };
  }
  if (gateway === null) return { problem: `${device} has no default gateway` };
  if (mac === null) return { problem: `the hardware address of ${device}'s gateway ${gateway} is not known yet` };
  return { device, gateway, mac };
}
