// @openovai/ovai/peer — the ovai peer API as a library: both sides of it, for any Node.js program.
//
// The API is HTTPS with mutual TLS 1.3 between two self-issued certificates: one side listens, the
// other dials it, they pair once with six digits a person compares on both ends, and from then on
// one token carries messages both ways (POST /v1/messages to send, a held GET /v1/messages to
// collect). ovai runs this library for its Leader; a connector or a bot runs it the same way.
// The folder imports nothing but node: builtins and its own files.
//
//   import { createPeers } from "@openovai/ovai/peer";
//
//   const peers = createPeers({
//     root: "/home/me/.local/state/bot/peer", // holds peers.json and peers/ (key, certificate, queues), 0700/0600
//     name: "bot",                            // what this side calls itself while pairing: 1-32 of a-z, 0-9, -
//     wakes: ["no"],                          // optional: a per-peer setting's values, narrow to wide, first the default
//     nameProblem: (as) => null,              // optional: this program's own refusal of a peer's name, in words
//     quiet: () => 300_000,                   // optional: ms a peer's trouble lasts before it is a notice (5 minutes)
//     hooks: {
//       deliver(name, text, { wake, written, unread }) { … return "delivered"; },
//       confirm({ id, side, as, claimed, address, port, network, digits, renewal }) { … },
//     },
//   });
//   await peers.start();                       // reads the table, opens the listener it holds
//   setInterval(() => peers.tick(), 5_000);    // looks at the file, ends what expired, hands over what waits
//   …
//   peers.stop();
//
// Hooks — `deliver` is required; `confirm` is required to pair; every other one may be left out.
//   deliver(name, text, { wake, written, unread })
//       A message from the peer `name`. Answer "delivered" (the program has it), "waiting" (it holds
//       it for later) or "no" (keep it on disk; it is handed over again once `ready` or `starts`).
//       For a message handed over from disk, call `written()` once the program has it for good,
//       and `unread()` if it was given up; the library takes it off disk on `written`.
//   ready() → boolean                 the program takes a message now (default true)
//   starts(wake) → boolean            a message for a peer with this wake starts the program's
//                                     reader now; what it starts waits on disk first (default false)
//   confirm({ id, side, … digits })   a pairing a person must confirm: show `digits` (six, the same on
//                                     both ends) and, once they answer, call peers.answer(id, "pair"
//                                     | "dont-pair"). `side` is "listening" (a client pairs with this
//                                     side) or "dialling" (this side dials). Return a handle, or nothing.
//   dismiss(handle)                   the pairing was answered or ended: take the question down
//   notice(code, data, { once })      what the program is told, as a code and its data: fault,
//                                     table-changed, table-rewritten, paired, not-paired,
//                                     collect-failed and collect-held (each said only once the
//                                     trouble has lasted `quiet`, with `since`), collect-works and
//                                     collect-unheld (when a said one clears), collected-refused, pairing-ends,
//                                     certificate-ends (once: true), listener-on, listener-off,
//                                     listener-closed, listener-port-taken, listener-back,
//                                     listener-stays-off, blocked, unblocked, removed, changed
//   message({ direction, name, text, outcome, why })
//                                     one per message: "in" from a peer, "out" to one, with its
//                                     outcome ("sent", "refused", "not sent") and why
//   secrets() → [{ kind, value }]     values `send` must refuse to carry out (this side's key and
//                                     the tokens it holds are always refused)
//   log(text)                         a line for the program's own log; never a body or a secret
//
// The service — every answer is data, or { refused } in the library's words:
//   listening side   listen(address, { mac }) → { text } | { refused }   (127.0.0.1, or a LAN IPv4
//                    whose gateway MAC is `mac`, from listenNetwork(address)); listenOff();
//                    listenProblem(address); listenNetwork(address);
//                    openWindow({ from, as }) → { open: { from, until } }   (two minutes, for one
//                    client IP; at most three windows and dials an hour)
//   dialling side    pair({ address, port, as }) → { confirming: id }; once paired, a collector holds
//                    a GET open on the other side and hands each message to `deliver`
//   both             answer(id, decision); send(to, text) → { queued: { to, id } } (a client of
//                    this side collects it) | { sent: { to, state } } (posted to a side this one
//                    dials); list(); table(); block(name) → { blocked: { name, dropped } };
//                    unblock(name); remove(name) → { removed: { name, dropped } };
//                    changeOf(name, { wake, in, out, address, port }) → { cert, changes, widens };
//                    applyChange(name, cert, changes) — a program decides what a widening needs
//                    (ovai asks a person on a card); where(); whereIs(address)

export { createPeers, LIMITS } from "./service.mjs";
export {
  CEILING_IN,
  CEILING_OUT,
  DEFAULT_IN,
  DEFAULT_OUT,
  LONGEST_TEXT,
  PEERS_FILE,
  PORTS,
  emptyTable,
  entryDirectory,
  hasIdentity,
  peerNames,
  readTable,
  renew,
  writeTable,
} from "./store.mjs";
export { NAME } from "./pairing.mjs";
