// What an instance keeps for its peers, on disk.
//
// `peers.json` at the root holds the grants: where the listener is, if it is on, and one entry per
// paired client or dialled ovai, under the name this instance gave it. `peers/` holds the rest,
// filed by certificate fingerprint and never by a name: this instance's own key and certificate
// (`peers/self/`), and per entry what waits for the Leader (`waiting.jsonl`), what waits for the
// client to collect (`outbox.jsonl`), the ids given out (`ids.json`), and for an ovai this instance
// dials the raw token it holds there (`token`) and the last id it collected (`after`). The
// directory is 0700 and every file 0600, and both are denied to every session's file tools.
//
// While the server runs, its table in memory is the truth. Of a change it finds in the file it
// takes only a narrowing — an entry gone, a block, the listener gone, a narrower wake, a lower
// limit — and every other difference is written back over at once (`narrow`). `ovai peer` in a
// terminal only narrows, so nothing legitimate is lost that way. Both writers stat the file right
// before they replace it and start over if it moved since they read it.
//
// Nothing here imports the chat: the command line and the desk module read this too.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { LOOPBACK, MAC } from "./network.mjs";
import { NAME, RESERVED } from "./pairing.mjs";
import { issue } from "./x509.mjs";

export const PEERS_FILE = "peers.json";
export const PEERS_DIRECTORY = "peers";
export const SELF = "self";
const FILE_MODE = 0o600;
const DIRECTORY_MODE = 0o700;

// The ports a listener tries, in order, and keeps once one is chosen: unassigned, below every
// ephemeral range in use, so no other program's port is taken by chance.
export const PORTS = Object.freeze([21443, 22443, 23443, 24443]);

// Per entry, what it may send us (`in`) and what we may send it (`out`). Configuration, never part
// of the API. `out.bytes` equals `in.bytes`, so two ovais on defaults never send what the other
// refuses.
export const DEFAULT_IN = Object.freeze({ bytes: 16_384, perMinute: 10, perHour: 60, bytesPerHour: 65_536, waiting: 50, waitingBytes: 262_144 });
export const DEFAULT_OUT = Object.freeze({ bytes: 16_384, perHour: 60, bytesPerHour: 65_536, waiting: 50 });
export const LONGEST_TEXT = 100_000;
// How far each limit may be raised, on a card. `bytes` never past the longest text ovai reads.
export const CEILING_IN = Object.freeze({ bytes: LONGEST_TEXT, perMinute: 600, perHour: 3_600, bytesPerHour: 16_777_216, waiting: 1_000, waitingBytes: 16_777_216 });
export const CEILING_OUT = Object.freeze({ bytes: LONGEST_TEXT, perHour: 3_600, bytesPerHour: 16_777_216, waiting: 1_000 });
export const WAKES = Object.freeze(["no", "yes", "parked"]);
// A wider wake starts the Leader in more cases: `yes` when it is stopped, `parked` also when the
// room is parked.
export const WIDTH = Object.freeze({ no: 0, yes: 1, parked: 2 });

export function peersFile(root) {
  return path.join(root, PEERS_FILE);
}

export function peersDirectory(root) {
  return path.join(root, PEERS_DIRECTORY);
}

export function entryDirectory(root, fingerprint) {
  if (!/^[0-9a-f]{64}$/.test(fingerprint)) {
    throw new Error("an entry's directory is named by a fingerprint");
  }
  return path.join(root, PEERS_DIRECTORY, fingerprint);
}

function ensureDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true, mode: DIRECTORY_MODE });
  fs.chmodSync(directory, DIRECTORY_MODE);
}

export function writeFilePrivate(file, text) {
  ensureDirectory(path.dirname(file));
  fs.writeFileSync(file, text, { mode: FILE_MODE });
  fs.chmodSync(file, FILE_MODE);
}

// ------------------------------------------------------------------------------- the instance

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

// This instance's own key and certificate, made the first time they are asked for. Read only at a
// server's start: a renewal is made with the server stopped.
export function identity(root, now = Date.now()) {
  const directory = path.join(peersDirectory(root), SELF);
  const keyFile = path.join(directory, "key.pem");
  const certFile = path.join(directory, "cert.pem");
  if (!fs.existsSync(keyFile) || !fs.existsSync(certFile)) {
    return renew(root, now);
  }
  return { key: fs.readFileSync(keyFile, "utf8"), cert: fs.readFileSync(certFile, "utf8") };
}

export function hasIdentity(root) {
  const directory = path.join(peersDirectory(root), SELF);
  return fs.existsSync(path.join(directory, "key.pem")) && fs.existsSync(path.join(directory, "cert.pem"));
}

export function renew(root, now = Date.now()) {
  ensureDirectory(peersDirectory(root));
  const directory = path.join(peersDirectory(root), SELF);
  const made = issue({ now });
  writeFilePrivate(path.join(directory, "key.pem"), made.key);
  writeFilePrivate(path.join(directory, "cert.pem"), made.cert);
  return { key: made.key, cert: made.cert };
}

// ----------------------------------------------------------------------------------- the table

export function emptyTable() {
  return { peers: {} };
}

// The file's stamp: size, mtime, ctime and inode, so an edit with its mtime set back is still seen
// (a user cannot set ctime). "missing" when there is no file.
export function stampOf(root) {
  try {
    const stat = fs.statSync(peersFile(root), { bigint: true });
    return `${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.ino}`;
  } catch (error) {
    if (error.code === "ENOENT") return "missing";
    throw error;
  }
}

// The file as it is: { table, stamp, raw }, `table` null when it is missing or does not read as a
// table, `raw` its text or null.
export function readTable(root) {
  const stamp = stampOf(root);
  if (stamp === "missing") {
    return { table: null, stamp, raw: null };
  }
  let raw;
  try {
    raw = fs.readFileSync(peersFile(root), "utf8");
  } catch {
    return { table: null, stamp, raw: null };
  }
  try {
    return { table: tableOf(JSON.parse(raw)), stamp, raw };
  } catch {
    return { table: null, stamp, raw };
  }
}

const isLimit = (value) => Number.isInteger(value) && value >= 0;

// Limits as read: each a whole number, and one past its ceiling read as the ceiling — a narrowing,
// so an entry is never lost over it.

function limitsOf(value, ceilings) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const out = {};
  for (const key of Object.keys(ceilings)) {
    if (!isLimit(value[key])) return null;
    out[key] = Math.min(value[key], ceilings[key]);
  }
  return Object.keys(value).length === Object.keys(ceilings).length ? out : null;
}

function entryOf(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const cert = typeof value.cert === "string" && /^sha256:[0-9a-f]{64}$/.test(value.cert) ? value.cert : null;
  const token = value.token === undefined ? undefined : typeof value.token === "string" && /^sha256:[0-9a-f]{64}$/.test(value.token) ? value.token : null;
  const dial =
    value.dial === undefined ? undefined
    : value.dial !== null && typeof value.dial === "object" && typeof value.dial.address === "string" && value.dial.address !== "" && Number.isInteger(value.dial.port) && value.dial.port > 0 && value.dial.port < 65536 ? { address: value.dial.address, port: value.dial.port }
    : null;
  if (cert === null || token === null || dial === null || (token === undefined) === (dial === undefined)) return null;
  if (typeof value.claimed !== "string" || !NAME.test(value.claimed)) return null;
  if (typeof value.until !== "string" || Number.isNaN(Date.parse(value.until))) return null;
  if (typeof value.paired !== "string" || Number.isNaN(Date.parse(value.paired))) return null;
  if (!WAKES.includes(value.wake) || typeof value.blocked !== "boolean") return null;
  const limitsIn = limitsOf(value.in, CEILING_IN);
  const limitsOut = limitsOf(value.out, CEILING_OUT);
  if (limitsIn === null || limitsOut === null) return null;
  return {
    cert,
    ...(token === undefined ? {} : { token }),
    ...(dial === undefined ? {} : { dial }),
    claimed: value.claimed,
    paired: value.paired,
    until: value.until,
    wake: value.wake,
    in: limitsIn,
    out: limitsOut,
    blocked: value.blocked,
  };
}

// A table read from anywhere, held to its shape: an entry that does not read as one is left out,
// a listen that does not read as one is no listen. Null when it is not an object at all.
export function tableOf(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const table = { peers: {} };
  const listen = value.listen;
  // 127.0.0.1 has no gateway; any other address has the MAC of the gateway it was allowed on.
  if (listen !== undefined && listen !== null && typeof listen === "object" && typeof listen.address === "string" && Number.isInteger(listen.port) && listen.port > 0 && listen.port < 65536) {
    if (listen.address === LOOPBACK ? listen.gateway === undefined : typeof listen.gateway === "string" && MAC.test(listen.gateway)) {
      table.listen = { address: listen.address, port: listen.port, ...(listen.gateway === undefined ? {} : { gateway: listen.gateway }) };
    }
  }
  const peers = value.peers !== null && typeof value.peers === "object" && !Array.isArray(value.peers) ? value.peers : {};
  for (const [name, entry] of Object.entries(peers)) {
    const read = NAME.test(name) ? entryOf(entry) : null;
    if (read !== null) table.peers[name] = read;
  }
  return table;
}

// How the table is written, keys in one order, so two writes of one table are the same bytes and
// a difference on disk is a difference in what it says.
export function serialise(table) {
  const peers = {};
  for (const name of Object.keys(table.peers).sort()) {
    const entry = table.peers[name];
    peers[name] = {
      cert: entry.cert,
      ...(entry.token === undefined ? {} : { token: entry.token }),
      ...(entry.dial === undefined ? {} : { dial: { address: entry.dial.address, port: entry.dial.port } }),
      claimed: entry.claimed,
      paired: entry.paired,
      until: entry.until,
      wake: entry.wake,
      in: { ...entry.in },
      out: { ...entry.out },
      blocked: entry.blocked,
    };
  }
  const listen = table.listen === undefined ? undefined : { address: table.listen.address, port: table.listen.port, ...(table.listen.gateway === undefined ? {} : { gateway: table.listen.gateway }) };
  return `${JSON.stringify({ ...(listen === undefined ? {} : { listen }), peers }, null, 2)}\n`;
}

// Replace the file with the table, if the file is still what `stamp` says it was: stat right
// before the rename, and give up (null) when it moved, so the caller reads it again and starts
// over. The new stamp otherwise.
export function writeTable(root, table, stamp) {
  const file = peersFile(root);
  const temporary = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  writeFilePrivate(temporary, serialise(table));
  if (stampOf(root) !== stamp) {
    fs.rmSync(temporary, { force: true });
    return null;
  }
  fs.renameSync(temporary, file);
  return stampOf(root);
}

// ------------------------------------------------------------------------- disk only narrows

// What the file says that the table may take while the server runs: only these five, a whitelist.
// (1) an entry gone, (2) blocked turned to true, (3) listen gone, (4) a narrower wake, (5) a lower
// limit. Every other difference is not taken, whatever it is. `disk` null (missing, or not a
// table) takes nothing. Answers { table, taken, undone }: the table with what was taken, each a
// sentence, and what the file says beyond it, each said without a value — when `undone` is not
// empty the file is written back. `raw` is the file's text: a byte that differs is a difference.
export function narrow(table, disk, raw) {
  const next = structuredClone(table);
  const taken = [];
  if (disk === null) {
    return { table: next, taken, undone: [`${PEERS_FILE} was missing or did not read as a table`] };
  }
  if (next.listen !== undefined && disk.listen === undefined) {
    delete next.listen;
    taken.push("the listener turned off");
  }
  for (const [name, entry] of Object.entries(table.peers)) {
    const there = disk.peers[name];
    if (there === undefined) {
      delete next.peers[name];
      taken.push(`${name} removed`);
      continue;
    }
    const kept = next.peers[name];
    if (!entry.blocked && there.blocked) {
      kept.blocked = true;
      taken.push(`${name} blocked`);
    }
    if (WIDTH[there.wake] < WIDTH[entry.wake]) {
      kept.wake = there.wake;
      taken.push(`${name} wake ${there.wake}`);
    }
    for (const side of ["in", "out"]) {
      for (const key of Object.keys(entry[side])) {
        if (there[side][key] < entry[side][key]) {
          kept[side][key] = there[side][key];
          taken.push(`${name} ${side}.${key} ${there[side][key]}`);
        }
      }
    }
  }
  const undone = raw === serialise(next) ? [] : differences(next, disk);
  return { table: next, taken, undone };
}

// What the file says beyond what the table took, said without a value: a name, and which field.
function differences(table, disk) {
  const said = [];
  if (JSON.stringify(table.listen ?? null) !== JSON.stringify(disk.listen ?? null)) said.push("listen");
  for (const name of Object.keys(disk.peers)) {
    if (table.peers[name] === undefined) said.push(`a new entry ${name}`);
  }
  for (const [name, entry] of Object.entries(table.peers)) {
    const there = disk.peers[name];
    if (there === undefined) continue;
    for (const key of ["cert", "token", "dial", "claimed", "paired", "until", "wake", "in", "out", "blocked"]) {
      if (JSON.stringify(entry[key] ?? null) !== JSON.stringify(there[key] ?? null)) said.push(`${name} ${key}`);
    }
  }
  return said.length === 0 ? ["the file's layout"] : said;
}

// ------------------------------------------------------------------------------------- names

// Every name the entries are filed under, lower case, read from the file as it is — for a hire,
// which must not meet a peer's name. Nothing when there is no file or it does not read.
export function peerNames(root) {
  const { table } = readTable(root);
  return table === null ? [] : Object.keys(table.peers).map((name) => name.toLowerCase());
}

// Why `as` cannot be an entry's name, or null: the grammar, the reserved words, a seat's name in
// any case, this instance's own name.
export function nameProblem(as, { seats = [], own }) {
  if (typeof as !== "string" || !NAME.test(as)) return "as is 1-32 characters of a-z, 0-9 and -, starting with a letter or digit";
  if (RESERVED.includes(as)) return `${as} is a word ovai keeps for itself`;
  if (seats.some((seat) => seat.toLowerCase() === as)) return `${as} is the name of a seat here`;
  if (as === own) return `${as} is this instance's own name`;
  return null;
}

// --------------------------------------------------------------------------------- the queues

export function readLines(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const out = [];
  for (const line of text.split("\n")) {
    if (line === "") continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // A line cut by a crash is not a message.
    }
  }
  return out;
}

export function writeLines(file, items) {
  const temporary = `${file}.${process.pid}.tmp`;
  writeFilePrivate(temporary, items.map((item) => `${JSON.stringify(item)}\n`).join(""));
  fs.renameSync(temporary, file);
}

export function appendLine(file, item) {
  ensureDirectory(path.dirname(file));
  fs.appendFileSync(file, `${JSON.stringify(item)}\n`, { mode: FILE_MODE });
}

export const waitingFile = (root, fingerprint) => path.join(entryDirectory(root, fingerprint), "waiting.jsonl");
export const outboxFile = (root, fingerprint) => path.join(entryDirectory(root, fingerprint), "outbox.jsonl");
const idsFile = (root, fingerprint) => path.join(entryDirectory(root, fingerprint), "ids.json");
export const tokenFile = (root, fingerprint) => path.join(entryDirectory(root, fingerprint), "token");
export const afterFile = (root, fingerprint) => path.join(entryDirectory(root, fingerprint), "after");

// The ids given out to one entry, each side counting up from 1: `in` for what it sent us, `out`
// for what waits for it to collect.
export function idsOf(root, fingerprint) {
  try {
    const ids = JSON.parse(fs.readFileSync(idsFile(root, fingerprint), "utf8"));
    return { in: Number.isInteger(ids.in) ? ids.in : 0, out: Number.isInteger(ids.out) ? ids.out : 0 };
  } catch {
    return { in: 0, out: 0 };
  }
}

export function nextId(root, fingerprint, side) {
  const ids = idsOf(root, fingerprint);
  ids[side] += 1;
  writeFilePrivate(idsFile(root, fingerprint), `${JSON.stringify(ids)}\n`);
  return String(ids[side]);
}

export function readText(file) {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return null;
  }
}

// An entry's directory, gone: its queues, ids and token.
export function forget(root, fingerprint) {
  fs.rmSync(entryDirectory(root, fingerprint), { recursive: true, force: true });
}

// A renewal carries the queues over to the new certificate.
export function carry(root, from, to) {
  const old = entryDirectory(root, from);
  if (!fs.existsSync(old)) return;
  ensureDirectory(peersDirectory(root));
  fs.rmSync(entryDirectory(root, to), { recursive: true, force: true });
  fs.renameSync(old, entryDirectory(root, to));
}

// An entry's end: the earlier of the client certificate's notAfter and the pairing plus a year.
export function untilOf(notAfter, now = Date.now()) {
  const year = now + 365 * 86_400_000;
  const end = Date.parse(notAfter);
  return new Date(Number.isNaN(end) ? year : Math.min(end, year)).toISOString();
}
