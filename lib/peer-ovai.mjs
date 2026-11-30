// ovai's own choices for the peer library (lib/peer), the ones that need no chat: the wake values
// and what each name means here, the words a peer may not be called, the name this instance pairs
// under — and `ovai peer` in a terminal.
//
// `ovai peer` shows the table as it stands, and the two narrowings a person needs with no Leader
// running — block and remove — plus a renewal of this instance's own key, which waits for the
// server to be stopped. It only narrows: what widens a peer is a card on the page. It writes the
// way the server does: read, change, stat again, rename, and start over when the file moved in
// between, so neither side's write drops the other's. A running server takes the narrowing at its
// next request, answer or 5 s tick.

import fs from "node:fs";
import path from "node:path";

import * as store from "./peer/index.mjs";

const { NAME } = store;

export class PeerError extends Error {}

// A peer's wake, narrow to wide: `no` never starts the Leader, `yes` starts a stopped one unless
// the room is parked, `parked` also when it is.
export const WAKES = Object.freeze(["no", "yes", "parked"]);

// Names no entry may have, whatever the other side calls itself: the words a frame or a panel
// already means something by.
export const RESERVED = Object.freeze(["user", "leader", "server", "ovai", "peers"]);

// What this instance calls itself to a peer: its directory's name in the grammar every name here
// has, or `ovai` when nothing of it is left.
export function ownName(root) {
  const cleaned = path
    .basename(path.resolve(root))
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 32)
    .replace(/-+$/, "");
  return NAME.test(cleaned) ? cleaned : "ovai";
}

// Why ovai refuses `as` as a peer's name, beyond the library's grammar: the reserved words, and a
// seat's name in any case.
export function nameProblemHere(as, seats = []) {
  if (RESERVED.includes(as)) return `${as} is a word ovai keeps for itself`;
  if (seats.some((seat) => seat.toLowerCase() === as)) return `${as} is the name of a seat here`;
  return null;
}

// Every name a peer is filed under here, lower case.
export const peerNames = (root) => store.peerNames(root, WAKES);

export const PEER_USAGE = [
  "  ovai peer          the peers: who is paired, blocked, and until when; and the listener",
  "  ovai peer block <name>",
  "                   block a peer at once; a running server ends its connections",
  "  ovai peer remove <name>",
  "                   remove a peer and what waits for it",
  "  ovai peer renew    a new key and certificate for this instance; the server must be stopped,",
  "                   and every peer pairs again",
];

function describe(table) {
  const lines = [];
  lines.push(table.listen === undefined ? "Listener: off" : `Listener: ${table.listen.address}:${table.listen.port}`);
  const names = Object.keys(table.peers).sort();
  if (names.length === 0) {
    lines.push("No peers.");
    return lines.join("\n");
  }
  for (const name of names) {
    const entry = table.peers[name];
    const kind = entry.dial === undefined ? "client" : `ovai at ${entry.dial.address}:${entry.dial.port}`;
    lines.push(`${name}: ${kind}, calls itself ${entry.claimed}, paired ${entry.paired.slice(0, 10)}, ends ${entry.until.slice(0, 10)}, wake ${entry.wake}${entry.blocked ? ", BLOCKED" : ""}`);
  }
  return lines.join("\n");
}

function change(root, name, apply) {
  for (let tries = 0; tries < 5; tries += 1) {
    const read = store.readTable(root, WAKES);
    const table = read.table ?? store.emptyTable();
    const entry = table.peers[name];
    if (entry === undefined) throw new PeerError(`no peer is called ${name} here`);
    const said = apply(table, entry);
    if (store.writeTable(root, table, read.stamp) !== null) return said;
  }
  throw new PeerError(`${store.PEERS_FILE} kept changing while it was written; try again`);
}

// `serving` answers whether a server runs for this instance.
export async function peerHere(root, argv, { serving }) {
  const [verb, name, ...rest] = argv;
  if (verb === undefined) {
    const { table } = store.readTable(root, WAKES);
    console.log(describe(table ?? store.emptyTable()));
    return 0;
  }
  if ((verb === "block" || verb === "remove") && typeof name === "string" && rest.length === 0) {
    const said = change(root, name, (table, entry) => {
      if (verb === "block") {
        if (entry.blocked) return `${name} was already blocked.`;
        entry.blocked = true;
        return `${name} is blocked.`;
      }
      delete table.peers[name];
      fs.rmSync(store.entryDirectory(root, entry.cert.slice("sha256:".length)), { recursive: true, force: true });
      return `${name} is removed, with what waited for it.`;
    });
    console.log(said);
    return 0;
  }
  if (verb === "renew" && name === undefined) {
    if (await serving(root)) {
      throw new PeerError("the server is running: stop it with ovai stop, renew, then start it again");
    }
    store.renew(root);
    console.log("This instance has a new peer key and certificate. Every peer pairs again to reach it.");
    return 0;
  }
  throw new PeerError("peer takes nothing, block <name>, remove <name> or renew");
}
