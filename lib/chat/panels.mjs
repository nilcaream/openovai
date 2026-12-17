// What the page shows, decided here and drawn in page.html: which panels there are and where,
// what each one's head says, whether its composer and its stop glyph take input, what the tab
// title carries. Pure: a state in, a state out, no document — so the same code runs under node
// for the checks and in the browser for the page.
//
// A panel is a process (target 3.1). A Worker's panel appears when its process is started and
// goes when its process is gone — dimmed first, and removed after a short while, so a process
// replaced within seconds and a process that died look the same and neither needs a word. The
// Leader's panel is always there: the next thing typed to it starts it. Nothing here reads why
// a process is going: the one word the page has for the life of a session is that the Leader has
// no process, and it says that on the bottom line.

export const PRODUCT = "OpenOv AI";

// How the page stands to the server: on its stream; shutting down — the server said it is
// stopping, and its sessions are writing their desks, which the stream still shows; stopped — the
// server said it has stopped, or its stream dropped while it was stopping; or without a stream
// with no word of a stop — the server gone, or not yet reached again. Nothing is typed into a
// server in any of the last three. Only the last is a fault, and only it is red: a stop the User
// asked for reads as a shutdown in progress, then as done (the Leader's bottom line, stopLine).
export const CONNECTED = "connected";
export const STOPPING = "stopping";
export const STOPPED = "stopped";
export const DISCONNECTED = "disconnected";

// How long a Worker's panel is kept after its process closed, in milliseconds.
export const GONE_AFTER = 30_000;

// The words of the Leader's tool line that are no call: the one on a turn while no call shows,
// said by the server, and the two states off a turn, said by the page — the one while its process
// is up, and the one while there is none.
export const LINE_WORKING = "Working...";
// On a turn while Claude Code tries a failed request again: the try, of how many it makes.
export const LINE_RETRYING = (attempt, of) => `Claude's service failed, trying again (${attempt} of ${of})`;
export const LINE_WAITING = "Waiting for instructions";
export const LINE_LEFT = (name) => `${name} has left`;
// The page's word while it has no stream and was told of no stop: it replaces all of those, and
// the page draws it red.
export const LINE_DISCONNECTED = "Disconnected";
// The words of a stop, in the place of all of those: while the sessions write their desks, then once
// the server said it has stopped. `left` of `of` sessions still running; `timeout` the seconds the
// server gives them; `ended` the sessions the server ended at that deadline, `{ seat, desk }` each.
// Each is said in sentences that end in a full stop, with no colon after a time and no separator:
// "13:08:" reads as a broken time. The separator is the facts line's alone.
export const LINE_SHUTTING_DOWN = "Shutting down.";
const sessionsWord = (count) => (count === 1 ? "session" : "sessions");
const isWord = (count) => (count === 1 ? "is" : "are");
const desksWord = (count) => (count === 1 ? "its desk" : "their desks");
export function stoppingLine(left, of, timeout) {
  if (of === 0) return `${LINE_SHUTTING_DOWN} No session is running.`;
  if (left === 0) return `${LINE_SHUTTING_DOWN} Every desk is written.`;
  if (left === of) return `${LINE_SHUTTING_DOWN} ${of} ${sessionsWord(of)} ${isWord(of)} writing ${desksWord(of)}${timeout === null ? "" : ` (up to ${timeout} s)`}.`;
  return `${LINE_SHUTTING_DOWN} ${left} of ${of} sessions ${isWord(left)} still writing ${desksWord(left)}.`;
}
export function stoppedLine(at, of, ended, gone) {
  const how =
    ended === null || (of === 0 && ended.length === 0)
      ? ""
      : ended.length === 0
        ? " Every session wrote its desk."
        : ended.length === 1
          ? ` ${ended[0].seat} ended at the deadline (${ended[0].desk}).`
          : ` ${ended.map(({ seat, desk }) => `${seat} (${desk})`).join(", ").replace(/, ([^,]*)$/, " and $1")} ended at the deadline.`;
  return `Shut down at ${at}.${how}${gone ? " ovai start starts it again." : ""}`;
}

// Off a turn the line is `state · fact · fact`: the state, then each fact that holds, `Label:
// value`, always in this order — when the server starts the Leader next (its own wake-up or a
// quota reset, whichever comes first: one slot), then the long runs going, by seat. A new fact is
// a new design question, not a line added here. The hover says each in full, one line each.
export const SEPARATOR = " · ";
export const FACT_WAKE = (time) => `Wake-up: ${time}`;
export const FACT_RESET = (time) => `Quota reset: ${time}`;
export const FACT_RUNS = (seats) => `Runs: ${seats.length > RUNS_NAMED ? `${seats.slice(0, RUNS_NAMED).join(", ")} and ${seats.length - RUNS_NAMED} more` : seats.join(", ")}`;
// How many seats the runs fact names before it counts the rest.
export const RUNS_NAMED = 3;

export const HOVER_LEFT = (name) => `${name} is not running. The next message starts a fresh session.`;
export const HOVER_WAKE = (time, why) => `Wake-up at ${time}: ${/[.!?]$/.test(why) ? why : `${why}.`}`;
export const HOVER_RESET = (time, window, name) => `Quota reset at ${time}${window === undefined ? "" : ` (${window} window)`}. The server starts ${name} then.`;
export const HOVER_SOONER = (name) => `A message starts ${name} sooner.`;
export const HOVER_RUN = (run, now) => `${run.seat}: ${run.name}, running ${lasted(new Date(run.started).getTime(), now.getTime())}`;

// A time on the line: the time alone today, the full weekday and the time within the week, the
// date and the time further on.
export function timeSaid(iso, now) {
  const at = new Date(iso);
  const time = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  const days = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
  if (days === 0) return time;
  if (days > 0 && days < 7) return `${WEEKDAYS[at.getDay()]} ${time}`;
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")} ${time}`;
}

// How long something has gone, in words: "25 min", "2 h 14 min", "under a minute".
export function lasted(from, to) {
  const minutes = Math.floor((to - from) / 60_000);
  if (minutes < 1) return "under a minute";
  const hours = Math.floor(minutes / 60);
  return hours === 0 ? `${minutes} min` : `${hours} h ${minutes % 60} min`;
}

// The seats with a run going, each once, in the order their first run started.
function runSeats(runs) {
  return [...new Set((runs ?? []).map((run) => run.seat))];
}

// How long a call on the tool line stays up at least before the next word may replace it, in
// milliseconds.
export const SHOWN_FOR = 1000;

export function fresh() {
  return {
    leader: null,
    user: null,
    chat: null,
    // The instance's root as the title says it.
    instance: "",
    // The version the server runs — a release, or the commit of a build — empty until told.
    version: "",
    // A newer release the server found — `{ version }` — or null: the head names it beside the version.
    release: null,
    // Whether the page may stop and start the server, or update it: not on port 0.
    restartable: false,
    // A stop and start or an update the page asked for, on its way — `{ what, patience, log,
    // since }` — or null: the Leader's line says it while there is no server.
    going: null,
    // A stop the server said it is making — `{ seats, timeout, at, ended, gone }`: the sessions
    // running when it began and the seconds they were given (null when the page learned of it from
    // a refused call), when it said it had stopped and whom it ended at the deadline (null until
    // then), and whether its stream has dropped since — or null.
    stop: null,
    // The account's usage windows as the head says them, null until read.
    quota: null,
    // Voice input as the server holds it — `{ on, state, detail, language }`, state one of off,
    // uninstalled, installing, ready, failed — or null until told: the Leader's voice pill follows it.
    voice: null,
    // Speech as the server holds it — `{ on, state, detail, tab, installed }`, state one of off,
    // installing, ready, failed, unsupported, the id of the tab that plays, and whether the engine
    // is on the machine — or null until told.
    speech: null,
    // Whether auto mode is on for the Leader's session and for the Workers', as the server says:
    // the page has no state of its own for it.
    auto: { leader: false, workers: false },
    // The Leader's status as last confirmed — `{ at, text, since, checking }` — null until the
    // first confirmation. Kept when the stream drops, so the panel still shows it.
    status: null,
    // When the server starts the Leader next and why — `{ at, why }`, with `window` for a quota
    // reset — or null: its line names it.
    wake: null,
    // The long runs going — `{ seat, name, started }` each, oldest first — for the same line.
    runs: [],
    // Names in the order their panels appeared on this page — a new panel never reshuffles the
    // panels the User is reading. A panel that goes leaves the order with it, so a Worker back
    // after a while is one panel, the newest, and not a name listed twice.
    order: [],
    panels: {},
    connection: CONNECTED,
  };
}

function autoIn(data) {
  return { leader: data?.leader === true, workers: data?.workers === true };
}

// What a switch's tooltip says: what it is in and what a click does. `who` is `leader` or `workers`.
const AUTO_FOR = { leader: "the Leader", workers: "the Workers" };

export function autoLabel(who) {
  return `Auto mode for ${AUTO_FOR[who]}`;
}

export function autoTitle(who, on) {
  return on ? `Auto mode is on for ${AUTO_FOR[who]} — click to turn it off` : `Auto mode is off for ${AUTO_FOR[who]} — click to turn it on`;
}

// ------------------------------------------------------------------------------------ placement

// The Leader in the middle; the Workers alternate left, right, left in the order their panels
// appeared, so a panel keeps its side for the life of the page. In a window too narrow for two
// Workers' columns (`oneSide`) they are all on the left, in that same order, and the right is
// empty: the page then gives each panel back the side it had when the window widens.
export function place(seats, leader, order, oneSide = false) {
  const present = new Set(seats);
  const workers = order.filter((name) => name !== leader && present.has(name));
  const left = [];
  const right = [];
  workers.forEach((name, at) => (at % 2 === 0 || oneSide ? left : right).push(name));
  return { left, mid: leader, right };
}

// ------------------------------------------------------------------------------------- the keys

// Enter sends, Shift+Enter is a newline; a key pressed while an input method is composing is
// the input method's.
export function keyAction({ key, shiftKey = false, isComposing = false }) {
  if (key !== "Enter" || isComposing) {
    return null;
  }
  return shiftKey ? "newline" : "send";
}

// The prompts Up brings back into a box: the last HISTORY lines the User typed on that panel, read
// off the panel's own rows, newest first, a line sent twice in a row counted once. A line typed
// to a Worker that the Leader's panel shows (`typedTo`) is that Worker's, not the Leader's.
export const HISTORY = 10;

export function prompts(rows) {
  const typed = [];
  for (const row of (rows ?? []).toReversed()) {
    if (row?.from !== "user" || typeof row.typedTo === "string" || typeof row.text !== "string") continue;
    if (typed.at(-1) === row.text) continue;
    typed.push(row.text);
    if (typed.length === HISTORY) break;
  }
  return typed;
}

// What a key does to the history of a box. Not browsing, Up with the caret at the very start of
// the box (`atStart`) goes back to the newest prompt; any other key is the box's own. Browsing,
// Up goes further back, Down comes forward, Enter takes the prompt shown into the box, and Escape
// leaves it with the draft; every other key is ignored (null).
export function historyKey({ key, shiftKey = false, altKey = false, ctrlKey = false, metaKey = false, isComposing = false }, browsing, atStart) {
  if (browsing) {
    return { ArrowUp: "back", ArrowDown: "forward", Enter: "take", Escape: "leave" }[key] ?? null;
  }
  return key === "ArrowUp" && atStart && !shiftKey && !altKey && !ctrlKey && !metaKey && !isComposing ? "back" : null;
}

// --------------------------------------------------------------------------------------- events

function panelOf(state, about, now) {
  return {
    name: about.name,
    model: about.model ?? "",
    context: typeof about.context === "number" ? about.context : null,
    running: about.running === true,
    busy: about.busy === true,
    // What the seat is at, as the line shows it: the server's words, or null while there are none
    // — off a turn, and on every Worker. A page opened mid-turn shows the snapshot's word at once.
    doing: typeof about.doing === "string" ? about.doing : null,
    // The try Claude Code is on, `{ attempt, of }`, while it tries a failed request again, on
    // every seat; null while it does not.
    retry: about.retry ?? null,
    // When the word showing went up, and the newest word the server said since that has not had
    // its turn on the line yet, or null while none waits.
    doingSince: now,
    next: null,
    dimmed: false,
    stoppedAt: null,
    // Whether a stop of the server closes this process, or closed it: from the stop's first word
    // until the panel's process is seen running on a server that is not stopping.
    closedInStop: false,
    since: now,
    asking: [],
    // null until the page has this panel's history; a panel made from the snapshot gets its rows
    // on the same stream, a panel made from a later `seat` event asks for them.
    rows: null,
    // The indexes of rows the server wrote again after the page drew them — a tool line whose
    // call failed — for the page to mark, and to empty once it has.
    amended: [],
  };
}

// What a seat's `about` object changes on its panel: the facts in the head, and the dim when a
// Worker's process is gone. The panel is made when there is none and the process is running;
// the Leader's is made whether or not it is.
function seen(state, about, now, { fromSnapshot }) {
  const name = about.name;
  let panel = state.panels[name];
  if (panel === undefined) {
    if (about.running !== true && name !== state.leader) {
      return;
    }
    panel = panelOf(state, about, now);
    state.panels[name] = panel;
    state.order.push(name);
    if (fromSnapshot) {
      panel.rows = [];
    }
    return;
  }
  panel.model = about.model ?? panel.model;
  // The context is the running process's own: a seat with no process has none, and the first
  // request of a new one says its own, so the last session's number is never kept.
  panel.context = typeof about.context === "number" ? about.context : null;
  panel.busy = about.busy === true;
  panel.running = about.running === true;
  panel.retry = about.retry ?? null;
  said(panel, typeof about.doing === "string" ? about.doing : null, now);
  if (name === state.leader) {
    return;
  }
  if (panel.running) {
    panel.dimmed = false;
    panel.stoppedAt = null;
    // Running on a server that is not stopping: whatever closes it from now on is not the stop.
    if (state.connection === CONNECTED) panel.closedInStop = false;
  } else if (!panel.dimmed) {
    panel.dimmed = true;
    panel.stoppedAt = now;
  }
}

// A panel taken off the page, and its name out of the order with it.
function gone(state, name) {
  delete state.panels[name];
  state.order = state.order.filter((listed) => listed !== name);
}

// The tool line: what the seat is at. A call stays up SHOWN_FOR at least — one that took a few
// milliseconds is otherwise on the line for one frame, and the User sees that something was there
// and cannot read what. Nothing queues behind it: a word said while a call holds the line waits
// in its place, the newest replacing whatever waited, so when the call has had its time the line
// shows what the seat is at then, never the calls it went through meanwhile. "Working..." holds
// nothing, since it is no call, and the word for no line, null, goes up at once whatever holds
// the line: the turn is over the moment it is over. A word that is the one showing leaves
// nothing waiting, since the line already says it.
function said(panel, word, now) {
  if (word === null || !held(panel, now)) {
    panel.doing = word;
    panel.doingSince = now;
    panel.next = null;
    return;
  }
  panel.next = word === panel.doing ? null : word;
}

// Whether the word showing is a call still in its SHOWN_FOR.
function held(panel, now) {
  return panel.doing !== null && panel.doing !== LINE_WORKING && now - panel.doingSince < SHOWN_FOR;
}

// The word waiting goes up once the call showing has had its time. Answers when it is due, or
// null while none waits.
function settle(panel, now) {
  if (panel.next !== null && !held(panel, now)) {
    panel.doing = panel.next;
    panel.doingSince = now;
    panel.next = null;
  }
  return panel.next !== null ? panel.doingSince + SHOWN_FOR : null;
}

// Every panel's line moved on as far as `now` allows. Answers the soonest moment a waiting word
// is due on any panel, for the page to come back at, or null while none waits anywhere.
export function advance(state, now = Date.now()) {
  let due = null;
  for (const panel of Object.values(state.panels)) {
    const at = settle(panel, now);
    if (at !== null && (due === null || at < due)) {
      due = at;
    }
  }
  return due;
}

// Whether a panel follows its newest row, decided at every tick of the page's timer. A hand that
// moved the rows away from the newest since the last tick — a wheel up, an up key, a finger, the
// bar dragged up — lets the panel go, wherever the rows stand now. Otherwise a panel at the newest
// follows, and one that follows keeps following: a tall row that lands and moves the bottom away
// is no word from the reader, and the page pins the newest back into view.
export function following(follow, atNewest, away) {
  if (away) return false;
  return follow || atNewest;
}

// A panel draws a window of its rows, not all of them: the newest WINDOW rows the reader can see,
// and WINDOW older ones each time the reader scrolls up near the top.
export const WINDOW = 50;

// Where a window of `count` visible rows that ends before `end` begins: the index of the oldest of
// them, counting back from `end`, or 0 when fewer are visible. `counts(index)` says whether the row
// at an index is one the reader can see — one not drawn, or hidden by the comms switch, is not.
export function windowStart(end, count, counts) {
  let seen = 0;
  for (let index = end - 1; index >= 0; index -= 1) {
    if (!counts(index)) continue;
    seen += 1;
    if (seen === count) return index;
  }
  return 0;
}

// Whether any of `rows` from `from` up to `to` has words whose paths the server has not looked up
// yet: such a row is drawn only once they are in (withPaths), so its links open as they always did.
export function unlooked(rows, from, to) {
  for (let index = from; index < to; index += 1) {
    if (typeof rows[index]?.text === "string" && rows[index].viewable === undefined) return true;
  }
  return false;
}

// `rows` with the paths the server looked up for `from` up to `to` (`{ index, viewable, root? }`
// each) put on theirs; a row there it gave none for, one its file no longer has, links nothing
// rather than waiting for ever.
export function withPaths(rows, paths, from, to) {
  for (const { index, viewable, root } of paths) {
    const row = rows[index];
    if (row === undefined || typeof row.text !== "string" || row.viewable !== undefined) continue;
    rows[index] = root === undefined ? { ...row, viewable } : { ...row, viewable, root };
  }
  for (let index = from; index < Math.min(to, rows.length); index += 1) {
    if (typeof rows[index]?.text === "string" && rows[index].viewable === undefined) rows[index] = { ...rows[index], viewable: [] };
  }
  return rows;
}

// Whether a panel loads older rows now: a reader who has let go, within `near` px of
// the top, while rows older than the first one drawn exist. A panel that follows never does: it
// is at its newest, and showing the last WINDOW rows.
export function loadsOlder(follow, scrollTop, near, from) {
  return !follow && from > 0 && scrollTop < near;
}

// The element a panel trimmed to `start` keeps first: of the maps from a row's index to its element
// (`held`), the one at the lowest index from `start` on that is still on the page, or null when
// there is none. What lies before it is taken off.
export function keptFirst(held, start) {
  let keep = null;
  let at = Infinity;
  for (const kept of held) {
    for (const [index, element] of kept) {
      if (index >= start && index < at && element.isConnected) {
        at = index;
        keep = element;
      }
    }
  }
  return keep;
}

// Whether an event says the server now runs another version than the page was drawn by: a
// snapshot, which every connection opens with, naming a version when the page already holds one.
// The page it was served is the old one then, and it fetches the new. `tried` is the version the
// page last reloaded for (kept across the reload): a server that answers a reload with the same
// old page is not asked again, so the page never loops.
export function replaced(state, { name, data }, tried = "") {
  // Only a snapshot says what the server runs; any other event's data may be null.
  if (name !== "snapshot") return false;
  const running = data.version ?? "";
  return state.version !== "" && running !== state.version && running !== tried;
}

// One event from the stream, applied. Answers the state.
export function applyEvent(state, { name, data }, now = Date.now()) {
  switch (name) {
    case "snapshot": {
      state.leader = data.leader;
      state.user = data.user;
      state.chat = data.chat;
      state.instance = data.instance ?? "";
      state.version = data.version ?? "";
      state.release = data.release ?? null;
      state.restartable = data.restartable === true;
      // A snapshot is a server answering: whatever the page asked for has come back.
      state.going = null;
      state.stop = null;
      state.quota = data.quota ?? null;
      state.auto = autoIn(data.auto);
      state.status = data.status ?? null;
      state.wake = data.wake ?? null;
      state.runs = data.runs ?? [];
      state.voice = data.voice ?? null;
      state.speech = data.speech ?? null;
      const listed = new Set(data.sessions.map((about) => about.name));
      for (const about of data.sessions) {
        seen(state, about, now, { fromSnapshot: true });
      }
      for (const name of Object.keys(state.panels)) {
        if (!listed.has(name)) {
          gone(state, name);
        }
      }
      break;
    }
    case "rows": {
      const panel = state.panels[data.seat];
      if (panel !== undefined) {
        panel.rows = [...(panel.rows ?? []).slice(0, data.since), ...data.rows];
      }
      break;
    }
    case "row": {
      const panel = state.panels[data.seat];
      if (panel === undefined || panel.rows === null) {
        break;
      }
      if (data.index === panel.rows.length) {
        panel.rows.push(data.row);
      } else if (data.index > panel.rows.length) {
        panel.rows = null;
      } else {
        // A row the server wrote again, at an index the page holds: it replaces the one there.
        panel.rows[data.index] = data.row;
        panel.amended.push(data.index);
      }
      break;
    }
    case "asking": {
      const panel = state.panels[data.seat];
      if (panel !== undefined) {
        panel.asking = data.pending;
      }
      break;
    }
    case "seat": {
      seen(state, data, now, { fromSnapshot: false });
      break;
    }
    case "wake": {
      state.wake = data ?? null;
      break;
    }
    case "runs": {
      state.runs = data ?? [];
      break;
    }
    case "release": {
      state.release = data ?? null;
      break;
    }
    case "voice": {
      state.voice = data ?? null;
      break;
    }
    case "speech": {
      state.speech = data ?? null;
      break;
    }
    case "going": {
      state.going = { ...data, since: now };
      break;
    }
    case "quota": {
      state.quota = data;
      break;
    }
    case "auto": {
      state.auto = autoIn(data);
      break;
    }
    case "status": {
      state.status = data;
      break;
    }
    // The first word of a stop stands: a refused call that says it again, with nothing in it, or
    // after the server said it had stopped, takes nothing back.
    case "stopping": {
      if (state.connection === STOPPING || state.connection === STOPPED) break;
      state.connection = STOPPING;
      state.stop = { seats: data?.seats ?? null, timeout: data?.timeout ?? null, at: null, ended: null, gone: false };
      // Every session on the page closes in this stop: none of them is a fault, after a start too.
      for (const panel of Object.values(state.panels)) panel.closedInStop = true;
      break;
    }
    case "stopped": {
      state.connection = STOPPED;
      state.stop = { ...(state.stop ?? { seats: null, timeout: null, gone: false }), at: now, ended: data?.ended ?? [] };
      break;
    }
    default:
      break;
  }
  return state;
}

// The page's stream dropped, `now`. With a stop under way it is the server gone, as it said it
// would go: the stop is over, at `now` when the server had not yet said so. With no word of a stop
// the page is without a server. Answers whether the state changed.
export function streamLost(state, now) {
  if (state.connection === STOPPING || state.connection === STOPPED) {
    if (state.stop.gone && state.connection === STOPPED) return false;
    state.stop = { ...state.stop, at: state.stop.at ?? now, gone: true };
    state.connection = STOPPED;
    return true;
  }
  if (state.connection === DISCONNECTED) return false;
  state.connection = DISCONNECTED;
  return true;
}

// What an event is worth telling a reader who is not at the page, read against the state as it
// stands BEFORE the event is applied: a card that was not on its panel — a call stopped on a
// question, a rule to settle — on any panel, and the end of the Leader's turn, however it ended.
// Nothing else: a Worker's turn ends into the Leader's hands, and a row, a seat coming or going,
// a quota reading are a record, read when the reader reads it. Answers the seat and the kind, or
// null.
export const CARD = "card";
export const REPLY = "reply";

export function noticed(state, { name, data }) {
  const panel = state.panels[data?.seat ?? data?.name];
  if (panel === undefined) return null;
  if (name === "asking") {
    const shown = new Set(panel.asking.map((request) => request.id));
    return data.pending.some((request) => !shown.has(request.id)) ? { seat: panel.name, kind: CARD } : null;
  }
  if (name === "seat" && panel.name === state.leader && panel.busy && data.busy !== true) {
    return { seat: panel.name, kind: REPLY };
  }
  return null;
}

// A Worker's panel dimmed for GONE_AFTER is removed; the Leader's never is. Answers the names
// removed.
export function prune(state, now = Date.now()) {
  const removed = [];
  for (const panel of Object.values(state.panels)) {
    if (panel.name !== state.leader && panel.dimmed && panel.stoppedAt !== null && now - panel.stoppedAt >= GONE_AFTER) {
      gone(state, panel.name);
      removed.push(panel.name);
    }
  }
  return removed;
}

// ------------------------------------------------------------------------------------- controls

// Typing into a panel: not while the page has no server to take it, and not into a panel whose
// process is gone. The Leader's composer is never disabled on its own account.
export function composersEnabled(state, name) {
  const panel = state.panels[name];
  return panel !== undefined && state.connection === CONNECTED && !panel.dimmed;
}

// The stop glyph: while a turn is running, on a panel that takes input.
export function stopEnabled(state, name) {
  const panel = state.panels[name];
  return composersEnabled(state, name) && panel.busy;
}

// --------------------------------------------------------------------------------------- marks

// The state word on a Worker's head: what the session is doing — listening between turns, working
// while a turn runs, waiting for you while it asks — with how many questions, when more than one,
// so the head says what is waiting below before the reader scrolls to it. A dimmed panel gets no
// word, and neither does any panel while the page has no stream: the red dot is the mark, and
// the server that would know is not there to ask. The Leader's head has no state word: its dot,
// its bottom line and the cards in its panel say it.
export const LISTENING = "listening";
export const WORKING = "working";
export const WAITING = "waiting for you";
// While Claude Code tries a failed request again: the try, the whole sentence on hover.
export const RETRYING = (attempt, of) => `retrying (${attempt} of ${of})`;

// Whether a panel is the Leader's and has no process: the one panel that stays while it has none.
export function notRunning(state, name) {
  return name === state.leader && !state.panels[name].running;
}

export function stateWord(state, name) {
  const panel = state.panels[name];
  if (name === state.leader || panel.dimmed || state.connection === DISCONNECTED || state.connection === STOPPED) return "";
  if (asking(state, name)) return panel.asking.length > 1 ? `${WAITING} · ${panel.asking.length} prompts` : WAITING;
  if (panel.busy && panel.retry !== null) return RETRYING(panel.retry.attempt, panel.retry.of);
  return panel.busy ? WORKING : LISTENING;
}

// The state word's hover: the Leader's line for a try, in full, while the word says one.
export function stateTitle(state, name) {
  const panel = state.panels[name];
  const retry = panel.retry;
  return retry !== null && stateWord(state, name) === RETRYING(retry.attempt, retry.of) ? LINE_RETRYING(retry.attempt, retry.of) : "";
}

// The dot before a name: red for a process that is gone and for every panel while the page has
// no stream, grey for a Leader with no process — that is no fault — amber while a turn runs,
// green between turns. In a stop a process that closed is no fault either, and is grey, as is
// every panel once the server has stopped, and a Worker's panel that closed in the stop stays grey
// once the page is back on a started server, until it goes.
export const RED = "red";
export const GREY = "grey";
export const AMBER = "amber";
export const GREEN = "green";

export function dot(state, name) {
  const panel = state.panels[name];
  if (state.connection === STOPPED) return GREY;
  if (state.connection === STOPPING && (panel.dimmed || !panel.running)) return GREY;
  if (state.connection === DISCONNECTED) return RED;
  if (panel.dimmed) return panel.closedInStop ? GREY : RED;
  if (notRunning(state, name)) return GREY;
  return panel.busy ? AMBER : GREEN;
}

// What the Leader's bottom line says: a stop and start or an update the page asked for, while there is no
// server to answer; a stop and how far it has got; that the page has no stream; else the server's
// word on a turn, else the state — waiting for instructions, or with no process that it has left —
// and the facts that hold, in their order.
export function pillLine(state, name, now = new Date()) {
  const panel = state.panels[name];
  if (state.connection !== CONNECTED && state.going !== null) return goingLine(state.going, now.getTime());
  if (state.connection === STOPPING) return stopLine(state);
  if (state.connection === STOPPED) {
    const at = new Date(state.stop.at);
    return stoppedLine(timeSaid(at.toISOString(), at), state.stop.seats?.length ?? null, state.stop.ended, state.stop.gone);
  }
  if (state.connection === DISCONNECTED) return LINE_DISCONNECTED;
  const left = notRunning(state, name);
  if (!left && panel.doing !== null && panel.doing !== undefined) return panel.doing;
  const wake = state.wake ?? null;
  const seats = runSeats(state.runs);
  return [
    left ? LINE_LEFT(name) : LINE_WAITING,
    wake === null ? null : wake.window !== undefined ? FACT_RESET(timeSaid(wake.at, now)) : FACT_WAKE(timeSaid(wake.at, now)),
    seats.length === 0 ? null : FACT_RUNS(seats),
  ]
    .filter((part) => part !== null)
    .join(SEPARATOR);
}

// A stop under way: how many of the sessions running when it began still run, of how many. A
// Worker's panel that has gone from the page has closed.
function stopLine(state) {
  const { seats, timeout } = state.stop;
  if (seats === null) return LINE_SHUTTING_DOWN;
  const left = seats.filter((seat) => state.panels[seat]?.running === true).length;
  return stoppingLine(left, seats.length, timeout);
}

// How the Leader's bottom line is drawn, `now`: "off", red, for a page that lost its server with no
// word of a stop, and for a stop and start or an update the page asked for, past its patience;
// "stopping", amber, while a stop, or one of those, is on its way; nothing, as usual, once a stop
// is over and with a stream.
export function pillTone(state, now) {
  if (state.connection === CONNECTED) return "";
  if (state.going !== null) return now - state.going.since < state.going.patience * 1000 ? "stopping" : "off";
  if (state.connection === STOPPING) return "stopping";
  if (state.connection === STOPPED) return "";
  return "off";
}

// The bottom line's hover, off a turn: each part of the line in full, one line each, in the
// line's order — the Leader that has left, the wake-up or the reset, then every run going. Empty
// when the line says nothing more than that the Leader waits, on a turn, and without a stream.
export function pillTitle(state, name, now = new Date()) {
  const panel = state.panels[name];
  if (state.connection !== CONNECTED) return "";
  const left = notRunning(state, name);
  if (!left && panel.doing !== null && panel.doing !== undefined) return "";
  const wake = state.wake ?? null;
  const at = wake === null ? null : timeSaid(wake.at, now);
  return [
    left ? HOVER_LEFT(name) : null,
    wake === null ? null : [wake.window !== undefined ? HOVER_RESET(at, wake.window, name) : HOVER_WAKE(at, wake.why), ...(left ? [HOVER_SOONER(name)] : [])].join(" "),
    ...(state.runs ?? []).map((run) => HOVER_RUN(run, now)),
  ]
    .filter((line) => line !== null)
    .join("\n");
}

export function asking(state, name) {
  const panel = state.panels[name];
  return panel !== undefined && panel.asking.length > 0;
}

// The tab title: the product and the instance, the same whatever is asking — the tab's icon
// carries that, so the title never moves.
export function title(state) {
  return [PRODUCT, state.instance].filter((part) => part !== "").join(" ");
}

// Whether any panel asks: what the tab's icon shows.
export function anyAsking(state) {
  return Object.keys(state.panels).some((name) => asking(state, name));
}

// The head of a panel, in parts: the name, the facts (the model, the context in k when known) and
// the state word. A context not known is not drawn: there is no placeholder.
export function head(state, name) {
  const panel = state.panels[name];
  const facts = [panel.model, panel.context === null ? "" : `${Math.round(panel.context / 1000)}k`];
  return { name: panel.name, info: facts.filter((fact) => fact !== "").join(" "), state: stateWord(state, name), stateTitle: stateTitle(state, name) };
}

// --------------------------------------------------------------------------------------- quota

// The account's usage windows on the Leader's head, one line: the session window and the time
// to its reset, then the weekly window over every model and the weekly window of the one model
// that has its own, each with its reset when the reading gave one. An account without that
// model's window (a dash) has no part for it: there is nothing to say. Nothing while there is no
// reading. A window too narrow for the whole line asks for the short one (`lite`): the
// percentages in that order, "8% / 86% / 20%", no labels and no resets — the tooltip has those.
function windowSaid(label, percent, reset) {
  const named = label === "" ? percent : `${label} ${percent}`;
  return reset === null ? named : `${named} (${reset})`;
}

export function quotaLine(quota, lite = false) {
  if (quota === null) return "";
  const fable = quota.fable !== "-";
  if (lite) return [quota.session, quota.all, ...(fable ? [quota.fable] : [])].join(" / ");
  return [windowSaid("", quota.session, quota.reset), windowSaid("all", quota.all, quota.allReset), ...(fable ? [windowSaid("fable", quota.fable, quota.fableReset)] : [])].join(" · ");
}

// The line's tooltip: when each window resets, on the page's own clock, each from its own moment —
// "5h resets today at 12:12, 7d on Monday at 13:41, 7d fable tomorrow at 23:11, updated at 12:01"
// — and when the reading was taken. A window with no reset is left out.
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function resetSaid(iso, now) {
  const at = new Date(iso);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const day = sameDay(at, now) ? "today" : sameDay(at, tomorrow) ? "tomorrow" : `on ${WEEKDAYS[at.getDay()]}`;
  return `${day} at ${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}

export function quotaTitle(quota, now) {
  if (quota === null) return "";
  const given = Object.entries(quota.resets).filter(([, iso]) => iso !== null);
  const resets = given.map(([window, iso], index) => `${window}${index === 0 ? " resets" : ""} ${resetSaid(iso, now)}`);
  const at = new Date(quota.at);
  return [...resets, `updated at ${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`].join(", ");
}

// The version on the Leader's head is the version the server runs, drawn red while the server knows
// of a newer release; a click on it then asks updateAsk and updates. Its tooltip says what is out
// and how to take it — at a terminal only, on port 0, where the page cannot update.
export function versionTitle(release, restartable) {
  if (release === null) return "";
  const how = restartable ? "Click to update, or at a terminal: ovai stop, ovai update, ovai start." : "To take it: ovai stop, ovai update, ovai start.";
  return `${outLine(release)}. ${how} The Leader turns this notice off on your word (update.check).`;
}

// "0.27.0 is out, released 2026-11-12": the day in the page's own time zone, and no day when the
// server had none to give.
function outLine(release) {
  if (release.published === null || release.published === undefined) return `${release.version} is out`;
  const at = new Date(release.published);
  const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
  return `${release.version} is out, released ${day}`;
}

// The server's own controls on the Leader's head — its stop and start, its update (the red
// version), and the reload of every session's skills and plugins: what each says on hover, and
// what the page asks before the two that stop the server, which closes every Worker as `ovai stop`
// does. They are the server's and never a session's: the forbidden words
// (tests/forbidden-words.json) take out these phrases and no others.
export const RESTART_TITLE = "Restart the server";
export const RELOAD_TITLE = "Reload skills and plugins in every running session";
export const RESTART_ASK = "Restart the server? As at ovai stop, every Worker is closed, and nothing starts them again.";
export function updateAsk(release) {
  return `${outLine(release)}. Update to ${release.version}? As at ovai stop, every Worker is closed, and nothing starts them again. Then the update runs and the server starts.`;
}

// What the Leader's line says while a stop and start or an update the page asked for is on its
// way — the server went, as it should — and, once `patience` seconds passed with no server, where
// to look and how to start one.
export const LINE_GOING = { restart: "Restarting...", update: "Updating..." };
export function goingLine(going, now) {
  if (now - going.since < going.patience * 1000) return LINE_GOING[going.what];
  return `No server ${going.patience} s after the ${going.what}. Its log says why: ${going.log}. ovai start starts it again.`;
}

// ------------------------------------------------------------------------ a repeated call, folded

// Whether a call's line folds into the line drawn last, as one more of the same (×N): the same
// words, and the same end as far as the page knows it — a call that failed and one that did not are
// never one line, nor two that failed for different reasons. A line that is one end of a message
// never folds: each is a click to its own row. `last` is the line drawn last, `{ text, err, why }`,
// or null; `shown` is the row as render.mjs shows it.
export function foldsInto(last, shown) {
  return last !== null && shown.kind === "line" && shown.msg === undefined && last.text === shown.text && last.err === shown.err && last.why === shown.why;
}

// ---------------------------------------------------------------------------- the User's own row

// What the User's own row says of itself: delivered, beside its stamp, once the frame it became
// has gone into the process — the glyph alone where the stamp is the clock alone; until then
// waiting, beside its label — queued for the seat's next step when the seat is busy, sending
// otherwise. A waiting word is drawn as a wait. A row that waited says when it went in, before
// the stamp beside it that is the time it was typed — `waited` is the clock of the write and the
// seconds between; a wait under LATE_AFTER seconds is not a wait.
export const SENDING = "sending...";
export const DELIVERED = "delivered ✓";
export const DELIVERED_GLYPH = "✓";
export const LATE_AFTER = 5;

export function delivery(delivered, busy, name, waited = null) {
  if (delivered) {
    if (waited !== null && waited.seconds >= LATE_AFTER) {
      return { text: `delivered ${waited.clock} ✓`, glyph: DELIVERED_GLYPH, wait: false };
    }
    return { text: DELIVERED, glyph: DELIVERED_GLYPH, wait: false };
  }
  return { text: busy ? `queued — ${name} reads it at its next step` : SENDING, wait: true };
}

// ------------------------------------------------------------------------------ the Leader's status

// What the status row says of itself, beside its stamp, as the User's row does: up to date when
// nothing has reached the Leader since it confirmed, checking while it is on something new or a
// check the User asked waits to reach it, so many new since once its turn ended without
// confirming, and that the Leader stopped while it has no process or the page no stream. The two
// with a glyph give the glyph alone where the stamp is the clock alone. `tone` is the colour.
export const STATUS_WHO = "Status";
export const UP_TO_DATE = "up to date ✓";
export const CHECKING = "checking...";
export const LEADER_STOPPED = "Leader stopped";
export const STATUS_TITLE = (name) => `ask ${name} to check the status`;

export function statusLabel(state) {
  const status = state.status;
  if (state.connection !== CONNECTED || notRunning(state, state.leader)) {
    return { text: LEADER_STOPPED, tone: "muted" };
  }
  if (status.since === 0 && !status.checking) {
    return { text: UP_TO_DATE, glyph: DELIVERED_GLYPH, tone: "ok" };
  }
  if (state.panels[state.leader].busy || status.checking) {
    return { text: CHECKING, tone: "muted" };
  }
  return { text: `${status.since} new since`, glyph: `+${status.since}`, tone: "warn" };
}

// ----------------------------------------------------------------------------------- references

// A click on a row's stamp puts the reference to it (refs.mjs) into the box where the cursor is,
// in place of what is selected: a space before it unless it starts the box or follows one, and a
// space after it unless one follows already. Answers the box's new value and where the cursor goes,
// just after the reference and its space.
export function insertRef(value, start, end, ref) {
  const before = value.slice(0, start);
  const after = value.slice(end);
  const lead = before === "" || /\s$/.test(before) ? "" : " ";
  const trail = /^\s/.test(after) ? "" : " ";
  const put = `${lead}${ref}${trail}`;
  return { value: `${before}${put}${after}`, caret: before.length + put.length + (trail === "" ? 1 : 0) };
}

// The voice pill, at the left of the Leader's pill row, is always there once the server has said
// anything of voice: at rest it is the "Dictate" pill (dictateLine), and whatever dictation or voice
// mode has to say takes its place while it lasts (voiceLine, then speechLine).
//
// What dictation has to say, short: the install, what it is at or why it failed; Listening..., with
// a running clock; Paused at, the clock held; then Transcribing..., until the text lands,
// or Sending... when Send or Enter asked for it to be sent then (`sends`); or, for a second after,
// what came of it, short, with the why in its hover. Null when there is nothing to say. `voice` is the server's voice
// state; `elapsed` is milliseconds; `said` is `{ text, why }`.
export function voiceLine({ voice = null, phase = "idle", elapsed = 0, said = null, sends = false } = {}) {
  if (voice === null) return null;
  // A notice is said whatever Dictation is: Speech's "Not spoken" comes with it off too.
  if (voice.on !== true) return said === null ? null : { look: "said", text: said.text, title: said.why };
  if (voice.state === "installing") {
    return { look: "installing", text: voice.detail, title: "Voice input is being installed on this machine, once; the pill says Dictate again when it is done" };
  }
  if (voice.state === "failed") {
    return { look: "failed", text: "Voice failed, click to retry", title: `Voice input could not be installed: ${voice.detail}. Click here, or press Tab in the box, to try again.` };
  }
  const seconds = Math.max(0, Math.floor(elapsed / 1000));
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  if (phase === "recording") return { look: "recording", text: `Listening... ${clock}`, title: "Listening. Esc aborts, Space pauses, Tab stops and puts the text in the box, Enter sends it" };
  if (phase === "paused") return { look: "paused", text: `Paused at ${clock}`, title: "Paused: nothing is recorded. Space listens again, Esc aborts, Tab stops and puts the text in the box, Enter sends it" };
  if (phase === "working" && sends) return { look: "working", text: "Sending...", title: "It is sent as soon as the text lands. Esc aborts: what is already text lands in the box, unsent, and the rest is dropped" };
  if (phase === "working") return { look: "working", text: "Transcribing...", title: "Enter sends it as soon as the text lands. Esc aborts: what is already text lands in the box, the rest is dropped" };
  if (said !== null) return { look: "said", text: said.text, title: said.why };
  return null;
}

// The voice pill at rest: "Dictate", greyed, never in the red of recording. `voice` is the server's
// voice state and `microphone` whether this page may use one at all (a secure context with
// getUserMedia). With voice input off it is there but does nothing, its hover saying how to turn it
// on; with no install yet its click installs; with no microphone it does nothing and says why.
// `disabled` says whether a click on it, or Tab in the Leader's box, does nothing: after a failed
// install both try again. Null before the server has said anything of voice.
export const DICTATE = "Dictate";
export const DICTATE_OFF_TITLE = "Voice input is off: ask the Leader to turn it on, or switch Dictation on in the settings (the gear)";

export function dictateLine(voice, { microphone = true } = {}) {
  if (voice === null || voice === undefined) return null;
  if (voice.on !== true) return { look: "off", text: DICTATE, title: DICTATE_OFF_TITLE, disabled: true };
  if (voice.state === "uninstalled") {
    return { look: "idle", text: DICTATE, title: `Dictate: the first click, or Tab in the box, installs voice input on this machine, ${DICTATION_SIZE}`, disabled: false };
  }
  if (voice.state === "failed") return { look: "idle", text: DICTATE, title: "", disabled: false };
  if (voice.state !== "ready") return { look: "off", text: DICTATE, title: "", disabled: true };
  if (!microphone) {
    return { look: "off", text: DICTATE, title: "This page cannot reach a microphone: browsers allow one only on a secure page, and this page's own address, http://127.0.0.1 or http://localhost, is one", disabled: true };
  }
  return { look: "idle", text: DICTATE, title: `Dictate (${voice.language}): click, or press Tab in the box, and speak; the text lands in the box for you to read before you send it`, disabled: false };
}

// The controls right of the voice pill while a dictation goes, one per thing it may do, each named
// with its key in its hover: Abort (Esc) stops at once and keeps only what is already text; Pause
// (Space), named for listening again while paused, a play glyph then; Stop (Tab) puts the text in
// the box; Send (Enter) sends it once it lands. All four are there in every state, in the same
// places, so none moves under the mouse; one that does nothing then is greyed: Pause and Stop once
// the recording is being turned into text, and Send too once it was asked for, lit then. `glyph`
// names the drawing. Null while no dictation goes, or while the microphone is still being asked for.
export function voiceControls({ phase = "idle", sends = false } = {}) {
  if (phase !== "recording" && phase !== "paused" && phase !== "working") return null;
  const working = phase === "working";
  return [
    { does: "abort", glyph: "abort", label: "Abort", key: "Esc", disabled: false, on: false, title: "Abort (Esc): stops at once; what is already text lands in the box, the rest is dropped" },
    phase === "paused"
      ? { does: "pause", glyph: "play", label: "Resume", key: "Space", disabled: false, on: true, title: "Resume (Space): listen again" }
      : { does: "pause", glyph: "pause", label: "Pause", key: "Space", disabled: working, on: false, title: "Pause (Space): stop listening for a while, the clock held" },
    { does: "stop", glyph: "stop", label: "Stop", key: "Tab", disabled: working, on: false, title: "Stop (Tab): turns it into text in the box, for you to read before you send it" },
    { does: "send", glyph: "send", label: "Send", key: "Enter", disabled: working && sends, on: sends, title: sends ? "Send (Enter): it is sent as soon as the text lands" : "Send (Enter): turns it into text and sends it as soon as it lands" },
  ];
}

// A dictation is cut at pauses while the User speaks, and each stretch is turned into text at once,
// so at Stop only the last is left. The page keeps the level of each FRAME_MS of the stretch being
// recorded, as RMS in dBFS, and pauseCut answers the frame to cut it at, or -1 to go on:
// never before CUT_FROM; from there the first PAUSE_FRAMES in a row that are quiet, cut in their
// middle; and when CUT_BY comes with no such pause, the middle of the quietest PAUSE_FRAMES between
// the two. Quiet is QUIET_DB or more below the stretch's own loud speech (its 90th percentile), so
// it follows the microphone and the speaker. A stretch is under 30 s, one of Whisper's windows.
export const FRAME_MS = 30;
export const CUT_FROM = Math.round(20_000 / FRAME_MS);
export const CUT_BY = Math.floor(30_000 / FRAME_MS) - 1;
export const PAUSE_FRAMES = 12;
export const QUIET_DB = 25;

export function pauseCut(levels) {
  if (levels.length < CUT_FROM) return -1;
  const loud = [...levels].sort((a, b) => a - b)[Math.floor((levels.length * 9) / 10)];
  const half = PAUSE_FRAMES / 2;
  let quiet = 0;
  for (let at = 0; at < levels.length; at += 1) {
    quiet = levels[at] <= loud - QUIET_DB ? quiet + 1 : 0;
    if (quiet >= PAUSE_FRAMES && at + 1 - half >= CUT_FROM) return at + 1 - half;
  }
  if (levels.length < CUT_BY) return -1;
  let best = CUT_FROM;
  let least = Infinity;
  for (let start = CUT_FROM - half; start + PAUSE_FRAMES <= CUT_BY; start += 1) {
    let sum = 0;
    for (let at = start; at < start + PAUSE_FRAMES; at += 1) sum += levels[at];
    if (sum < least) {
      least = sum;
      best = start + half;
    }
  }
  return best;
}

// How full the voice pill is while a dictation is turned into text, from 0 to 1, `since` the
// milliseconds since the server last said how far it is (`{ done, upto, pace }`, voice.progressOf in
// voice.mjs): from `done` at `pace` a second, a guess on the slow side, and held at FILL_SHORT of
// the way to `upto`, where the stretch being worked on ends. Steady, with no slowing near the end:
// the rest is swept when the text comes. Never back from `shown`, what the pill shows now.
export const FILL_SHORT = 0.9;

export function fillOf(progress, since, shown = 0) {
  if (progress === null) return shown;
  const span = progress.upto - progress.done;
  if (span <= 0) return Math.max(shown, progress.done);
  return Math.max(shown, progress.done + Math.min(FILL_SHORT * span, (progress.pace * Math.max(0, since)) / 1000));
}

// How full the voice pill is while listening, from 0 to 1, so the User sees the voice reach ovai:
// the level of the microphone's latest block (about 100 ms, voice-worklet.js), as RMS in dBFS, empty
// at METER_FLOOR and full at METER_TOP, a voice at a normal distance in between. It rises at once
// and falls by at most METER_FALL a block from `shown`, what the pill shows now, as a meter's
// needle does, so it does not flicker between words.
export const METER_FLOOR = -55;
export const METER_TOP = -15;
export const METER_FALL = 0.15;

export function meterOf(db, shown = 0) {
  const level = Math.min(1, Math.max(0, (db - METER_FLOOR) / (METER_TOP - METER_FLOOR)));
  return Math.max(level, shown - METER_FALL, 0);
}

// What a key does for dictation, on the whole page (`inBox` true for the Leader's box), whatever
// Speech is. At rest only Tab in the Leader's box is read: on its own, it starts a dictation
// when the Dictate pill can be used ("start"). While listening or paused, on the whole page: Tab
// stops and puts the text in the box ("stop"), Enter stops and sends it ("send"), Space pauses and
// listens again ("pause"); a key held down that repeats does nothing more ("hold"). While the speech is
// turned into text, Enter sends it once it lands ("send") and Tab does nothing ("hold"): a second
// Tab just after the one that stopped would otherwise move the focus. Esc is the page's (abort,
// escapeAction), and Shift+Tab still moves the focus. In the box every other key is held while a
// dictation goes, since nothing is typed into it then; elsewhere it does what it does. Null: the
// key does what it does without voice input.
export function voiceKey(event, { usable, phase, inBox = true }) {
  const plain = !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey;
  if (phase === "idle") return inBox && event.key === "Tab" && plain && usable ? "start" : null;
  if (event.key === "Escape" || (event.key === "Tab" && !plain)) return null;
  const listening = phase === "recording" || phase === "paused";
  if (plain && (event.key === "Tab" || event.key === "Enter" || (event.key === " " && listening))) {
    if (event.repeat === true || phase === "starting") return "hold";
    if (event.key === "Enter") return "send";
    if (!listening) return "hold";
    return event.key === "Tab" ? "stop" : "pause";
  }
  return inBox ? "hold" : null;
}

// The speaker button on the Leader's head, and the sheet's Speech switch, which switch Speech, the
// Leader speaking to the User: lit while it is on. It is independent of Dictation, the User speaking
// to the Leader, so it is there and works whatever Dictation is. `speech` is the server's state
// (speech.mjs). The first switch-on installs local text-to-speech, SPEECH_SIZE on disk, and the
// button says so before it is clicked, as the Dictate pill says of dictation's install.
// Measured: 626 MB for the install on this machine (linux-x64), its voices' samples included.
export const SPEECH_SIZE = "about 0.6 GB";

export function speakerButton(speech) {
  if (speech === null || speech === undefined) return { shown: false, on: false, title: "" };
  if (speech.on !== true) {
    if (speech.installed === true) return { shown: true, on: false, title: "Speech is off: click to hear the Leader's answers read aloud as they land. A row's speaker glyph plays its spoken part either way" };
    return { shown: true, on: false, title: `Speech: click to hear the Leader's answers read aloud as they land; the first click installs local text-to-speech on this machine, ${SPEECH_SIZE}` };
  }
  if (speech.state === "installing") return { shown: true, on: true, title: `Speech is being installed (${speech.detail}); click to turn it off` };
  if (speech.state === "failed" || speech.state === "unsupported") return { shown: true, on: true, title: `Speech cannot speak: ${speech.detail}. Click to turn it off` };
  return { shown: true, on: true, title: "Speech is on: the Leader's answers are read aloud as they land. Esc skips one, a second Esc stops them all. Click to turn it off" };
}

// The settings sheet's Speech switch: its line says, before the switch is flipped, what turning it
// on means — the Leader's answers read aloud, made on this machine, and the install its first
// switch-on makes, SPEECH_SIZE on disk, or that it is installed already — and, once on, where the
// install stands. Null before the server has said anything of speech.
export function speechSwitch(speech) {
  if (speech === null || speech === undefined) return null;
  if (speech.on !== true) {
    if (speech.installed === true) return { on: false, what: "The Leader's answers read aloud as they land. Installed here already" };
    return { on: false, what: `The Leader's answers read aloud as they land, made on this machine. Turning it on the first time installs it, ${SPEECH_SIZE}` };
  }
  if (speech.state === "installing") return { on: true, what: "Being installed on this machine" };
  if (speech.state === "failed") return { on: true, what: "Could not be installed — the voice pill retries" };
  if (speech.state === "unsupported") return { on: true, what: "Not on this machine" };
  return { on: true, what: "Each answer's spoken part plays as it lands" };
}

// The voices Speech may speak in, as speech.mjs VOICES has them. The settings sheet's picker
// takes an accent (US or UK) and a sex (female or male) from two toggles, read off Kokoro's name
// (a US, b UK; f, m), and steps through the voices of that pair by their plain names.
export const SPEAK_VOICES = Object.freeze([
  "af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river", "af_sarah", "af_sky",
  "am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "am_santa",
  "bf_alice", "bf_emma", "bf_isabella", "bf_lily",
  "bm_daniel", "bm_fable", "bm_george", "bm_lewis",
]);

// A voice's pair and its plain name: bm_george is UK, male, George.
export function voiceOf(id) {
  return { accent: id[0] === "b" ? "UK" : "US", sex: id[1] === "m" ? "male" : "female", name: id.slice(3, 4).toUpperCase() + id.slice(4) };
}

// The voices of one pair, in the list's order.
export function voicesOf(accent, sex) {
  return SPEAK_VOICES.filter((id) => voiceOf(id).accent === accent && voiceOf(id).sex === sex);
}

// The voice `by` steps from `id` within its own pair, round from the last to the first and back.
export function stepVoice(id, by) {
  const { accent, sex } = voiceOf(id);
  const group = voicesOf(accent, sex);
  return group[(((group.indexOf(id) + by) % group.length) + group.length) % group.length];
}

// The settings sheet's Dictation switch, voice input on and off: its line says, before the switch is
// flipped, what turning it on means — speech turned into text on this machine, the audio never
// leaving it, and the install the first click on the Dictate pill makes, DICTATION_SIZE on disk —
// and, once on, where the install stands and the language it listens for, by its English name:
// changing that is the Leader's (the `settings` tool), so the line says to ask. Off keeps an install
// on disk, so off says whether there is one (`installed`, voice.mjs). Null before the server has
// said anything of voice.
export const DICTATION_SIZE = "about 2.1 GB";

export function dictationSwitch(voice) {
  if (voice === null || voice === undefined) return null;
  if (voice.on !== true) {
    if (voice.installed === true) return { on: false, what: "Speech to text on this machine, the audio never leaves it. Installed here already" };
    return { on: false, what: `Speech to text on this machine, the audio never leaves it. The first click on Dictate installs it, ${DICTATION_SIZE}` };
  }
  if (voice.state === "installing") return { on: true, what: "Being installed on this machine" };
  if (voice.state === "failed") return { on: true, what: "Could not be installed — the voice pill retries" };
  const language = `${languageName(voice.language)} — ask the Leader to change it`;
  if (voice.state === "uninstalled") return { on: true, what: `${language}. The first click on Dictate installs it, ${DICTATION_SIZE}` };
  return { on: true, what: language };
}

function languageName(code) {
  const tag = typeof code === "string" && code !== "" ? code : "en";
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(tag) ?? tag;
  } catch (error) {
    return tag;
  }
}

// Speech's words in the voice pill, when dictation has none to say (voiceLine): while Speech is on,
// the install and why it cannot speak; on or off, that a summary waits for the browser to let this
// page make a sound (`blocked`: a page opened or reloaded by itself may not play before the User
// presses something on it), or that a summary is being said — only while it can be heard, a
// glyph's replay with Speech off too. Null when there is nothing to say.
export function speechLine({ speech = null, playing = false, blocked = false } = {}) {
  if (speech === null) return null;
  if (speech.on === true && speech.state === "installing") {
    return { look: "installing", text: speech.detail, title: "Speech's text-to-speech is being installed on this machine, once" };
  }
  if (speech.on === true && speech.state === "failed") return { look: "failed", text: "Speech failed, click to retry", title: `Speech's text-to-speech could not be installed: ${speech.detail}. Click here to try again.` };
  if (speech.on === true && speech.state === "unsupported") return { look: "said", text: "No Speech here", title: speech.detail };
  if (blocked) return { look: "blocked", text: "Click to hear", title: "The browser lets this page make a sound only once it is clicked, or a key is pressed in it: then the summary is said" };
  if (playing) return { look: "speaking", text: "Speaking...", title: "Esc skips this summary, a second Esc or a click here stops them all" };
  return null;
}

// What a click on the voice pill does, from what the pill showed when it was pressed: `look`, and
// `from`, the line that drew it ("voice" for voiceLine, "speech" for speechLine, "dictate" for
// dictateLine). Only the failure the pill named is tried again: a dictation going while Speech's
// install has failed is never turned into a retry. Then a held-back summary plays (`blocked`), one
// being said stops them all (`playing`), and a usable Dictate pill dictates (`dictate`). Null: nothing.
export function pillPress({ look = null, from = null, blocked = false, playing = false, dictate = false } = {}) {
  if (look === "failed" && from === "voice") return "install";
  if (look === "failed" && from === "speech") return "retry";
  if (look === "blocked" || blocked) return "hear";
  if (playing) return "clear";
  if (dictate) return "dictate";
  return null;
}

// Whether the User is speaking to the Leader, as Speech counts it: from the press that asks
// for the microphone, through the recording, a pause in it and its turning into text, until the
// text lands. A spoken summary that arrives meanwhile is not played over the User.
export function listening({ phase }) {
  return phase !== "idle";
}

// The Leader's rows whose spoken summary the User has not heard, after a click that plays row
// `index` again: hearing one as new as every unheard one leaves none, since the newest says where
// things stand; an older one goes alone.
export function heardOf(unheard, index) {
  if (unheard.size === 0 || index >= Math.max(...unheard)) return new Set();
  const left = new Set(unheard);
  left.delete(index);
  return left;
}

// What a press on the page does to its sound (unlockAudio), and the page coming into view or focus.
// A context the browser held back (`held`, marked by audible) is never let go on: one held while the
// User was on another VT and let go at the return played on with "Speaking..." and nothing heard
// (the User, 2026-12-14). It is closed and what was being said starts again on a
// fresh one ("renew"). Otherwise the context is made, or let go if the browser held it, while Speech
// is on or a sound was asked for (`context`): "wake"; else "none".
export function unlockAction({ held = false, context = false, speech = false }) {
  if (held) return "renew";
  return context || speech ? "wake" : "none";
}

// A click on the speaker glyph of row `index`, with row `playing` being said (null: none): on the
// row being said it stops it; on any other it plays that row. Either way, what was being said
// stops and those waiting are dropped: the User asked for this one, or for quiet.
export function replayAction({ playing = null, index }) {
  return playing === index ? "stop" : "play";
}

// The title of a row's speaker glyph, which is also what it says to a screen reader.
export function replayTitle({ playing = false, unheard = false }) {
  if (playing) return "Stop the spoken summary";
  if (unheard) return "Not played: you were speaking. Play it";
  return "Play the spoken summary again";
}
// A second Esc within this of the first stops every summary waiting, not only the one being said.
export const ESC_AGAIN = 2000;

// What Esc does, in this order: slides the settings sheet up while it is down, aborts a dictation
// going, skips the summary being said, or, pressed again within ESC_AGAIN, stops them all. Null:
// nothing.
export function escapeAction({ sheet = false, dictating = false, playing = false, waiting = 0, lastEscape = null, now = 0 }) {
  if (sheet) return "sheet";
  if (dictating) return "abort";
  if (lastEscape !== null && now - lastEscape <= ESC_AGAIN && (playing || waiting > 0)) return "clear";
  if (playing) return "skip";
  return null;
}

// A click on a bullet of the Leader's status puts `(status/HH:MM:SS/N)` into the box the same way:
// the clock of the status as drawn and the bullet's number, from 1. The status changes at any time
// and the server keeps none of it, so unlike a row's reference this one is spelled out by the page
// itself, at the send, from the bullet it kept at the click; a token it kept nothing for — typed by
// hand, or after a reload — goes as typed.
const STATUS_REF = /\(status\/\d\d:\d\d:\d\d\/\d+\)/g;

export function statusRef(clock, number) {
  return `(status/${clock}/${number})`;
}

// The one line a bullet is quoted with: its text as drawn — the markdown already gone, bold marks,
// backticks and the list's dash with it — on one line.
export function statusQuote(clock, text) {
  return `> Status (${clock}) - ${String(text).replace(/\s+/g, " ").trim()}`;
}

// Code, where a token is text like the rest: a fenced block, from its fence to the closing one or
// to the end when it is never closed, and a span between two runs of backticks of one length.
const CODE = /^ {0,3}(`{3,}|~{3,})[^\n]*(?:\n[\s\S]*?(?:\n {0,3}\1[`~]*[ \t]*(?=\n|$)|$(?![\s\S])))?|(`+)(?!`)[\s\S]*?(?<!`)\2(?!`)/gm;

// What is sent: every token in `text` that `quotes` holds a line for, outside code, as that line on
// a line of its own and no more — what was typed before it ends on the line above, what follows
// starts on the line below, as indented as it was typed; the rest as typed.
export function withQuotes(text, quotes) {
  const code = [...text.matchAll(CODE)].map((block) => [block.index, block.index + block[0].length]);
  let sent = "";
  let from = 0;
  for (const match of text.matchAll(STATUS_REF)) {
    const line = quotes.get(match[0]);
    if (line === undefined || code.some(([start, end]) => match.index >= start && match.index < end)) continue;
    const before = `${sent}${text.slice(from, match.index)}`.trimEnd();
    sent = before === "" ? `${line}\n` : `${before}\n${line}\n`;
    from = match.index + match[0].length;
    let blank = from;
    while (/\s/.test(text.charAt(blank))) blank += 1;
    const lastBreak = text.lastIndexOf("\n", blank - 1);
    from = blank === text.length || lastBreak < from ? blank : lastBreak + 1;
  }
  if (sent === "") return text;
  return from === text.length ? sent.slice(0, -1) : `${sent}${text.slice(from)}`;
}

// A User's row is drawn as typed but for the lines that quote a status bullet: the text in order as
// `{ text, quote }`, a quoting line without the newline that ends it, since it is drawn as a block.
const QUOTE_LINE = /^> Status \(\d\d:\d\d:\d\d\) - /;

export function quoteLines(text) {
  const parts = [];
  let plain = "";
  const lines = String(text).split("\n");
  lines.forEach((line, at) => {
    if (!QUOTE_LINE.test(line)) {
      plain += at === lines.length - 1 ? line : `${line}\n`;
      return;
    }
    if (plain !== "") parts.push({ text: plain, quote: false });
    plain = "";
    parts.push({ text: line, quote: true });
  });
  if (plain !== "") parts.push({ text: plain, quote: false });
  return parts;
}

// The page tells the server a key went into a seat's box at most once in this many milliseconds:
// the typing hold counts from the last one it heard, so a beat well inside its quiet is enough.
export const TYPING_BEAT = 2000;

// Whether a key going into the box at `now` is told, the last one told having been at `last`
// (null for never).
export function typingBeat(last, now) {
  return last === null || now - last >= TYPING_BEAT;
}
