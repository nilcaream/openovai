// The certificate an instance shows its peers, and the one it presents when it dials another.
//
// Node can parse, verify and fingerprint a certificate but has no way to make one, so the DER is
// written here by hand: a self-signed X.509 v3 certificate over an Ed25519 key, CN and one dNSName
// SAN of the constant `ovai` (it names nothing), basicConstraints CA:FALSE and keyUsage
// digitalSignature, both critical, extendedKeyUsage serverAuth and clientAuth (one certificate
// serves both roles), a random serial, valid for a year. curl takes such a certificate as its own
// trust anchor with --cacert, and Node pins it by fingerprint.

import crypto from "node:crypto";

export const CERT_NAME = "ovai";
export const CERT_DAYS = 365;
const DAY = 86_400_000;

function length(n) {
  if (n < 128) return Buffer.from([n]);
  const bytes = [];
  while (n > 0) {
    bytes.unshift(n & 255);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), length(body.length), body]);
const sequence = (...items) => tlv(0x30, Buffer.concat(items));
const set = (...items) => tlv(0x31, Buffer.concat(items));
const integer = (bytes) => tlv(0x02, bytes[0] & 0x80 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes);
const utf8 = (text) => tlv(0x0c, Buffer.from(text, "utf8"));
const bitString = (bytes, unused = 0) => tlv(0x03, Buffer.concat([Buffer.from([unused]), bytes]));
const explicit = (n, body) => tlv(0xa0 | n, body);
const TRUE = Buffer.from([0x01, 0x01, 0xff]);

function oid(dotted) {
  const parts = dotted.split(".").map(Number);
  const out = [40 * parts[0] + parts[1]];
  for (const value of parts.slice(2)) {
    const bytes = [value & 127];
    let rest = value >> 7;
    while (rest > 0) {
      bytes.unshift((rest & 127) | 128);
      rest >>= 7;
    }
    out.push(...bytes);
  }
  return tlv(0x06, Buffer.from(out));
}

// GeneralizedTime, which every date this certificate carries can be written in.
const time = (date) => tlv(0x18, Buffer.from(`${date.toISOString().replace(/[-:T]/g, "").slice(0, 14)}Z`));
const extension = (id, critical, value) => sequence(oid(id), ...(critical ? [TRUE] : []), tlv(0x04, value));

function pem(label, der) {
  return `-----BEGIN ${label}-----\n${der.toString("base64").match(/.{1,64}/g).join("\n")}\n-----END ${label}-----\n`;
}

// A new key and its certificate: { cert, key } as PEM, `der` the certificate's bytes, `notAfter`
// its end. `now` is the moment it starts from; a minute's grace before it, for clocks.
export function issue({ now = Date.now(), days = CERT_DAYS } = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const algorithm = sequence(oid("1.3.101.112"));
  const name = sequence(set(sequence(oid("2.5.4.3"), utf8(CERT_NAME))));
  const extensions = sequence(
    extension("2.5.29.19", true, sequence()),
    extension("2.5.29.15", true, bitString(Buffer.from([0x80]), 7)),
    extension("2.5.29.37", false, sequence(oid("1.3.6.1.5.5.7.3.1"), oid("1.3.6.1.5.5.7.3.2"))),
    extension("2.5.29.17", false, sequence(tlv(0x82, Buffer.from(CERT_NAME)))),
  );
  const serial = crypto.randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x01;
  const notAfter = new Date(now + days * DAY);
  const tbs = sequence(
    explicit(0, integer(Buffer.from([2]))),
    integer(serial),
    algorithm,
    name,
    sequence(time(new Date(now - 60_000)), time(notAfter)),
    name,
    publicKey.export({ type: "spki", format: "der" }),
    explicit(3, extensions),
  );
  const der = sequence(tbs, algorithm, bitString(crypto.sign(null, tbs, privateKey)));
  return { cert: pem("CERTIFICATE", der), key: privateKey.export({ type: "pkcs8", format: "pem" }), der, notAfter: notAfter.toISOString() };
}

// SHA-256 of a certificate's DER, as 64 lowercase hex digits: how a certificate is named
// everywhere here, by the same bytes `openssl x509 -outform DER | sha256sum` hashes.
export function fingerprint(der) {
  return crypto.createHash("sha256").update(der).digest("hex");
}

// The DER of a PEM certificate.
export function derOf(certPem) {
  return Buffer.from(new crypto.X509Certificate(certPem).raw);
}
