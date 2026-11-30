// A program outside ovai that speaks the peer API through the library alone, the way a bot or a
// connector does: it imports `@openovai/ovai/peer` by the package's own name — so through its
// "exports" and nothing else — listens on 127.0.0.1, and pairs and talks with whoever dials it.
//
//   node tests/peer-library-bot.mjs <root>
//
// It is driven by JSON lines on stdin and says what happens as JSON lines on stdout:
//   in:  {"window":{"from","as"}}  {"answer":{"id","decision"}}  {"send":{"to","text"}}
//        {"limit":{"name","perHour"}}  {"stop":true}
//   out: {"ready":{"port"}}  {"confirm":{…}}  {"deliver":{"name","text"}}  {"notice":{"code","data"}}
//        {"answered":{"to","result"}}

import readline from "node:readline";

import { createPeers } from "@openovai/ovai/peer";

const say = (one) => process.stdout.write(`${JSON.stringify(one)}\n`);

const peers = createPeers({
  root: process.argv[2],
  name: "bot",
  ports: [0],
  hooks: {
    deliver(name, text) {
      say({ deliver: { name, text } });
      return "delivered";
    },
    confirm(pairing) {
      say({ confirm: pairing });
      return pairing.id;
    },
    notice: (code, data) => say({ notice: { code, data } }),
    secrets: () => [{ kind: "the bot's API key", value: "sk-not-a-real-key-0123456789" }],
  },
});

await peers.start();
const listening = await peers.listen("127.0.0.1");
if (listening.refused !== undefined) {
  say({ refused: listening.refused });
  process.exit(1);
}
const ticking = setInterval(() => peers.tick(), 1_000);
say({ ready: { port: peers.where().port } });

for await (const line of readline.createInterface({ input: process.stdin })) {
  const asked = JSON.parse(line);
  if (asked.window !== undefined) say({ answered: { to: "window", result: peers.openWindow(asked.window) } });
  if (asked.answer !== undefined) say({ answered: { to: "answer", result: await peers.answer(asked.answer.id, asked.answer.decision) } });
  if (asked.send !== undefined) say({ answered: { to: "send", result: await peers.send(asked.send.to, asked.send.text) } });
  if (asked.limit !== undefined) {
    const change = peers.changeOf(asked.limit.name, { in: { perHour: asked.limit.perHour } });
    say({ answered: { to: "limit", result: change.refused === undefined ? peers.applyChange(asked.limit.name, change.cert, change.changes) : change } });
  }
  if (asked.stop === true) break;
}
clearInterval(ticking);
peers.stop();
