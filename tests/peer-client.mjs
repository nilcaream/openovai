// A client of the peer API for the suites: its own key and certificate, one HTTPS call per
// connection unless a socket is kept, and what came back — a status and a body, or a reset.

import https from "node:https";

import { commitmentOf, digitsOf, nonce } from "../lib/peer/pairing.mjs";
import { fingerprint, issue } from "../lib/peer/x509.mjs";

export function newClient(options = {}) {
  const made = issue(options);
  return { cert: made.cert, key: made.key, fC: fingerprint(made.der) };
}

// One call. `client` null presents no certificate. Answers { status, body, headers, fS } or
// { reset: true, code } when the connection ended with no answer.
export function call(port, client, { host = "127.0.0.1", method = "GET", path = "/", body, raw, token, localAddress, agent = false, timeout = 15_000 } = {}) {
  return new Promise((resolve) => {
    const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    const request = https.request(
      {
        host,
        port,
        method,
        path,
        servername: "ovai",
        rejectUnauthorized: false,
        agent,
        ...(client === null ? {} : { cert: client.cert, key: client.key }),
        ...(localAddress === undefined ? {} : { localAddress }),
        headers: {
          ...(payload === undefined ? {} : { "content-type": "application/json", "content-length": Buffer.byteLength(payload) }),
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        },
        timeout,
      },
      (response) => {
        const fS = fingerprint(response.socket.getPeerCertificate().raw);
        const reused = response.socket.isSessionReused();
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let parsed = null;
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = null;
          }
          resolve({ status: response.statusCode, body: parsed, text, headers: response.headers, fS, reused });
        });
        response.on("error", (error) => resolve({ reset: true, code: error.code }));
      },
    );
    request.on("error", (error) => resolve({ reset: true, code: error.code ?? error.message }));
    request.on("timeout", () => request.destroy(Object.assign(new Error("timed out"), { code: "TIMEOUT" })));
    if (payload !== undefined) request.write(payload);
    request.end();
  });
}

// ovai's certificate fingerprint, as any client sees it before pairing: from the handshake, even
// when the connection is reset after it.
export function serverFingerprint(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    import("node:tls").then(({ default: tls }) => {
      const socket = tls.connect({ host, port, servername: "ovai", rejectUnauthorized: false }, () => {
        const raw = socket.getPeerCertificate().raw;
        socket.destroy();
        resolve(fingerprint(raw));
      });
      socket.on("error", () => resolve(null));
    });
  });
}

// The client's half of the three pairing calls, up to the confirm, which is returned as a promise
// so the suite can press the card in between. `nC` is drawn here unless given, and `reveal` is
// what is revealed (the committed nonce unless a check says otherwise).
export async function pairUpTo(port, client, { host = "127.0.0.1", name = "curl", reveal, localAddress } = {}) {
  const fS = await serverFingerprint(port, host);
  const nC = nonce();
  const commitment = commitmentOf(client.fC, fS, nC);
  const started = await call(port, client, { host, method: "POST", path: "/v1/pairing/start", body: { name, commitment }, localAddress });
  if (started.status !== 200) return { started };
  const revealed = await call(port, client, { host, method: "POST", path: "/v1/pairing/reveal", body: { nonce: reveal ?? nC }, localAddress });
  const digits = digitsOf({ fC: client.fC, fS, nC, nS: started.body.nonce, nameC: name, nameS: started.body.name });
  return { fS, nC, started, revealed, digits };
}

export function confirm(port, client, { host = "127.0.0.1", localAddress } = {}) {
  return call(port, client, { host, method: "POST", path: "/v1/pairing/confirm", localAddress, timeout: 140_000 });
}
