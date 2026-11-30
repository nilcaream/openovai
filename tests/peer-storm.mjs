// The storm and malformed-input run against a peer listener: the gate before any listener binds an
// address other than loopback. Used by tests/peer-storm.test.mjs in-process, and run by hand
// against a real instance:
//
//   node tests/peer-storm.mjs <port> <client directory> <page url> [<listener address>]
//
// where the client directory is what tests/peer-pair.sh left (client.crt, client.key, token), and
// the listener address is 127.0.0.1 unless given. Against a listener on a network address of this
// machine, the storm comes from that address and from 127.0.0.2-4.
// It prints one line per stage and exits 0 only when, afterwards, the page answers and the paired
// client still sends.

import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import tls from "node:tls";
import { fileURLToPath } from "node:url";

import { call } from "./peer-client.mjs";

const settle = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function raw(port, host, address, bytes, { hold = 200 } = {}) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host, localAddress: address }, () => {
      if (bytes !== null) socket.write(bytes);
      setTimeout(() => {
        socket.destroy();
        resolve("held");
      }, hold);
    });
    socket.on("error", () => resolve("error"));
    socket.on("close", () => resolve("closed"));
  });
}

// A TLS connection with the client's certificate that writes `request` raw, `slow` ms between bytes.
function speak(port, host, client, request, { slow = 0, wait = 3_000 } = {}) {
  return new Promise((resolve) => {
    let heard = "";
    const socket = tls.connect({ host, port, servername: "ovai", rejectUnauthorized: false, cert: client.cert, key: client.key }, async () => {
      if (slow === 0) {
        socket.write(request);
      } else {
        for (const byte of Buffer.from(request)) {
          if (socket.destroyed) break;
          socket.write(Buffer.from([byte]));
          await settle(slow);
        }
      }
    });
    socket.on("data", (chunk) => (heard += chunk));
    socket.on("error", () => {});
    socket.on("close", () => resolve(heard.split("\r\n")[0] || "closed"));
    setTimeout(() => {
      socket.destroy();
      resolve(heard.split("\r\n")[0] || "no answer");
    }, wait);
  });
}

export async function storm({ port, host = "127.0.0.1", client, token, say = () => {} }) {
  const addresses = [host, "127.0.0.2", "127.0.0.3", "127.0.0.4"];
  // Connections over the caps, from one address and from several.
  const flood = [];
  for (const address of addresses) for (let n = 0; n < 40; n += 1) flood.push(raw(port, host, address, null, { hold: 500 }));
  say(`storm: ${(await Promise.all(flood)).filter((one) => one === "closed").length} of ${flood.length} connections dropped by the caps`);
  await settle(200);
  // Half handshakes, garbage and an oversized ClientHello.
  const hello = Buffer.from([0x16, 0x03, 0x01, 0x02, 0x00, 0x01, 0x00, 0x01, 0xfc, 0x03, 0x03]);
  const oversized = Buffer.concat([Buffer.from([0x16, 0x03, 0x01, 0xff, 0xff]), Buffer.alloc(70_000, 0x41)]);
  const odd = await Promise.all([
    raw(port, host, addresses[0], hello, { hold: 4_000 }),
    raw(port, host, addresses[1], Buffer.alloc(8_192, 0xff)),
    raw(port, host, addresses[2], oversized),
    raw(port, host, addresses[3], "GET / HTTP/1.1\r\nHost: ovai\r\n\r\n"),
  ]);
  say(`malformed handshakes: ${odd.join(", ")}`);
  // Malformed HTTP from a paired client.
  const auth = `Authorization: Bearer ${token}\r\n`;
  const answers = [];
  answers.push(await speak(port, host, client,`GET /v1/messages HTTP/1.1\r\nHost: ovai\r\n${auth}X-Big: ${"a".repeat(20_000)}\r\n\r\n`));
  answers.push(await speak(port, host, client,`POST /v1/messages HTTP/1.1\r\nHost: ovai\r\n${auth}Content-Length: 300000\r\n\r\n${"x".repeat(150_000)}`));
  answers.push(await speak(port, host, client,`POST /v1/messages HTTP/1.1\r\nHost: ovai\r\n${auth}Content-Length: 9\r\n\r\n{not json`));
  answers.push(await speak(port, host, client,`POST /v1/messages HTTP/1.1\r\nHost: ovai\r\n${auth}Content-Length: 17\r\n\r\n{"text":"\\udc00"}`));
  answers.push(await speak(port, host, client,`POST /v1/messages HTTP/1.1\r\nHost: ovai\r\n${auth}Transfer-Encoding: chunked\r\n\r\nzz\r\n`));
  answers.push(await speak(port, host, client,`POST /v1/messages HTTP/1.1\r\nHost: ovai\r\n${auth}Content-Length: 14\r\n\r\n{"text":"hi"}`, { slow: 2_000, wait: 14_000 }));
  say(`malformed requests: ${answers.join(" | ")}`);
  const slowEnded = answers.at(-1) !== "no answer";
  await settle(1_000);
  const after = await call(port, client, { host, method: "POST", path: "/v1/messages", body: { text: "after the storm" }, token });
  say(`a paired client after the storm: ${after.status ?? after.code}`);
  return { sent: after.status === 202, slowEnded };
}

async function main([port, directory, page, host = "127.0.0.1"]) {
  const client = { cert: fs.readFileSync(path.join(directory, "client.crt"), "utf8"), key: fs.readFileSync(path.join(directory, "client.key"), "utf8") };
  const token = fs.readFileSync(path.join(directory, "token"), "utf8").trim();
  const { sent } = await storm({ port: Number(port), host, client, token, say: (line) => console.log(line) });
  let pageUp = false;
  try {
    pageUp = (await fetch(`${page}/health`)).status === 200;
  } catch {
    pageUp = false;
  }
  console.log(`the page after the storm: ${pageUp ? "answers" : "DOES NOT ANSWER"}`);
  return sent && pageUp ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
