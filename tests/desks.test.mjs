// A desk is one directory, and filing it away is moving it.
//
// A person in an instance is `desks/<Name>/`: the desk file, the persona the session was last
// started with, the conversation the chat kept for it, the model when one was named, and whatever
// the session itself kept there. Retiring the desk moves that directory whole into
// `archive/<day>-<Name>-<slug of the final title>/`, withdraws the rule that made it the
// person's to write in, and frees the name. This suite reads the directory before and after, and
// the settings with it — the check `tests/inspect.mjs` makes is one rule per desk and nothing
// wider, so a rule left behind is a failure here, not untidiness.
//
// Every mutation in tests/mutations-desks.json names the check it was written to redden.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { LONGEST_STATUS, LONGEST_TITLE, POOL, REFUSED_STATUS, REFUSED_TITLE, archiveFor, conversationFile, deskHeader, headerFields, hire, isModel, nextName, personaFile, retire, splitModel, writeDeskHeader } from "../lib/desks.mjs";
import { settingsProblems } from "./inspect.mjs";
import { installed, remove, scratch, source } from "./helpers.mjs";

const USER = "Mike";
const LEADER = "Martin";
const WORKER = "Paul";
const CHOSEN = "opus";

const instance = scratch("desks-test");
const settings = () => path.join(instance, ".claude", "settings.json");
const allow = () => JSON.parse(fs.readFileSync(settings(), "utf8")).permissions.allow;

before(() => {
  installed({
    "--root": instance,
    "--source": source(),
    "--user": USER,
    "--leader": LEADER,
    "--leader-model": "sonnet",
    "--worker-model": "haiku",
    "--port": 0,
    "--auth": "login",
  });
});

after(() => remove(instance));

describe("retiring a desk", () => {
  let filed;
  let where;
  let day;

  before(() => {
    hire(instance, WORKER, CHOSEN);
    // What the chat writes there while the session runs, and what the session keeps for itself.
    fs.writeFileSync(personaFile(instance, WORKER), `You are ${WORKER}.\n`);
    fs.writeFileSync(conversationFile(instance, WORKER), "[]\n");
    fs.mkdirSync(path.join(instance, "desks", WORKER, "proof"), { recursive: true });
    fs.writeFileSync(path.join(instance, "desks", WORKER, "proof", "run.md"), "measured\n");
    writeDeskHeader(instance, WORKER, { title: "Winding up the desks review" });
    day = new Date().toISOString().slice(0, 10);
    const archive = archiveFor(instance, WORKER);
    where = archive.where;
    filed = retire(instance, WORKER, archive.at);
  });

  it("files the desk under the day, the name and the slug of the final title", () => {
    assert.equal(where, `archive/${day}-${WORKER}-winding-up-the-desks-review`);
  });

  it("moves the whole directory: the desk, the model, the persona, the conversation, and what the session kept", () => {
    const archived = path.join(instance, where);
    assert.deepEqual(fs.readdirSync(archived).sort(), ["MODEL", "STATE.md", "conversation.json", "persona.md", "proof"]);
    assert.equal(fs.readFileSync(path.join(archived, "proof", "run.md"), "utf8"), "measured\n");
    assert.equal(fs.readFileSync(path.join(archived, "MODEL"), "utf8"), `${CHOSEN}\n`);
  });

  it("says what it filed, one entry per thing in the directory", () => {
    assert.deepEqual(filed.map((entry) => path.basename(entry)).sort(), ["MODEL", "STATE.md", "conversation.json", "persona.md", "proof"]);
  });

  it("leaves nothing under desks/ for that name", () => {
    assert.equal(fs.existsSync(path.join(instance, "desks", WORKER)), false);
    assert.deepEqual(fs.readdirSync(path.join(instance, "desks")), [LEADER]);
  });

  it("withdraws the rule that made the directory the worker's", () => {
    assert.deepEqual(allow().filter((rule) => rule.includes(`desks/${WORKER}/`)), []);
  });

  it("leaves the instance holding exactly the standing rules and the Leader's rule", () => {
    assert.deepEqual(settingsProblems(settings()), []);
  });

  it("frees the name: hiring it again opens a fresh desk", () => {
    const written = hire(instance, WORKER);
    assert.ok(written.some((entry) => entry.endsWith(path.join("desks", WORKER, "STATE.md"))));
    assert.deepEqual(fs.readdirSync(path.join(instance, "desks", WORKER)), ["STATE.md"]);
    assert.deepEqual(settingsProblems(settings()), []);
  });

  it("files a second leaving of the same name and title on the same day under a number", () => {
    writeDeskHeader(instance, WORKER, { title: "Winding up the desks review" });
    const again = archiveFor(instance, WORKER);
    assert.equal(again.where, `${where}-2`);
    retire(instance, WORKER, again.at);
  });
});

describe("what a desk without a title is filed under", () => {
  const NAMELESS = "Quinn";

  it("is the day and the name alone, never a guess", () => {
    hire(instance, NAMELESS);
    const archive = archiveFor(instance, NAMELESS);
    assert.equal(archive.where, `archive/${new Date().toISOString().slice(0, 10)}-${NAMELESS}`);
    retire(instance, NAMELESS, archive.at);
  });
});

describe("what the rule check says about desks", () => {
  const ODD = "Wren";

  it("names a desk that was opened without its rule", () => {
    fs.mkdirSync(path.join(instance, "desks", ODD), { recursive: true });
    fs.writeFileSync(path.join(instance, "desks", ODD, "STATE.md"), "<!-- DESK | title: -->\n");
    const problems = settingsProblems(settings());
    assert.equal(problems.length, 1, JSON.stringify(problems));
    assert.match(problems[0], new RegExp(`Edit\\(/desks/${ODD}/\\*\\*\\)`));
    fs.rmSync(path.join(instance, "desks", ODD), { recursive: true, force: true });
  });

  it("names a rule held for a desk nobody has", () => {
    const held = JSON.parse(fs.readFileSync(settings(), "utf8"));
    const widened = { ...held, permissions: { ...held.permissions, allow: [...held.permissions.allow, `Edit(/desks/${ODD}/**)`] } };
    fs.writeFileSync(settings(), `${JSON.stringify(widened, null, 2)}\n`);
    const problems = settingsProblems(settings());
    assert.equal(problems.length, 1, JSON.stringify(problems));
    assert.match(problems[0], /nothing accounts for/);
    fs.writeFileSync(settings(), `${JSON.stringify(held, null, 2)}\n`);
  });
});

// The header is the one line of a desk the server writes; the body is edited in place with the
// file tools. What write_desk takes is decided here, pure, and the header goes back in front of a
// body that lost it.
describe("the desk header", () => {
  const KEPT = "Kim";
  const desk = () => path.join(instance, "desks", KEPT, "STATE.md");

  before(() => {
    hire(instance, KEPT, CHOSEN);
  });

  after(() => {
    retire(instance, KEPT, archiveFor(instance, KEPT).at);
  });

  it("takes a title and a status, trimmed, and refuses each in the order title then status", () => {
    assert.deepEqual(headerFields({ title: " on it ", status: " going " }), { title: "on it", status: "going" });
    assert.deepEqual(headerFields({ title: "t", status: "s", body: "ignored" }), { title: "t", status: "s" });
    assert.deepEqual(headerFields({ title: "x".repeat(LONGEST_TITLE), status: "y".repeat(LONGEST_STATUS) }), { title: "x".repeat(LONGEST_TITLE), status: "y".repeat(LONGEST_STATUS) });
    for (const title of [undefined, "", "  "]) {
      assert.deepEqual(headerFields({ title, status: "s" }), { refused: "title is empty" }, JSON.stringify(title));
    }
    for (const status of [undefined, "", "  "]) {
      assert.deepEqual(headerFields({ title: "t", status }), { refused: "status is empty" }, JSON.stringify(status));
    }
    assert.deepEqual(headerFields({ title: "two\nlines", status: "s" }), { refused: "title has a newline in it; it is one line" });
    assert.deepEqual(headerFields({ title: "t", status: "two\nlines" }), { refused: "status has a newline in it; it is one line" });
    assert.deepEqual(headerFields({ title: "t", status: "a | b" }), { refused: "status has a | in it; the header uses | between its fields" });
    assert.deepEqual(headerFields({ title: "", status: "" }), { refused: "title is empty" });
    assert.deepEqual(headerFields(), { refused: "title is empty" });
  });

  // The User, 2026-12-18: the ceiling is double what is asked, 240 for a title asked in 120 and 160
  // for a status asked in 80. Written as numbers, so a ceiling that moves fails here.
  it("takes a line up to double what was asked, and refuses one past it with its length", () => {
    assert.equal(REFUSED_TITLE, 2 * LONGEST_TITLE);
    assert.equal(REFUSED_STATUS, 2 * LONGEST_STATUS);
    assert.deepEqual(headerFields({ title: "x".repeat(240), status: "y".repeat(160) }), { title: "x".repeat(240), status: "y".repeat(160) });
    assert.deepEqual(headerFields({ title: "x".repeat(200), status: "y".repeat(150) }), { title: "x".repeat(200), status: "y".repeat(150) });
    assert.deepEqual(headerFields({ title: "x".repeat(241), status: "s" }), { refused: "title is 241 characters; write it in 120" });
    assert.deepEqual(headerFields({ title: "t", status: "y".repeat(161) }), { refused: "status is 161 characters; write it in 80" });
  });

  it("rewrites line 1 alone, every line below it kept byte for byte", () => {
    const body = `# ${KEPT}\n\n## State\nedited in place\n<!-- DESK | title: posed --> in prose\n\ttabbed\n`;
    fs.writeFileSync(desk(), `${fs.readFileSync(desk(), "utf8").split("\n")[0]}\n${body}`);
    const written = writeDeskHeader(instance, KEPT, { title: "t", status: "s" });
    assert.equal(written.title, "t");
    assert.equal(written.status, "s");
    const lines = fs.readFileSync(desk(), "utf8").split("\n");
    assert.match(lines[0], /^<!-- DESK \| title: t \| status: s \| updated: \d{4}-\d{2}-\d{2}T[0-9:.]+Z -->$/);
    assert.equal(lines.slice(1).join("\n"), body);
    assert.equal(deskHeader(instance, KEPT).title, "t");
  });

  // A desk written under an older version carries a field this one no longer knows. It is not an
  // error and nothing migrates it: the reader passes over it, the next write leaves it out, and
  // not a line of the body moves.
  it("reads a header field it no longer knows as nothing, drops it on the next write, and leaves the body alone", () => {
    const body = `# ${KEPT}\n\n## State\nwritten under an older version\n`;
    fs.writeFileSync(desk(), `<!-- DESK | title: old | status: s | rules: m59 | updated: 2026-09-01T00:00:00.000Z -->\n${body}`);
    const read = deskHeader(instance, KEPT);
    assert.deepEqual(Object.keys(read), ["title", "status", "updated"]);
    assert.equal(read.title, "old");
    writeDeskHeader(instance, KEPT, { title: "new", status: "s" });
    const lines = fs.readFileSync(desk(), "utf8").split("\n");
    assert.match(lines[0], /^<!-- DESK \| title: new \| status: s \| updated: /);
    assert.doesNotMatch(lines[0], /rules/);
    assert.equal(lines.slice(1).join("\n"), body);
  });

  it("puts a header back in front of a body that lost it, losing no line", () => {
    fs.writeFileSync(desk(), `# ${KEPT}\n\n## State\nthe header went\n`);
    assert.equal(deskHeader(instance, KEPT), null);
    const written = writeDeskHeader(instance, KEPT, { title: "healed", status: "s" });
    assert.equal(written.title, "healed");
    const lines = fs.readFileSync(desk(), "utf8").split("\n");
    assert.match(lines[0], /^<!-- DESK \| title: healed \| status: s \| updated: /);
    assert.deepEqual(lines.slice(1), [`# ${KEPT}`, "", "## State", "the header went", ""]);
  });

  it("writes nothing for a desk that is not there", () => {
    assert.equal(writeDeskHeader(instance, "Nobody", { title: "t", status: "s" }), null);
    assert.equal(fs.existsSync(path.join(instance, "desks", "Nobody")), false);
  });
});

// The roster: who the next hire is called when the Leader names nobody. The pool is a fixed
// list in a fixed order, and the next name is the least recently used free one — a name never
// used at all first, in pool order, then the one whose holder left longest ago, read from the
// desk file of the archived stint. A name is not free while `desks/<Name>/` exists, running or
// not. A pool with nobody free falls back to Dev and three digits.
describe("the roster: who the next hire is called", () => {
  const roster = scratch("roster-test");
  const desk = (name) => path.join(roster, "desks", name);
  const stint = (name, day, { state = true } = {}) => {
    const at = path.join(roster, "archive", `${day}-${name}-left`);
    fs.mkdirSync(at, { recursive: true });
    if (state) fs.writeFileSync(path.join(at, "STATE.md"), "<!-- DESK | title: left -->\n");
    return at;
  };
  const dated = (file, iso) => fs.utimesSync(file, new Date(iso), new Date(iso));

  before(() => {
    installed({
      "--root": roster,
      "--source": source(),
      "--user": USER,
      "--leader": LEADER,
      "--leader-model": "sonnet",
      "--worker-model": "haiku",
      "--port": 0,
      "--auth": "login",
    });
  });

  after(() => remove(roster));

  it("is these thirty names, in this order", () => {
    assert.deepEqual(POOL, [
      "Paul", "Jane", "Jack", "Pete", "Anna", "Mark", "Lucy", "Tom", "Eva", "Sam", "Nora", "Ben", "Mia", "Leo", "Zoe", "Max",
      "Ivy", "Finn", "Ada", "Noah", "Ella", "Owen", "Ruby", "Hugo", "Iris", "Otto", "Lena", "Axel", "Nina", "Theo",
    ]);
  });

  it("starts at the first of the pool on a fresh instance, and skips a name that has a desk", () => {
    assert.equal(nextName(roster), "Paul");
    hire(roster, "Paul");
    assert.equal(nextName(roster), "Jane");
    // A directory left behind without a desk file is taken too: hire refuses that name.
    fs.mkdirSync(desk("Jane"), { recursive: true });
    assert.equal(nextName(roster), "Jack");
    fs.rmSync(desk("Jane"), { recursive: true, force: true });
    fs.rmSync(desk("Paul"), { recursive: true, force: true });
  });

  it("ranks a name that was used after every name never used, and the oldest stint first among those", () => {
    // Jack and Jane both left; Jane's desk file was written last more recently than Jack's.
    dated(path.join(stint("Jack", "2026-01-05"), "STATE.md"), "2026-01-05T10:00:00Z");
    dated(path.join(stint("Jane", "2026-01-06"), "STATE.md"), "2026-01-06T10:00:00Z");
    assert.equal(nextName(roster), "Paul", "never used comes first");
    for (const name of POOL) {
      if (name !== "Jack" && name !== "Jane") fs.mkdirSync(desk(name), { recursive: true });
    }
    assert.equal(nextName(roster), "Jack", "of two names used, the one whose holder left longest ago");
    fs.mkdirSync(desk("Jack"), { recursive: true });
    assert.equal(nextName(roster), "Jane");
  });

  it("reads the latest stint of a name that left more than once, and the day in the directory name when its desk file is gone", () => {
    // Jane left again, later than Jack's stint: Jack is next. Then a Jack stint with no desk
    // file at all, filed under a day after Jane's: read at noon of that day, so Jane is next.
    dated(path.join(stint("Jane", "2026-01-07"), "STATE.md"), "2026-01-07T10:00:00Z");
    fs.rmSync(desk("Jack"), { recursive: true, force: true });
    assert.equal(nextName(roster), "Jack");
    stint("Jack", "2026-01-08", { state: false });
    assert.equal(nextName(roster), "Jane");
    fs.mkdirSync(desk("Jack"), { recursive: true });
  });

  it("falls back to Dev and three digits when nobody in the pool is free", () => {
    fs.mkdirSync(desk("Jane"), { recursive: true });
    const name = nextName(roster);
    assert.match(name, /^Dev\d{3}$/);
    assert.equal(fs.existsSync(desk(name)), false);
  });
});

// A model as written, taken apart into what Claude Code is started with.
describe("a model and its effort", () => {
  it("takes the effort from after the slash, and none when there is no slash", () => {
    assert.deepEqual(splitModel("opus/high"), { model: "opus", effort: "high", advisor: null });
    assert.deepEqual(splitModel("claude-opus-5/low"), { model: "claude-opus-5", effort: "low", advisor: null });
    assert.deepEqual(splitModel("opus"), { model: "opus", effort: null, advisor: null });
  });

  it("takes the advisor from after the plus, with or without an effort before it", () => {
    assert.deepEqual(splitModel("sonnet/low+opus"), { model: "sonnet", effort: "low", advisor: "opus" });
    assert.deepEqual(splitModel("sonnet+claude-opus-5-5"), { model: "sonnet", effort: null, advisor: "claude-opus-5-5" });
  });

  it("holds a model with one effort and one advisor, and nothing that could be a path", () => {
    assert.deepEqual(
      ["opus", "opus/high", "claude-opus-5/low", "opus/", "/high", "opus/high/x", "opus/../x", "opus high"].map(isModel),
      [true, true, true, false, false, false, false, false],
    );
    assert.deepEqual(
      ["sonnet+opus", "sonnet/low+opus", "sonnet+", "+opus", "sonnet+opus+fable", "sonnet+opus/high", "sonnet+../x"].map(isModel),
      [true, true, false, false, false, false, false],
    );
  });
});
