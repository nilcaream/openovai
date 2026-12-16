// The diff view: what the `diff` tool captures from a repository of the instance, and what the
// view draws of a capture. The checks run over a scratch instance with one git repository in it,
// committed twice and changed in its working tree. The route itself, its cookie and its headers are
// checked where the server is served (tests/chat.test.mjs). Every mutation in
// tests/mutations-diff.json names the check it was written to redden.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { after, describe, it } from "node:test";

import { CAPTURES, KEPT, capture, captured, clearCaptures, diffFile, diffView, drawnLines, folds, runs, splitHighlighted } from "../lib/chat/diff.mjs";
import { remove, scratch } from "./helpers.mjs";

const base = scratch("diff-test");
const root = path.join(base, "instance");
const repo = path.join(root, "projects", "demo");
const outside = path.join(base, "outside");

function put(file, content) {
  const where = path.join(repo, file);
  fs.mkdirSync(path.dirname(where), { recursive: true });
  fs.writeFileSync(where, content);
}

function git(cwd, ...args) {
  const ran = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  assert.equal(ran.status, 0, ran.stderr);
  return ran.stdout.trim();
}

const counted = (n) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n") + "\n";

remove(base);
fs.mkdirSync(repo, { recursive: true });
fs.mkdirSync(outside, { recursive: true });
git(repo, "init", "-q", "-b", "main");
// A capture finds renames whatever the repository's own configuration says.
git(repo, "config", "diff.renames", "false");
put("lib/a.mjs", counted(30));
put("old-name.txt", "kept as it is\n");
put("gone.txt", "deleted later\n");
put(".env", "SECRET=first\n");
git(repo, "add", "-A");
git(repo, "commit", "-q", "-m", "first");
git(repo, "tag", "one");
put("lib/a.mjs", counted(30).replace("line 5\n", "line five\n").replace("line 25\n", "line 25\nline 25b\n"));
fs.renameSync(path.join(repo, "old-name.txt"), path.join(repo, "new-name.txt"));
fs.rmSync(path.join(repo, "gone.txt"));
put(".env", "SECRET=second\n");
git(repo, "add", "-A");
git(repo, "commit", "-q", "-m", "second");
git(repo, "tag", "two");
put("lib/a.mjs", counted(30).replace("line 1\n", "line one\n"));
put("fresh.txt", "not added yet\n");
git(outside, "init", "-q", "-b", "main");
fs.writeFileSync(path.join(outside, "secret.txt"), "outside the instance\n");
git(outside, "add", "-A");
git(outside, "commit", "-q", "-m", "outside");
fs.writeFileSync(path.join(outside, "secret.txt"), "outside the instance, changed\n");

// A repository of sizes: a file larger than the view shows, and 34 files of three-byte characters
// just under it each, 33.7 MB in all past the 32 MiB a capture reads though 11 million UTF-16 units;
// then a submodule, with the log format for submodules in the repository's own configuration.
const big = path.join(root, "projects", "big");
const HUGE = 1536 * 1024;
const WIDE = "語".repeat(330_000) + "\n";
fs.mkdirSync(big, { recursive: true });
git(big, "init", "-q", "-b", "main");
fs.writeFileSync(path.join(big, "README"), "sizes\n");
git(big, "add", "-A");
git(big, "commit", "-q", "-m", "first");
git(big, "tag", "one");
fs.writeFileSync(path.join(big, "huge.txt"), "x".repeat(HUGE));
for (let i = 1; i <= 34; i += 1) fs.writeFileSync(path.join(big, `c${String(i).padStart(2, "0")}.txt`), WIDE);
git(big, "add", "-A");
git(big, "commit", "-q", "-m", "sizes");
git(big, "tag", "two");
git(big, "update-index", "--add", "--cacheinfo", `160000,${git(big, "rev-parse", "one")},sm`);
git(big, "commit", "-q", "-m", "submodule");
git(big, "tag", "three");
git(big, "config", "diff.submodule", "log");

after(() => remove(base));

const byName = (made, name) => made.files.find((file) => (file.new ?? file.old) === name);

describe("a capture", () => {
  it("keeps every file two revisions differ in, both whole sides, and git's ranges, under a random id", async () => {
    const made = await capture(root, { repository: "projects/demo", from: "one", to: "two" });
    assert.equal(made.ok, true, made.why);
    assert.match(made.text, new RegExp(`/diff/${made.id}`));
    const kept = captured(root, made.id);
    assert.deepEqual(kept.files.map((file) => [file.status, file.old, file.new]).sort(), [
      ["D", "gone.txt", null],
      ["M", ".env", ".env"],
      ["M", "lib/a.mjs", "lib/a.mjs"],
      ["R", "old-name.txt", "new-name.txt"],
    ]);
    const a = byName(kept, "lib/a.mjs");
    assert.equal(a.a.text, counted(30));
    assert.match(a.b.text, /line five\n[\s\S]*line 25b\n/);
    assert.deepEqual(a.hunks, [[5, 1, 5, 1], [25, 0, 26, 1]]);
    assert.equal(kept.from.asked, "one");
    assert.equal(kept.to.subject, "second");
  });

  it("takes the working tree as the new side, its uncommitted changes and new untracked files included", async () => {
    const made = await capture(root, { repository: "projects/demo", from: "two", to: "worktree" });
    assert.equal(made.ok, true, made.why);
    const kept = captured(root, made.id);
    assert.equal(kept.to.id, null);
    assert.match(byName(kept, "lib/a.mjs").b.text, /^line one\n/);
    const fresh = byName(kept, "fresh.txt");
    assert.equal(fresh.untracked, true);
    assert.equal(fresh.b.text, "not added yet\n");
    assert.deepEqual(fresh.hunks, [[0, 0, 1, 1]]);
  });

  it("never keeps a file the view never shows, by any side, and lists it by its name", async () => {
    const made = await capture(root, { repository: "projects/demo", from: "one", to: "worktree" });
    const file = fs.readFileSync(path.join(root, CAPTURES, `${made.id}.json`), "utf8");
    assert.ok(!file.includes("SECRET"), "a .env file's content was captured");
    const kept = captured(root, made.id);
    const env = byName(kept, ".env");
    assert.deepEqual([env.a.state, env.b.state], ["denied", "denied"]);
    assert.match(diffFile(root, made.id, kept.files.indexOf(env) + 1).body, /Not shown/);
  });

  it("refuses a revision that starts with -, and one git does not know, before anything is written", async () => {
    const written = path.join(root, "written-by-git");
    for (const [from, to] of [["--output=written-by-git", "two"], ["one", "--output=written-by-git"], ["-p", "two"]]) {
      const made = await capture(root, { repository: "projects/demo", from, to });
      assert.equal(made.ok, false, `${from} ${to}`);
      assert.match(made.why, /starts with -, which git would read as an option; nothing was run/, `${from} ${to}`);
    }
    for (const [from, to] of [["nothing-here", "two"], ["one", "nothing-here"]]) {
      const made = await capture(root, { repository: "projects/demo", from, to });
      assert.match(made.why, /is not a commit in projects\/demo/, `${from} ${to}`);
    }
    assert.equal(fs.existsSync(written), false);
    assert.equal(fs.existsSync(path.join(repo, "written-by-git")), false);
  });

  it("refuses a repository outside the instance, by its path or by a link to it", async () => {
    fs.symlinkSync(outside, path.join(root, "projects", "elsewhere"));
    for (const repository of [outside, "../outside", "projects/elsewhere"]) {
      const made = await capture(root, { repository, from: "main", to: "worktree" });
      assert.equal(made.ok, false, repository);
      assert.match(made.why, /inside the instance/, repository);
    }
  });

  // A repository's history is wherever its `.git` file says: there, it must be inside too. A linked
  // worktree's history is its main checkout's, inside, and is captured.
  it("refuses a repository whose .git file names a git directory outside the instance", async () => {
    const linked = path.join(root, "projects", "gf");
    fs.mkdirSync(linked, { recursive: true });
    fs.writeFileSync(path.join(linked, ".git"), `gitdir: ${path.join(outside, ".git")}\n`);
    const made = await capture(root, { repository: "projects/gf", from: "main", to: "worktree" });
    assert.equal(made.ok, false, made.text);
    assert.equal(made.why, "The git directory of projects/gf is not inside the instance.");
    git(repo, "worktree", "add", "-q", path.join(root, "projects", "demo-tree"), "two");
    const tree = await capture(root, { repository: "projects/demo-tree", from: "one", to: "worktree" });
    assert.equal(tree.ok, true, tree.why);
  });

  // git is asked for sizes first; a blob larger than the view shows is never read, and the capture
  // stops reading where its bytes, not its characters, reach CAPTURE_LARGEST.
  it("reads no blob larger than the view shows, and counts what it reads in bytes", async () => {
    const shim = path.join(base, "shim");
    const asked = path.join(base, "batch-asked");
    const real = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
    fs.mkdirSync(shim, { recursive: true });
    fs.writeFileSync(path.join(shim, "git"), `#!/bin/sh\nif [ "$1" = cat-file ] && [ "$2" = --batch ]; then tee -a '${asked}' | '${real}' "$@"; exit $?; fi\nexec '${real}' "$@"\n`, { mode: 0o755 });
    const PATH = process.env.PATH;
    process.env.PATH = `${shim}:${PATH}`;
    let made;
    try {
      made = await capture(root, { repository: "projects/big", from: "one", to: "two" });
    } finally {
      process.env.PATH = PATH;
    }
    assert.equal(made.ok, true, made.why);
    const kept = captured(root, made.id);
    const huge = byName(kept, "huge.txt");
    assert.deepEqual(huge.b, { text: null, state: "large", size: HUGE });
    const states = kept.files.filter((file) => /^c\d+\.txt$/.test(file.new)).map((file) => file.b.state);
    assert.deepEqual(states, [...Array(33).fill("text"), "skipped"]);
    assert.ok(!fs.readFileSync(asked, "utf8").includes(git(big, "rev-parse", "two:huge.txt")), "the large blob was read whole");
  });

  // `diff.submodule=log` drops a submodule's `diff --git` line; a capture asks for the short form.
  it("captures a submodule whatever format the repository's configuration gives submodules", async () => {
    const made = await capture(root, { repository: "projects/big", from: "two", to: "three" });
    assert.equal(made.ok, true, made.why);
    assert.match(byName(captured(root, made.id), "sm").b.text, /^Subproject commit [0-9a-f]{40}\n$/);
  });

  it("drops a capture a failed write left half written, at the next capture and at a start", async () => {
    const part = path.join(root, CAPTURES, `${crypto.randomUUID()}.json.part`);
    fs.writeFileSync(part, "{");
    await capture(root, { repository: "projects/demo", from: "one", to: "two" });
    assert.equal(fs.existsSync(part), false, "the next capture left the part");
    const old = path.join(root, CAPTURES, `${crypto.randomUUID()}.json`);
    fs.writeFileSync(old, "{}");
    const then = new Date(Date.now() - KEPT - 60_000);
    fs.utimesSync(old, then, then);
    fs.writeFileSync(part, "{");
    assert.equal(clearCaptures(root), fs.realpathSync(path.join(root, CAPTURES)));
    assert.deepEqual([fs.existsSync(part), fs.existsSync(old)], [false, false]);
  });

  it("is gone once it is older than it is kept, and dropped by the next capture", async () => {
    const old = await capture(root, { repository: "projects/demo", from: "one", to: "two" });
    const file = path.join(root, CAPTURES, `${old.id}.json`);
    const then = new Date(Date.now() - KEPT - 60_000);
    fs.utimesSync(file, then, then);
    assert.equal(captured(root, old.id), null);
    assert.equal(diffView(root, old.id, "light", "ovai").status, 404);
    await capture(root, { repository: "projects/demo", from: "one", to: "two" });
    assert.equal(fs.existsSync(file), false);
  });
});

describe("what the view draws", () => {
  // A capture is a file under temp/, which anybody here may write: each field is escaped as drawn.
  it("escapes every field of a capture file it draws, and takes its ranges as numbers", () => {
    const id = crypto.randomUUID();
    const X = "<b>X</b>";
    const file = { status: X, old: "a.txt", new: "a.txt", modes: [X, "100644"], a: { text: "a\n", state: "text" }, b: { text: "b\n", state: "text" }, hunks: [[1, 1, 1, X]] };
    const made = { at: "", repository: "projects/demo", from: { asked: "one", id: `${X}0123456789`, date: "", subject: "" }, to: { asked: "worktree", id: null }, files: [file] };
    fs.mkdirSync(path.join(root, CAPTURES), { recursive: true });
    fs.writeFileSync(path.join(root, CAPTURES, `${id}.json`), JSON.stringify(made));
    const drawn = diffView(root, id, "light", "ovai").page + diffFile(root, id, 1).body;
    assert.ok(!drawn.includes("<b>"), drawn);
    assert.match(drawn, /<span class="plus">\+0<\/span>/);
  });

  it("cuts a whole side's highlighting into lines, reopening a span a line break cut", () => {
    const text = "const a = 1;\n/* one\ntwo */\nconst b = `x\ny`;\n";
    const lines = drawnLines(text, "x.mjs");
    assert.equal(lines.length, 5);
    assert.match(lines[2], /^<span class="hljs-comment">two \*\/<\/span>$/);
    assert.match(lines[4], /<span class="hljs-string">y`<\/span>/);
    const plain = (html) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    assert.deepEqual(lines.map(plain), text.replace(/\n$/, "").split("\n"));
    assert.deepEqual(splitHighlighted('<span class="a">x\ny</span>'), ['<span class="a">x</span>', '<span class="a">y</span>']);
  });

  it("pairs the lines both sides share and the changes between them, from git's ranges", () => {
    assert.deepEqual(runs(10, [[5, 1, 5, 1], [8, 0, 9, 2]]), [
      { same: true, a: 0, b: 0, length: 4 },
      { same: false, a: 4, oldLength: 1, b: 4, newLength: 1 },
      { same: true, a: 5, b: 5, length: 3 },
      { same: false, a: 8, oldLength: 0, b: 8, newLength: 2 },
      { same: true, a: 8, b: 10, length: 2 },
    ]);
    assert.deepEqual(runs(3, [[2, 1, 1, 0]]), [{ same: true, a: 0, b: 0, length: 1 }, { same: false, a: 1, oldLength: 1, b: 1, newLength: 0 }, { same: true, a: 2, b: 1, length: 1 }]);
  });

  it("folds an unchanged run past three lines beside each change, and none that would hide one line", () => {
    assert.deepEqual(folds({ length: 20 }, false, false), { head: 3, folded: 14, tail: 3 });
    assert.deepEqual(folds({ length: 20 }, true, false), { head: 0, folded: 17, tail: 3 });
    assert.deepEqual(folds({ length: 20 }, false, true), { head: 3, folded: 17, tail: 0 });
    assert.deepEqual(folds({ length: 7 }, false, false), { head: 7, folded: 0, tail: 0 });
  });

  it("draws a file side by side and unified, numbered on both sides, a filler beside an added line, folds hidden", async () => {
    const made = await capture(root, { repository: "projects/demo", from: "one", to: "two" });
    const index = captured(root, made.id).files.findIndex((file) => file.new === "lib/a.mjs");
    const { status, body } = diffFile(root, made.id, index + 1);
    assert.equal(status, 200);
    assert.match(body, /<table class="side">/);
    assert.match(body, /<table class="unified">/);
    assert.ok(body.includes('<tr class="start"><td class="n">5</td><td class="c a del"><span class="l">line <span class="hljs-number">5</span></span></td><td class="n">5</td><td class="c b add"><span class="l">line five</span></td></tr>'), "line 5's change drawn otherwise");
    assert.match(body, /<tr class="start"><td class="n"><\/td><td class="c a none"><\/td><td class="n">26<\/td><td class="c b add">/);
    assert.match(body, /<tbody class="fold" data-fold="0"><tr><td colspan="4"><button type="button" class="unfold">⋯ 14 unchanged lines<\/button>/);
    assert.match(body, /<tbody class="folded" data-fold="0" hidden>/);
    assert.equal(diffFile(root, made.id, 99).status, 404);
  });

  // A file added or deleted whole has one side with no lines: side by side it is one panel, its own
  // lines numbered, and never an empty panel beside them. Unified is drawn as for any file.
  it("draws a file added or deleted whole as one panel side by side, with no empty panel beside it", async () => {
    const one = '<table class="side one"><colgroup><col class="n"><col></colgroup>';
    const sideOf = (body) => body.slice(body.indexOf("<table class=\"side"), body.indexOf("<table class=\"unified\">"));
    const added = await capture(root, { repository: "projects/demo", from: "two", to: "worktree" });
    const fresh = diffFile(root, added.id, captured(root, added.id).files.findIndex((file) => file.new === "fresh.txt") + 1).body;
    assert.ok(fresh.includes(`${one}<tbody><tr class="start"><td class="n">1</td><td class="c b add"><span class="l">not added yet</span></td></tr></tbody></table>`), sideOf(fresh));
    assert.match(fresh, /<table class="unified"><colgroup><col class="n"><col class="n"><col><\/colgroup>/);
    const deleted = await capture(root, { repository: "projects/demo", from: "one", to: "two" });
    const gone = diffFile(root, deleted.id, captured(root, deleted.id).files.findIndex((file) => file.old === "gone.txt") + 1).body;
    assert.ok(gone.includes(`${one}<tbody><tr class="start"><td class="n">1</td><td class="c a del"><span class="l">deleted later</span></td></tr></tbody></table>`), sideOf(gone));
    for (const body of [fresh, gone]) assert.ok(!sideOf(body).includes("none"), "an empty panel beside the lines");
  });

  // Word wrap off: the one scrollbar moves every line of both sides by the same distance, short
  // lines too. A text-indent on each cell did so in layout, but Chrome left some lines painted where
  // they were (measured on the lab, 2026-11-17): so each line is one span of its cell, and the
  // scrollbar moves the spans with a transform, never the cells' text.
  it("draws every line as one span of its cell, which is what the one scrollbar moves, with a transform", async () => {
    const made = await capture(root, { repository: "projects/demo", from: "one", to: "two" });
    const index = captured(root, made.id).files.findIndex((file) => file.new === "lib/a.mjs");
    const { body } = diffFile(root, made.id, index + 1);
    const cells = [...body.matchAll(/<td class="c[^"]*">(.*?)<\/td>/g)].map((found) => found[1]).filter((inside) => inside !== "");
    assert.ok(cells.length > 60, `${cells.length} cells`);
    for (const inside of cells) assert.match(inside, /^<span class="l">.*<\/span>$/, inside);
    const css = fs.readFileSync(new URL("../lib/chat/diff.css", import.meta.url), "utf8");
    assert.match(css, /html\.no-wrap \.diff td\.c > \.l \{[^}]*transform: translateX\(calc\(var\(--x, 0\) \* -1px\)\)/);
    assert.ok(!/text-indent/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "a text-indent moves the lines");
  });

  // A lab round: under a short file the scrollbar sat right below its last line. The file
  // area is a column, and the scrollbar's top margin takes what the file leaves, so it is at the
  // bottom of the window whatever the file's length; sticky keeps it there under a long one.
  it("keeps the one scrollbar at the bottom of the window, under a short file too", () => {
    const css = fs.readFileSync(new URL("../lib/chat/diff.css", import.meta.url), "utf8");
    assert.match(css, /\.diff main\.files-shown \{[^}]*display: flex; flex-direction: column;/);
    assert.match(css, /\.diff main\.files-shown > \* \{ flex: none; \}/);
    assert.match(css, /\.diff \.hscroll \{ position: sticky; bottom: 0; margin-top: auto;/);
  });

  it("draws the page with the list of files and each file's head, its body left to be fetched", async () => {
    const made = await capture(root, { repository: "projects/demo", from: "one", to: "two" });
    const { status, page } = diffView(root, made.id, "dark", "OpenOv AI ~/x");
    assert.equal(status, 200);
    assert.match(page, /<html lang="en" data-theme="dark">/);
    assert.match(page, /<nav class="files"/);
    assert.equal(page.split('<section class="file"').length - 1, 4);
    assert.deepEqual([...page.matchAll(/data-src="\/diff\/([^/"]+)\/(\d+)"/g)].map((found) => [found[1], found[2]]), [1, 2, 3, 4].map((n) => [made.id, String(n)]));
    assert.ok(!page.includes("<table"), "a body was drawn into the page");
    assert.match(page, /<link rel="stylesheet" href="\/diff.css">/);
    assert.match(page, /<script src="\/diff.js"><\/script>/);
    assert.equal(diffView(root, "not-an-id", "light", "ovai").status, 404);
  });

  it("is titled by the repository and the capture as a file in it, and its bar names both sides between the head's separators", async () => {
    const made = await capture(root, { repository: "projects/demo", from: "one", to: "two" });
    const kept = captured(root, made.id);
    const { page } = diffView(root, made.id, "light", "OpenOv AI ~/x");
    assert.ok(page.includes(`<title>OpenOv AI ~/x/projects/demo/${made.id}.diff</title>`), "titled otherwise");
    const what = /<span class="what">([\s\S]*?)<\/span>\n<span class="spacer">/.exec(page)[1].replace(/<[^>]+>/g, "");
    assert.equal(what, `projects/demo · one ${kept.from.id.slice(0, 7)} · two ${kept.to.id.slice(0, 7)}`);
    assert.match(page, /title="Previous change \(p, Shift\+F7\)">Previous<\/button><button type="button" data-go="change" data-by="1" title="Next change \(n, F7\)">Next<\/button>/);
    assert.match(page, />Unified<\/button><button type="button" class="wrap" aria-pressed="true"[^>]*>Word wrap<\/button>/);
    assert.match(page, /<div class="hscroll" hidden><div><\/div><\/div>\n<\/main>/);
  });

  // Next and Previous move through a change too long to be seen at once a step at a time, each step
  // about twenty lines and at most a share of the window, cut to what is left of the change; only
  // once its end (or start) is in does the next (or previous) change get gone to.
  it("steps through a long change before it goes to the next one, and back up it before the previous one", () => {
    const script = fs.readFileSync(path.join(import.meta.dirname, "..", "lib", "chat", "diff.js"), "utf8");
    const toggle = () => {};
    const page = { document: { documentElement: { classList: { toggle } }, addEventListener: () => {} }, localStorage: { getItem: () => null } };
    const { DIFF_STEP, diffStep } = vm.runInNewContext(`${script}\n({ DIFF_STEP, diffStep });`, page);
    assert.equal(DIFF_STEP.lines, 20);
    assert.equal(DIFF_STEP.share, 0.3);
    // A step moves the view by `scroll`, so the change and the accent line by -scroll.
    const step = 400;
    let top;
    let mark;
    let scrolled;
    const walk = (by, line, bottom, length, height) => {
      const moves = [];
      for (;;) {
        const room = by > 0 ? height - scrolled : scrolled;
        const next = diffStep(by, { top, bottom: top + length }, mark, line, bottom, step, room);
        if (next === null) return moves;
        moves.push([next.scroll, next.mark]);
        top -= next.scroll;
        scrolled += next.scroll;
        mark = next.mark;
      }
    };
    // A change of 2000px gone to with its first row at the landing line, y=100, the view scrolled
    // 1000px down a file that can scroll 5000px, and the view ending at y=600.
    top = 100; mark = 100; scrolled = 1000;
    assert.deepEqual(walk(1, 100, 600, 2000, 5000), [[400, 100], [400, 100], [400, 100], [300, 200]], "down a step at a time with the accent line kept at the landing line; the last scroll cut to the change's end");
    assert.equal(top + 2000, 600, "its last line ends at the view's bottom");
    assert.deepEqual(walk(-1, 100, 600, 2000, 5000), [[-300, 100], [-400, 100], [-400, 100], [-400, 100]], "and up again, the accent line at the landing line, to where the change was gone to");
    assert.equal(top, 100);
    // A file opened at its top: its change starts at y=60, above the landing line, y=500, which the
    // view cannot scroll it to. The accent line moves down to the landing line first, then the view.
    top = 60; mark = 60; scrolled = 0;
    assert.deepEqual(walk(1, 500, 1000, 3600, 5000).slice(0, 3), [[0, 460], [360, 500], [400, 500]], "the accent line goes down to the landing line, then stays there");
    top = 60; mark = 500; scrolled = 0;
    assert.deepEqual(walk(-1, 500, 1000, 3600, 5000), [[-0, 100], [-0, 60]], "back up, the accent line goes up to the change's first row where it is, and then the previous change");
    assert.equal(diffStep(1, { top: 100, bottom: 400 }, 100, 100, 600, step, 5000), null, "a change seen whole goes on to the next");
    assert.equal(diffStep(-1, { top: 300, bottom: 400 }, 300, 100, 600, step, 5000), null, "on a change's first row, Previous goes back to the previous one");
    assert.equal(diffStep(1, { top: 100, bottom: 2100 }, 100, 100, 600, step, 0), null, "nothing to scroll down: the next change");
    assert.deepEqual({ ...diffStep(-1,{ top: 60, bottom: 2060 }, 400, 100, 600, step, 20) }, { scroll: -20, mark: 80 }, "only as far as the view scrolls");
    assert.match(script, /const room = by > 0 \? main\.scrollHeight - main\.clientHeight - main\.scrollTop : main\.scrollTop;\s*const step = diffStep\(by, spanned, from, line, viewBottom\(\), stepSize\(spanned\), room\);\s*if \(step === null\) break;\s*const was = marked;\s*main\.scrollTop \+= step\.scroll;\s*mark\(step\.mark\);\s*if \(Math\.abs\(step\.scroll\) >= 1 \|\| marked !== was\) return;\s*\}\s*target = rows\[rows\.indexOf\(current\) \+ by\];/);
    assert.match(script, /Math\.min\(DIFF_STEP\.lines \* \(spanned\.bottom - spanned\.top\) \/ spanned\.rows, DIFF_STEP\.share \* window\.innerHeight\)/);
    // Gone back to, a long change is put with its end at the view's bottom, so Previous then moves
    // up through it; every change gone to says which way it was gone.
    assert.match(script, /const over = extent\(row\)\.bottom - viewBottom\(\);\s*if \(by < 0 && over > 0\) \{\s*main\.scrollTop \+= over;\s*mark\(landing\(\)\);\s*\} else mark\(row\.getBoundingClientRect\(\)\.top\);/);
    assert.deepEqual(script.match(/goTo\(.*\);$/gm), ["goTo(target, by);", "goTo(by > 0 ? next[0] : next.at(-1), by);"], "a change gone to without its direction");
  });

  // The accent line marks the top of the part of a change being read: after a change is gone to and
  // after every step through a long one, it is on the row at the line a change is put at.
  it("moves the accent line to the row a step through a long change lands on", () => {
    const script = fs.readFileSync(path.join(import.meta.dirname, "..", "lib", "chat", "diff.js"), "utf8");
    const page = { document: { documentElement: { classList: { toggle: () => {} } }, addEventListener: () => {} }, localStorage: { getItem: () => null } };
    const { diffMarked } = vm.runInNewContext(`${script}\n({ diffMarked });`, page);
    // Rows of 20px; the landing line is y=100.
    const tops = (first) => Array.from({ length: 100 }, (_, at) => first + 20 * at);
    assert.equal(diffMarked(tops(100), 100), 0, "a change gone to: its first row");
    assert.equal(diffMarked(tops(-300), 100), 20, "a step of twenty rows down: the twentieth row");
    assert.equal(diffMarked(tops(-290), 100), 19, "a row across the line: that row");
    assert.equal(diffMarked(tops(160), 100), 0, "a change the view could not bring up to the line: its first row");
    assert.equal(diffMarked(tops(-1800), 100), 95, "gone back to at its end: the row at the line");
    // The mark follows every move: a change gone to, and each step through a long one.
    assert.match(script, /main\.scrollTop \+= step\.scroll;\s*mark\(step\.mark\);\s*if \(Math\.abs\(step\.scroll\) >= 1 \|\| marked !== was\) return;/);
    // The change gone to stays known apart from the marked row, so Next goes on from it.
    assert.match(script, /marked = rows\[diffMarked\(rows\.map\(\(row\) => row\.getBoundingClientRect\(\)\.top\), line\)\];/);
    assert.match(script, /target = rows\[rows\.indexOf\(current\) \+ by\];/);
  });

  // The review of 0.29.0: with wrap on, a change with one row taller than a step (a long paragraph)
  // kept Next on it for good: each step was started again from the row's top, so it never scrolled.
  it("moves through a row taller than a step instead of starting again from its top", () => {
    const script = fs.readFileSync(path.join(import.meta.dirname, "..", "lib", "chat", "diff.js"), "utf8");
    const page = { document: { documentElement: { classList: { toggle: () => {} } }, addEventListener: () => {} }, localStorage: { getItem: () => null } };
    const { diffHeld } = vm.runInNewContext(`${script}\n({ diffHeld });`, page);
    assert.equal(diffHeld(400, 100, true), 400, "still on the row it was on: from the line");
    assert.equal(diffHeld(400, 100, false), 100, "on a new row: from that row's top");
    assert.equal(diffHeld(60, 100, true), 100, "the line above the row (a change's first row): from the row's top");
    // Where the step starts is kept in mark(), and read back as the accent line's place.
    assert.match(script, /held = diffHeld\(line, marked\.getBoundingClientRect\(\)\.top, marked === was\) \+ main\.scrollTop;/);
    assert.match(script, /const marks = marked !== null && held - main\.scrollTop;/);
    // A step that shows nothing is taken again from where it left the line.
    assert.match(script, /for \(let from = at; ; from = held - main\.scrollTop\) \{/);
  });

  // The User's lab try, 2026-12-04: Next did nothing in a file opened from the list whose one change
  // starts at its top, the list entry clicked rang as chosen on the next key, and the accent line
  // sat two lines under the file's head with nothing of what came before above it.
  it("puts a change at the middle of the view, takes the change a file opens on as the one to step through, and lets a clicked file entry go", () => {
    const script = fs.readFileSync(path.join(import.meta.dirname, "..", "lib", "chat", "diff.js"), "utf8");
    const page = { document: { documentElement: { classList: { toggle: () => {} } }, addEventListener: () => {} }, localStorage: { getItem: () => null } };
    const { DIFF_LINE } = vm.runInNewContext(`${script}\n({ DIFF_LINE });`, page);
    assert.equal(DIFF_LINE, 0.5);
    assert.match(script, /const landing = \(\) => viewTop\(\) \+ DIFF_LINE \* \(viewBottom\(\) - viewTop\(\)\);/);
    assert.doesNotMatch(script, /ABOVE/);
    // With no change gone to on screen, the one the view's top is inside of is the one; else Next
    // goes to the first change that starts on screen, a file's first change at its very top too.
    assert.match(script, /if \(spanned === null \|\| !seen\(spanned\)\) \{\s*const into = rows\.findLast\(\(row\) => row\.getBoundingClientRect\(\)\.top < top - 2\);\s*spanned = into === undefined \? null : extent\(into\);\s*if \(spanned !== null && seen\(spanned\)\) \{\s*unmark\(\);\s*current = into;/);
    assert.match(script, /: spanned !== null && spanned\.top >= top \? spanned\.top : top;/);
    assert.match(script, /target = by > 0 \? rows\.find\(\(row\) => row\.getBoundingClientRect\(\)\.top >= top - 2\) : rows\.findLast\(\(row\) => row\.getBoundingClientRect\(\)\.top < top - 2\);/);
    assert.match(script, /event\.preventDefault\(\);\s*\/\/ [^\n]*\n\s*if \(event\.detail > 0\) link\.blur\(\);\s*show\(Number\(link\.dataset\.index\)\);/);
  });
});
