// This instance as the client of another ovai: one call per connection, to a certificate pinned
// by fingerprint, and every answer read as hostile input.
//
// The machine this instance dials is the one the setup keeps at arm's length, and a response can't
// be answered with a 429, so what is read here is held to the bar a request to our own listener is
// held to: a hard stop in bytes counted as read, a timeout per call, and fields exactly as the API
// says. Over any of them the call ends, its connection is destroyed, and nothing of the answer is
// used. The certificate is checked before a single byte is sent, so the token never reaches a
// server that is not the pinned one.

import http from "node:http";
import tls from "node:tls";

import { fingerprint } from "./x509.mjs";

// What a call is allowed: bytes and time. Configuration, never part of the API.
export const CLIENT_LIMITS = Object.freeze({
  getBytes: 1_048_576,
  otherBytes: 4_096,
  connect: 10_000,
  call: 10_000,
  confirm: 130_000,
  waitExtra: 10_000,
});

// Answers { status, body, headers, fS, notAfter } — `body` the parsed JSON, or undefined when the
// answer was not JSON — or { error } in this instance's own words when the call did not complete.
// `cancel`, when given, is an object the call puts `now` on: calling it ends the call at once, its
// connection destroyed — how a block reaches a held GET.
export function request({ address, port, identity, pin = null, method = "GET", path, body, token, most, timeout, cancel = null }) {
  return new Promise((resolve) => {
    let settled = false;
    let socket = null;
    const done = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket?.destroy();
      } catch {
        // Gone already.
      }
      resolve(value);
    };
    const timer = setTimeout(() => done({ error: "the other ovai did not answer in time" }), timeout);
    timer.unref?.();
    if (cancel !== null) cancel.now = () => done({ error: "stopped" });
    try {
      socket = tls.connect({
        host: address,
        port,
        servername: "ovai",
        cert: identity.cert,
        key: identity.key,
        minVersion: "TLSv1.3",
        rejectUnauthorized: false,
      });
    } catch (error) {
      done({ error: `could not connect: ${error.code ?? error.message}` });
      return;
    }
    socket.on("error", (error) => done({ error: `the connection failed: ${error.code ?? "error"}` }));
    socket.once("secureConnect", () => {
      const peer = socket.getPeerCertificate();
      if (peer?.raw === undefined) {
        done({ error: "the other side showed no certificate" });
        return;
      }
      const fS = fingerprint(peer.raw);
      if (pin !== null && fS !== pin) {
        done({ error: "the other side's certificate is not the one pinned here" });
        return;
      }
      const notAfter = peer.valid_to === undefined ? null : new Date(peer.valid_to).toISOString();
      if (method === null) {
        done({ fS, notAfter });
        return;
      }
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const outgoing = http.request({
        createConnection: () => socket,
        method,
        path,
        headers: {
          host: "ovai",
          connection: "close",
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
          ...(payload === undefined ? { "content-length": 0 } : { "content-type": "application/json", "content-length": Buffer.byteLength(payload) }),
        },
      });
      outgoing.on("error", (error) => done({ error: `the call failed: ${error.code ?? "error"}` }));
      outgoing.on("response", (response) => {
        response.on("error", () => done({ error: "the answer broke off" }));
        const declared = Number(response.headers["content-length"]);
        if (Number.isFinite(declared) && declared > most) {
          done({ error: "the other ovai's answer was over the size this instance reads" });
          return;
        }
        const chunks = [];
        let size = 0;
        response.on("data", (chunk) => {
          size += chunk.length;
          if (size > most) {
            done({ error: "the other ovai's answer was over the size this instance reads" });
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => {
          if (settled) return;
          let parsed;
          try {
            parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {
            parsed = undefined;
          }
          done({ status: response.statusCode, body: parsed, headers: response.headers, fS, notAfter });
        });
      });
      if (payload !== undefined) outgoing.write(payload);
      outgoing.end();
    });
  });
}

// The sentence the program is given for a status the other ovai answered: the library's own, never
// the other side's text, which is read only to check its shape and then dropped.
export function sentenceForStatus(status, retry) {
  switch (status) {
    case 400:
      return "the other ovai refused it as malformed";
    case 401:
      return "the other ovai does not accept this instance's token";
    case 403:
      return "this instance is blocked there, or the pairing has ended";
    case 413:
      return "too long for the other ovai";
    case 429:
      return `over the other ovai's limit; try again in ${retry} s`;
    case 503:
      return "the other ovai is stopping";
    default:
      return `the other ovai answered ${status}`;
  }
}

// A Retry-After taken within 1 s to 1 h.
export function retryOf(headers) {
  const said = Number.parseInt(String(headers?.["retry-after"] ?? ""), 10);
  return Number.isFinite(said) ? Math.min(3600, Math.max(1, said)) : 60;
}
