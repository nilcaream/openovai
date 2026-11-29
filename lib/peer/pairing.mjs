// The arithmetic of pairing, and the grammar of what crosses the wire: nothing here touches a
// socket or a file, so a shell and this module compute the same bytes and a test can say so.
//
// Every hash input is its fields, each followed by one newline — `printf '%s\n' …` in a shell —
// and every value is lowercase hex. `fC` and `fS` are the SHA-256 of the client's and ovai's
// certificates in DER. The client commits to its nonce before it learns ovai's, and ovai checks
// the commitment when the nonce is revealed; then both compute six digits from both certificates,
// both nonces and both names, and the User compares them.

import crypto from "node:crypto";

const lines = (...fields) => fields.map((field) => `${field}\n`).join("");
const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");

export function commitmentOf(fC, fS, nC) {
  return sha256(lines("ovai-commit", fC, fS, nC));
}

export function digitsOf({ fC, fS, nC, nS, nameC, nameS }) {
  const hash = sha256(lines("ovai-digits", fC, fS, nC, nS, nameC, nameS));
  return String(parseInt(hash.slice(0, 8), 16) % 1_000_000).padStart(6, "0");
}

// Two strings compared in constant time, after hashing, so a length that differs takes as long.
export function same(a, b) {
  const one = crypto.createHash("sha256").update(String(a)).digest();
  const two = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(one, two);
}

export function nonce() {
  return crypto.randomBytes(32).toString("hex");
}

// 32 random bytes as base64url: 43 characters. Given once, kept by ovai only as its hash.
export function newToken() {
  return crypto.randomBytes(32).toString("base64url");
}

export function tokenHash(token) {
  return `sha256:${sha256(String(token))}`;
}

// A name either side gives itself, and every name an entry is filed under here: a-z, 0-9 and -,
// 1–32 long, starting with a letter or a digit. Nothing that can carry a frame or a sentence.
export const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const HEX64 = /^[0-9a-f]{64}$/;
export const TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const ID = /^[0-9]{1,20}$/;

// Names no entry may have, whatever the other side calls itself: the words a frame or a panel
// already means something by.
export const RESERVED = Object.freeze(["user", "leader", "server", "ovai", "peers"]);

// Exactly these keys, each passing its own test: a body with one more, one less or one of the
// wrong kind is not this body.
export function exactly(value, fields) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  const wanted = Object.keys(fields);
  return keys.length === wanted.length && wanted.every((key) => Object.hasOwn(value, key) && fields[key](value[key]));
}

// A text that may reach a session: well-formed Unicode, and no control character but newline and
// tab. A malformed string every later turn re-reads could stop the Leader's turns.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/;
export function textProblem(text) {
  if (typeof text !== "string") return "text is not a string";
  if (!text.isWellFormed()) return "text is not well-formed Unicode";
  if (CONTROL.test(text)) return "text holds a control character other than newline and tab";
  if (text.trim() === "") return "text is empty";
  return null;
}
