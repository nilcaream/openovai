// `ovai peer` in a terminal: the table as it stands, and the two narrowings a person needs with no
// Leader running — block and remove — plus a renewal of this instance's own key, which waits for
// the server to be stopped. It only narrows: what widens a peer is a card on the page.
//
// It writes the way the server does: read, change, stat again, rename, and start over when the
// file moved in between, so neither side's write drops the other's. A running server takes the
// narrowing at its next request, answer or 5 s tick.

import fs from "node:fs";

import * as store from "./store.mjs";

export class PeerError extends Error {}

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
    const read = store.readTable(root);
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
    const { table } = store.readTable(root);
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
