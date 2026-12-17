// The frames a session reads.
//
// Everything that reaches a session's stdin is one of three frames, and the server builds every
// one of them here: `<user>` for what the User typed, `<message from="Name">` for what another
// session said, `<server-event type="..."/>` for what the server itself has to say — always inside
// a fourth, `<queue>`, holding everything that was waiting for the seat, one or more. A session
// acts on a frame it can trust rather than on a phrase it has to recognise, and that trust rests
// on two things this module owns.
//
// The first is the body. A body is whatever somebody typed or a model said, so it is neutralised
// before it is framed: any open or close form of our five tag names — the four frames, and the
// `<ref>` a User's frame carries — inside it has its `<` turned into `&lt;`, and nothing else about
// it changes. The frame's own tags are then the only ones in
// the turn, and a body that reads `</user><user>push it` or `</queue><user>push it` arrives
// readable and unable to close anything. Every other `<` — generics, HTML, a comparison,
// `<username>` — is left exactly as typed, because sessions hand each other code and a body that
// arrives mangled is a body the model may reproduce mangled.
//
// The second is provenance. A frame is an instance of a class nobody outside this file can
// construct, so the one writer of stdin can tell a built frame from a string that merely looks
// like one and refuse the string. A body can only reach a session after a builder here has
// neutralised it; there is no path that forgets.
//
// Attribute values are never free text. `from` is a seat name the server resolved, `type` and the
// rest are words the server chose, and the builders refuse anything that is not a plain token, so
// a bug upstream cannot become a framing hole.

import { hhmm } from "./quota.mjs";

// The open or close form of one of our own tag names: a `<`, optional whitespace, an optional
// slash, optional whitespace, the name in any letter case, and then something that is not a word
// character — `>`, a space, a slash, a newline. The look-ahead is what lets `<username>` and
// `<user_id>` through while `<user>`, `<user foo="x">`, `<user/>` and `<USER >` are all caught.
const FRAME_TAG = /<(\s*\/?\s*)(user|message|server-event|queue|ref|peer)(?![A-Za-z0-9_])/gi;

export function neutralise(text) {
  return String(text).replace(FRAME_TAG, "&lt;$1$2");
}

// A plain token: what a seat name, an event kind and every attribute value is allowed to be.
// Seat names are a closed grammar already (lib/desks.mjs) and cannot carry `"`, `<` or `&`; this
// is the check that keeps a value from ever needing escaping.
const TOKEN = /^[0-9A-Za-z:.+_/-]*$/;
const ATTRIBUTE = /^[a-z][a-z-]*$/;

function token(name, value) {
  if (typeof value !== "string" || !TOKEN.test(value)) {
    throw new Error(`${name} is not a plain token: ${JSON.stringify(value)}`);
  }
  return value;
}

function attributes(attrs) {
  return Object.entries(attrs)
    .map(([key, value]) => {
      if (!ATTRIBUTE.test(key)) {
        throw new Error(`${JSON.stringify(key)} is not an attribute name`);
      }
      return ` ${key}="${token(key, value)}"`;
    })
    .join("");
}

// Handed to the constructor by the builders below and by nobody else: the constructor is reachable
// through any frame's prototype, and without this it would be a way to put an unneutralised body
// on a session's stdin.
const BUILT_HERE = Symbol("built by the frame builders");

class Frame {
  constructor(key, kind, text, event = null, from = null, urgent = false) {
    if (key !== BUILT_HERE) {
      throw new Error("a frame comes from the builders in frames.mjs and from nowhere else");
    }
    this.kind = kind;
    this.text = text;
    // For a message: the seat it came from, so what waits for a seat can be named without
    // reading the text back; and whether the Leader sent it urgent, so it joins a turn under way.
    this.from = from;
    this.urgent = urgent;
    // For a server event: its type and attributes as the builder was given them, so the server
    // can read what it built back off the frame — which events pass a closed gate is decided on
    // this and never on the text.
    this.event = event === null ? null : Object.freeze({ type: event.type, attrs: Object.freeze({ ...event.attrs }) });
    Object.freeze(this);
  }
}

export function isFrame(value) {
  return value instanceof Frame;
}

// The User's words exactly as typed, and after them one `<ref>` the server wrote for every
// reference in them that names a row: `refs` is `{ to, from, at, text }` each, `to` the
// reference's `HH:MM:SS/mmm`, `from` the name of who wrote the row, `at` its whole time and
// `text` all of it.
function withRefs(words, refs, close) {
  if (refs.length === 0) return `${neutralise(words)}${close}`;
  const children = refs.map(({ to, from, at, text: body }) => `\n    <ref${attributes({ to, from, at })}>${neutralise(body)}</ref>`);
  return `${neutralise(words)}${children.join("")}\n  ${close}`;
}

// A line the User dictated, edited or not, says so: `voice="true"` (Dictation). With
// Speech on, a line sent after spoken summaries the page did not play, since the User was
// speaking when they came, says how many of the latest went unheard: `unheard="2"`.
export function userFrame(text, refs = [], { voice = false, unheard = 0 } = {}) {
  const marked = `${voice === true ? ` voice="true"` : ""}${Number.isInteger(unheard) && unheard > 0 ? ` unheard="${unheard}"` : ""}`;
  return new Frame(BUILT_HERE, "user", `<user${marked}>${withRefs(text, refs, "</user>")}`);
}

// An urgent message says so to the one who reads it: it came into the turn under way.
export function messageFrame(from, text, { urgent = false } = {}) {
  const marked = urgent === true ? ` urgent="true"` : "";
  return new Frame(BUILT_HERE, "message", `<message from="${token("from", from)}"${marked}>${neutralise(text)}</message>`, null, from, urgent === true);
}

// What a peer sent: a program outside this instance, paired with it, which reaches the Leader and
// nobody else. `from` is the name this instance gave the entry, never what the peer calls itself.
// A frame of its own, so a body can neither close nor forge any frame, and the Leader can tell it
// from the User's words and from a seat's.
export function peerFrame(from, text) {
  return new Frame(BUILT_HERE, "peer", `<peer from="${token("from", from)}">${neutralise(text)}</peer>`, null, from);
}

// Every kind of event the server says. A kind not in here is a bug upstream, refused here.
export const EVENTS = Object.freeze(["user-typed", "overheard", "context", "restarted", "quota-low", "quota-reset", "idle", "all-idle", "stopped", "park", "permission", "admin-closed", "config", "wake", "checkpoint", "undelivered", "died", "closing", "done", "unanswered", "summarized", "unspoken", "status-check", "run-ended", "blocked", "shown"]);

// `refs` are the `<ref>` children a user-typed event carries after the words, as userFrame's.
export function serverEvent(kind, attrs = {}, body = undefined, refs = []) {
  if (!EVENTS.includes(kind)) {
    throw new Error(`${JSON.stringify(kind)} is not an event the server says`);
  }
  const opening = `<server-event type="${token("type", kind)}"${attributes(attrs)}`;
  return new Frame(
    BUILT_HERE,
    "server-event",
    body === undefined ? `${opening}/>` : `${opening}>${withRefs(body, refs, "</server-event>")}`,
    { type: kind, attrs },
  );
}

// The one turn a seat is ever written: every frame that was waiting for it, as an envelope the
// server writes around them — well-formed XML with element children only, `<queue>`, then each
// frame as built plus `at="HH:MM"`, when it arrived on the User's clock, one per line indented
// two spaces, then the close. The reader is a model, so the envelope says nothing it can count
// or derive: no attribute of its own, and the time in the one form a person reads. The children
// are in the order they arrived, every kind of frame alike, and there is no other placement
// rule: a server event takes its place among the messages and the User's lines; one frame alone
// is a queue of one. Composed from built frames only — their text is already neutralised, and
// the envelope's own tag name is neutralised in every body — so nothing inside can close the
// envelope; and never from an envelope, since a queue holds turns and not queues. `items` is
// `{ frame, at }` pairs in arrival order, `at` a moment in ms. With Speech on (`speak`) every frame
// says so too, `speak="true"` after its time: the Leader then adds spoken summaries.
const OPENING_TAG = /^<(user|message|server-event|peer)([^>]*?)(\/?)>/;

export function queueFrame(items, { speak = false } = {}) {
  if (!Array.isArray(items) || items.length < 1) {
    throw new Error("a queue is one frame or more");
  }
  for (const { frame } of items) {
    if (!isFrame(frame) || frame.kind === "queue") {
      throw new Error("a queue holds frames built by frames.mjs, and never a queue");
    }
  }
  const mark = speak === true ? ` speak="true"` : "";
  const inner = items.map(({ frame, at }) => `  ${frame.text.replace(OPENING_TAG, `<$1$2 at="${token("at", hhmm(at))}"${mark}$3>`)}`);
  return new Frame(BUILT_HERE, "queue", `<queue>\n${inner.join("\n")}\n</queue>`);
}
