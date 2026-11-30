// The peer API as a library (`@openovai/ovai/peer`): the folder imports nothing of ovai, and a
// plain program that knows only the package's export pairs with a real ovai and talks both ways —
// the shape a bot or a connector has.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { after, describe, it } from "node:test";

import { heardIn, installed, pageCookie, remove, scratch, secretsIn, source, standInEnvironment, startChat, stopChat, waitFor, waitForAddress, writeStandIn } from "./helpers.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const folder = path.join(repo, "lib", "peer");

describe("the library's folder", () => {
  it("imports nothing but node: builtins and its own files", () => {
    const names = fs.readdirSync(folder).filter((name) => name.endsWith(".mjs"));
    assert.ok(names.includes("index.mjs"));
    for (const name of names) {
      const text = fs.readFileSync(path.join(folder, name), "utf8");
      const specifiers = [...text.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s*["']([^"']+)["']/g), ...text.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)].map((match) => match[1]);
      for (const specifier of specifiers) {
        const own = /^\.\/[a-z0-9-]+\.mjs$/.test(specifier) && fs.existsSync(path.join(folder, specifier));
        assert.ok(specifier.startsWith("node:") || own, `lib/peer/${name} imports ${specifier}`);
      }
    }
  });

  it("is the package's one export, at ./peer", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8"));
    assert.deepEqual(manifest.exports, { "./peer": "./lib/peer/index.mjs" });
  });
});

const base = scratch("peer-library");
const standIn = `${base}-stand-in`;
writeStandIn(standIn);
after(() => remove(base, standIn));

const LEADER = "Martin";

// The program, driven by JSON lines: `next(test)` waits for the first line it said that passes.
function program(root) {
  const child = spawn(process.execPath, [path.join(repo, "tests", "peer-library-bot.mjs"), root], { cwd: path.dirname(root), stdio: ["pipe", "pipe", "pipe"] });
  const said = [];
  let errors = "";
  child.stderr.on("data", (chunk) => {
    errors += chunk;
  });
  readline.createInterface({ input: child.stdout }).on("line", (line) => said.push(JSON.parse(line)));
  return {
    child,
    said,
    errors: () => errors,
    tell: (one) => child.stdin.write(`${JSON.stringify(one)}\n`),
    next: (test) => waitFor(() => said.find(test) ?? null),
  };
}

describe("a program that imports only @openovai/ovai/peer", () => {
  const root = path.join(base, "a");
  remove(root);
  installed({ "--root": root, "--source": source(), "--user": "Mike", "--leader": LEADER, "--leader-model": "opus", "--worker-model": "sonnet", "--port": 0, "--auth": "login" });
  const bot = path.join(base, "bot", "peer");
  fs.mkdirSync(bot, { recursive: true });
  let chat = null;
  let them = null;

  after(async () => {
    them?.tell({ stop: true });
    them?.child.kill();
    await stopChat(chat);
  });

  it("listens, ovai dials it, both sides say Pair, and a message goes each way", { timeout: 60_000 }, async () => {
    them = program(bot);
    const ready = await them.next((one) => one.ready !== undefined || one.refused !== undefined);
    assert.ok(ready?.ready, `the program did not start: ${JSON.stringify(ready)} ${them.errors()}`);
    const { port } = ready.ready;

    const log = path.join(standIn, "a.txt");
    chat = startChat(root, standInEnvironment(standIn, log));
    const url = await waitForAddress(chat);
    assert.ok(url, chat.output);
    const headers = { cookie: pageCookie(root, url), origin: url, "content-type": "application/json" };
    const page = async (method, route, body) => {
      const answered = await fetch(`${url}${route}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: answered.status, body: await answered.json().catch(() => null) };
    };
    await page("POST", `/sessions/${LEADER}/message`, { text: "hello" });
    const secret = await waitFor(() => secretsIn(log)[0] ?? null);
    const tool = async (name, args) => {
      const answered = await fetch(`${url}/mcp/${secret}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
      const body = await answered.json();
      return { text: body.result?.content?.[0]?.text, refused: body.result?.isError === true };
    };

    them.tell({ window: { from: "127.0.0.1", as: "ovai-a" } });
    const opened = await them.next((one) => one.answered?.to === "window");
    assert.ok(opened.answered.result.open, JSON.stringify(opened));
    const dialled = await tool("peer", { pair: { address: "127.0.0.1", port }, as: "bot" });
    assert.equal(dialled.refused, false, dialled.text);
    const card = await waitFor(async () => (await page("GET", `/sessions/${LEADER}/permissions`)).body?.permissions?.find((one) => one.kind === "peer-dial") ?? null);
    const asked = await them.next((one) => one.confirm !== undefined);
    assert.equal(asked.confirm.side, "listening");
    assert.equal(asked.confirm.claimed, "a");
    assert.equal(card.claimed, "bot");
    assert.equal(asked.confirm.digits, card.digits);
    await page("POST", `/sessions/${LEADER}/permission`, { id: card.id, decision: "pair" });
    them.tell({ answer: { id: asked.confirm.id, decision: "pair" } });
    assert.ok(await waitFor(async () => JSON.parse((await tool("peer", {})).text).peers.some((one) => one.name === "bot") || null));
    assert.ok(await them.next((one) => one.notice?.code === "paired"));

    const sent = await tool("peer_send", { to: "bot", text: "Hello from ovai." });
    assert.equal(sent.text, "bot's Leader has it");
    assert.deepEqual((await them.next((one) => one.deliver !== undefined)).deliver, { name: "ovai-a", text: "Hello from ovai." });

    them.tell({ send: { to: "ovai-a", text: "Hello from the bot." } });
    assert.equal((await them.next((one) => one.answered?.to === "send")).answered.result.queued?.to, "ovai-a");
    assert.ok(await waitFor(() => heardIn(log).includes('<peer from="bot">Hello from the bot.</peer>') || null));

    them.tell({ limit: { name: "ovai-a", perHour: 600 } });
    assert.match((await them.next((one) => one.answered?.to === "limit")).answered.result.text ?? "", /in\.perHour 60 → 600/);
  });
});
