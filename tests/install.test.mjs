// tests/install.test.mjs — install an instance, check it is the one that was asked for, remove it.
//
// It needs nothing of the machine's: the toolkit's own node and claude are the stand-ins
// helpers.mjs lays out under a data directory of the suite's, and install.sh finds them there.
//
// Run it with: node --test tests/install.test.mjs

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { install, installed, optionsToArguments, remove, repo, runOvai, runtimeData, scratch, source } from "./helpers.mjs";
import { pins } from "../lib/runtime.mjs";
import { configProblems, settingsProblems } from "./inspect.mjs";
import { CUSTOMIZATION, persona } from "../lib/desks.mjs";
import { UsageError, resolvePlan } from "../lib/install.mjs";
import { PAYLOAD } from "../lib/payload.mjs";
import { RELEASE_NOTES } from "../lib/release.mjs";
import { turnAttributionOff } from "../lib/seed.mjs";
import { readSettings, settingsFile, writeSettings } from "../lib/settings.mjs";

// A mode these checks read is the one the code gave, not the one the shell's umask happens to leave:
// under 077 a file made with no mode at all is 0600 anyway, and no check could tell.
process.umask(0o022);

const USER = "Mike";
const LEADER = "Martin";
const LEADER_MODEL = "sonnet";
const WORKER_MODEL = "haiku";
const PORT = 7801;
const AUTH = "inherit";

const instance = scratch("install-test");
const chosen = `${instance}-chosen`;

// A data directory with no runtime in it, for the check that asks what happens when none can be
// fetched.
const empty = `${instance}-empty-data`;

// A source that is this workspace in every way except the version, so a check can ask what the
// installer does about one. Everything else is COPIED rather than made empty: a source of empty
// directories is refused later anyway, when a template it needs turns out not to be there, and a
// check that cannot tell those two refusals apart is not about the version at all.
const versionless = `${instance}-versionless`;

// The instances are removed however this run ends, including one that fails half way through.
process.on("exit", () => remove(instance, chosen, empty, versionless, `${instance}-over`));

// A full command line, which a check then spoils in one place to ask what is refused.
function options(root, changes = {}) {
  return {
    "--root": root,
    "--source": source(),
    "--user": USER,
    "--leader": LEADER,
    "--leader-model": LEADER_MODEL,
    "--worker-model": WORKER_MODEL,
    "--port": PORT,
    "--auth": AUTH,
    ...changes,
  };
}

// Built once, on first use: the checks that want it are two, and building it in each of them
// would say the same thing twice.
function withoutVersion() {
  if (!fs.existsSync(versionless)) {
    for (const entry of ["bin", "lib"]) {
      fs.cpSync(path.join(repo, entry), path.join(versionless, entry), { recursive: true });
    }
    // The version comes in with lib/, so a copy of the payload is a source WITH a version until
    // the file is taken out again.
    fs.rmSync(path.join(versionless, "lib", "VERSION"));
  }
  return versionless;
}

function inside(...parts) {
  return path.join(instance, ...parts);
}

function contentOf(...parts) {
  return fs.readFileSync(inside(...parts), "utf8");
}

// What the Leader is told, rendered the way the chat renders it when the Leader's first conversation
// starts: from the templates the installer put in place, with the names written in. The installer
// writes no persona file, so this is the one way to read what a Leader of this instance would be told.
function leadPersona(root = instance) {
  return persona(root, LEADER, { user: USER, leader: LEADER });
}

// The same for a Worker of this instance: anybody whose name is not the Leader's.
function workerPersona(root = instance) {
  return persona(root, "Paul", { user: USER, leader: LEADER });
}

remove(instance, chosen);
const made = installed(options(instance));

describe("what the installer made", () => {
  it("writes the instance its own description", () => {
    assert.ok(fs.existsSync(inside("openovai.json")));
  });

  it("copies the launcher in", () => {
    assert.ok(fs.existsSync(inside("bin", "ovai")));
  });

  it("leaves the launcher executable", () => {
    assert.doesNotThrow(() => fs.accessSync(inside("bin", "ovai"), fs.constants.X_OK));
  });

  it("copies the installer in", () => {
    assert.ok(fs.existsSync(inside("lib", "install.mjs")));
  });

  it("copies the instance command in", () => {
    assert.ok(fs.existsSync(inside("lib", "ovai.mjs")));
  });

  it("copies the version in", () => {
    assert.ok(fs.existsSync(inside("lib", "VERSION")));
  });

  it("copies the desk template in", () => {
    assert.ok(fs.existsSync(inside("lib", "templates", "STATE.md")));
  });

  // Claude Code's own memory is a second answer to what the workspace knows, read by the one
  // session that wrote it. `knowledge/` is the only one. The key is honoured in the home's settings.
  it("turns Claude Code's own memory off in the home settings", () => {
    const settings = JSON.parse(contentOf(".local", "settings.json"));
    assert.equal(settings.autoMemoryEnabled, false);
  });

  it("seeds no memory index into the Claude Code home", () => {
    assert.equal(fs.existsSync(inside(".local", "projects", "workspace", "memory", "MEMORY.md")), false);
  });

  // The path is spelled out rather than asked of the code. The key is only honoured in the home's
  // settings, so a check that followed the code would go on passing if the file moved to the
  // instance's own settings and stopped meaning anything.
  it("brings a refused session back by itself rather than leaving it on a dialog", () => {
    const settings = JSON.parse(contentOf(".local", "settings.json"));
    assert.equal(settings.autoContinueAtUsageLimit, true);
  });

  it("says it wrote those settings", () => {
    assert.ok(made.stdout.includes(inside(".local", "settings.json")));
  });

  it("tells the person to start the server with the command that does", () => {
    const lines = made.stdout.split("\n");
    const hint = lines.indexOf("Start it with:");
    assert.notEqual(hint, -1);
    assert.equal(lines[hint + 1], `  ${inside("bin", "ovai")} start`);
    assert.ok(!made.stdout.includes("ovai chat"));
  });

  // An instance that inherits its token is told how to mint one, and the command that does is
  // the toolkit's own claude, by path: there is no other on the machine to count on.
  it("names the toolkit's own claude, by path, as the command that mints a token", () => {
    const pinned = pins(repo);
    assert.match(made.stdout, new RegExp(`^Mint one once with: ${path.join(runtimeData, "openovai", "claude", pinned.claude, "bin", "claude")} setup-token$`, "m"));
  });

  it("makes a directory for the settings", () => {
    assert.ok(fs.statSync(inside(".claude")).isDirectory());
  });

  it("makes the instance its own Claude Code home", () => {
    assert.ok(fs.statSync(inside(".local")).isDirectory());
  });

  // Whatever the umask: nobody else on the machine lists or reads anything in the instance.
  it("closes the instance's root to everybody but its owner", () => {
    assert.equal(fs.statSync(instance).mode & 0o777, 0o700);
  });

  it("closes the Claude Code home to everybody but its owner", () => {
    assert.equal(fs.statSync(inside(".local")).mode & 0o777, 0o700);
  });

  it("gives the leader a desk", () => {
    assert.ok(fs.existsSync(inside("desks", LEADER, "STATE.md")));
  });

  it("names the leader on that desk", () => {
    assert.match(contentOf("desks", LEADER, "STATE.md"), new RegExp(`^# ${LEADER}$`, "m"));
  });

  // The header is one line holding one field, and that is the whole definition of it: the title is
  // what anything outside the desk reads, so it is what the header carries and there is nothing
  // else in there for a session to keep true for nobody.
  it("opens that desk with a header holding the title and nothing else", () => {
    assert.equal(contentOf("desks", LEADER, "STATE.md").split("\n")[0], "<!-- DESK | title: | status: | rules: | updated: -->");
  });

  it("leaves no unfilled placeholder on the desk", () => {
    assert.ok(!contentOf("desks", LEADER, "STATE.md").includes("{{"));
  });

  it("copies the leader persona template in", () => {
    assert.ok(fs.existsSync(inside("lib", "templates", "leader.md")));
  });

  it("copies the worker persona template in", () => {
    assert.ok(fs.existsSync(inside("lib", "templates", "worker.md")));
  });

  // What the workspace allows is a tool's answer now — the Leader's `permission` tool, called with
  // no rule — and not a procedure a session follows through files it reads, so no skill ships:
  // none in the payload, none in the source, none written into an instance.
  it("ships no skill", () => {
    assert.deepEqual(PAYLOAD.filter((entry) => entry.includes(".claude")), []);
    assert.equal(fs.existsSync(path.join(repo, ".claude", "skills")), false);
    assert.equal(fs.existsSync(inside(".claude", "skills")), false);
  });

  // Who the Leader is gets rendered when its first conversation starts, from the templates just put
  // in place — so there is nothing here to say who anybody was, and nothing for an update to leave
  // stale: the Leader's directory holds the desk and nothing else.
  it("writes no persona: the Leader's directory is the desk alone", () => {
    assert.deepEqual(fs.readdirSync(inside("desks", LEADER)), ["STATE.md"]);
  });

  // The root is the layout and nothing else. Every directory a session may write in is made here,
  // because the grants that name them are written here; and nothing lands in the root itself.
  it("makes exactly the layout at the root: the product, the instance's own, the people, the User's material, Claude Code's", () => {
    assert.deepEqual(fs.readdirSync(instance).sort(), [
      ".claude",
      ".local",
      "bin",
      "customization",
      "desks",
      "instructions.json",
      "knowledge",
      "lib",
      "openovai.json",
      "plugins",
      "projects",
      "reference",
      "temp",
    ]);
    for (const tree of ["reference", "projects", "temp", "customization", "knowledge"]) {
      assert.deepEqual(fs.readdirSync(inside(tree)), [], tree);
    }
  });

  // The settings document every session is started with, written here so a fresh instance carries
  // it from the start and the root is the whole layout. What is on it is the chat's business
  // (tests/chat.test.mjs); here is only that it is the list, absolute, for where the instance sits.
  it("writes the list of what its sessions are not to read, at the root, absolute", () => {
    const excluded = JSON.parse(contentOf("instructions.json")).claudeMdExcludes;
    assert.ok(excluded.includes(path.join(path.dirname(instance), "CLAUDE.md")), `nothing for the parent in ${JSON.stringify(excluded)}`);
    assert.deepEqual(excluded.filter((pattern) => !path.isAbsolute(pattern)), []);
  });

  // What the person adds to a persona. Their files, at the root beside desks/, read as they are
  // and put after everything the toolkit puts in — so they can add to what a session is told and
  // cannot take any of it away, and an update, which replaces the templates, never reaches them.
  //
  // Each one goes in a frame naming the file it came from, so that a session can tell the person's
  // words from the toolkit's and can say which file a line came from. The content between the tags
  // is the file byte for byte: these are the person's own words going into every session, and a
  // frame that trimmed them, re-wrapped them or dropped an empty one would be worse than no frame.
  //
  // The templates themselves SPEAK of these frames and show an open tag as an example, so every
  // check here looks for a real frame — one that closes — rather than for the tag alone.
  describe("what the person adds to a persona", () => {
    const COMMON = "Always answer in French. Keep {{THIS}} as it is.\n";
    // Trailing spaces and blank lines on purpose: what a person leaves is what a session reads.
    const FOR_LEADER = "1. The Leader alone presses a button.   \n\n\n";
    const FOR_WORKER = "1. Nothing is pushed.\n";
    const where = (name) => inside(CUSTOMIZATION, name);
    let plain;
    let plainWorker;
    let lead;
    let work;
    let hollow;

    before(() => {
      plain = leadPersona();
      plainWorker = workerPersona();
      fs.mkdirSync(inside(CUSTOMIZATION), { recursive: true });
      fs.writeFileSync(where("common.md"), COMMON);
      fs.writeFileSync(where("leader.md"), FOR_LEADER);
      fs.writeFileSync(where("worker.md"), FOR_WORKER);
      lead = leadPersona();
      work = workerPersona();
      fs.writeFileSync(where("common.md"), "");
      fs.rmSync(where("leader.md"));
      fs.rmSync(where("worker.md"));
      hollow = workerPersona();
      fs.rmSync(inside(CUSTOMIZATION), { recursive: true, force: true });
    });

    it("is the template alone while there is nothing added", () => {
      assert.ok(!plain.includes("Always answer in French"));
      assert.ok(!plain.includes("</customization>"));
      assert.ok(!plainWorker.includes("</customization>"));
    });

    // Only this check reads the source attribute; the rest tell the frames apart by what is in
    // them. One mutation to the attribute then reddens one check instead of the whole describe,
    // which is the difference between a suite that says what broke and one that says something did.
    it("puts each file in a frame that names it, the content between the tags word for word", () => {
      assert.ok(lead.includes('<customization source="customization/common.md">\nAlways answer in French. Keep {{THIS}} as it is.\n</customization>'), lead.slice(-400));
    });

    // The toolkit's words first, each in a frame that names its template, and the person's after
    // them: the installed instance carries lib/templates/common.md, and both kinds of seat get it.
    it("puts ovai's common frame first, then the role's own, then the person's frames", () => {
      for (const [text, role] of [[lead, "leader"], [plainWorker, "worker"]]) {
        assert.ok(text.startsWith('<ovai source="lib/templates/common.md">\n'), text.slice(0, 200));
        const own = text.indexOf(`</ovai>\n\n<ovai source="lib/templates/${role}.md">\n`);
        assert.ok(own > 0, text.slice(0, 1200));
        const person = text.indexOf("\n\n<customization source=");
        assert.ok(person === -1 || person > text.lastIndexOf("</ovai>"), role);
      }
    });

    it("keeps the whitespace the person left exactly as it stands", () => {
      assert.ok(lead.includes(">\n1. The Leader alone presses a button.   \n\n\n</customization>"), lead.slice(-400));
    });

    it("comes after everything the toolkit puts in, the budget included", () => {
      assert.ok(lead.indexOf("</customization>") > lead.indexOf("Report after N tool calls"));
      assert.ok(lead.indexOf("</customization>") > lead.indexOf("it again on its desk"));
    });

    it("gives the common file first and the role's own after it", () => {
      assert.ok(lead.indexOf("Always answer in French") < lead.indexOf("The Leader alone presses a button"));
      assert.ok(work.indexOf("Always answer in French") < work.indexOf("1. Nothing is pushed."));
    });

    // A Leader is told what every Worker already holds, so that it briefs the task and not the
    // method. The frame says whose it is, because a Leader that read it as its own would follow it.
    it("gives the Leader the Worker's file too, after its own and marked as the Worker's", () => {
      assert.ok(lead.includes(' for="worker">\n1. Nothing is pushed.\n</customization>'), lead.slice(-400));
      assert.ok(lead.indexOf("The Leader alone presses a button") < lead.indexOf("1. Nothing is pushed."));
    });

    it("never gives a Worker the Leader's file, and marks the Worker's own as nobody else's", () => {
      assert.ok(!work.includes("The Leader alone presses a button"));
      assert.ok(!work.includes('for="worker"'));
      assert.ok(work.includes(">\n1. Nothing is pushed.\n</customization>"), work.slice(-400));
    });

    // An empty file is a person who meant nothing here, and it says so; an absent file is a person
    // who has not written one. A frame that swallowed the first would make the two the same thing.
    it("frames a file that is there and empty rather than dropping it", () => {
      assert.ok(hollow.includes(">\n</customization>"), hollow.slice(-400));
    });

    it("is the person's, so the installer does not make the directory for it", () => {
      assert.equal(fs.existsSync(inside(CUSTOMIZATION)), false);
    });
  });

  it("gives the instance settings of its own", () => {
    assert.ok(fs.existsSync(inside(".claude", "settings.json")));
  });

  it("writes those settings as valid JSON", () => {
    assert.doesNotThrow(() => JSON.parse(contentOf(".claude", "settings.json")));
  });

  it("grants the tools, the reads, the three trees and the Leader its desk, and nothing wider", () => {
    assert.deepEqual(settingsProblems(inside(".claude", "settings.json")), []);
  });

  // A Leader that cannot reach the team has to do the work itself. The rule is relative, like the
  // desk rules, because a session is started with the instance root as its working directory.
  it("names each file it wrote once, however many things went into it", () => {
    const settings = inside(".claude", "settings.json");
    assert.equal(made.stdout.split("\n").filter((line) => line.trim() === settings).length, 1);
  });

  // What a session calls to reach another. Without the rule the call is refused outright, or parks
  // a request on a panel nobody may be watching — for every message a session sends.
  it("lets a session say something to another without being asked", () => {
    const allow = JSON.parse(contentOf(".claude", "settings.json")).permissions.allow;
    assert.ok(allow.includes("mcp__openovai"));
  });

  // A question a session puts to the User is its own card; a rule-less call would raise a
  // permission card first, asking whether the session may ask.
  it("lets a session ask the User a question without a permission card before it", () => {
    const allow = JSON.parse(contentOf(".claude", "settings.json")).permissions.allow;
    assert.ok(allow.includes("AskUserQuestion"));
  });

  // The other half of the file, and the only refusals a fresh instance holds. The rules are spelled
  // out here rather than asked of the code: a check that read the list it is checking would agree
  // with itself the day somebody widened it.
  //
  // What they are worth is narrower than it looks and the workspace says so where it says anything
  // about them: `Edit(...)` binds the tools that write a file, so a granted shell rule reaches
  // these paths whatever the refusal says.
  it("closes its own account of what it allows to the tools that write files", () => {
    const deny = JSON.parse(contentOf(".claude", "settings.json")).permissions.deny;
    assert.deepEqual(deny.filter((rule) => rule.startsWith("Edit(/.claude") || rule.startsWith("Edit(/.local")), [
      "Edit(/.claude/**)",
      "Edit(/.local/settings.json)",
      "Edit(/.local/.claude.json)",
      "Edit(/.local/.credentials.json)",
    ]);
  });

  // The account's credential sits in the Claude Code home under the instance, which `Read(/**)`
  // reaches: it is refused to the Read tool and to the tools that write files, by its own name and
  // no wider, since Claude Code keeps what a session reads back in the same home.
  it("refuses the account's credential to the tools that read and write files, and nothing else in its home", () => {
    const deny = JSON.parse(contentOf(".claude", "settings.json")).permissions.deny;
    assert.ok(deny.includes("Read(/.local/.credentials.json)"), deny.join(", "));
    assert.ok(deny.includes("Edit(/.local/.credentials.json)"), deny.join(", "));
    assert.deepEqual(deny.filter((rule) => rule.startsWith("Read(")), ["Read(/.local/.credentials.json)", "Read(/page-session)", "Read(/page-link)", "Read(/peers/**)", "Read(/peers.json)"]);
  });

  // The page's two keys at the root sign a browser in as the page, and the page answers cards: a
  // session that read either could answer its own. `Read(/**)` reaches them, so both are refused
  // to the Read tool and to the tools that write files, by name.
  it("refuses the page's session and link files to the tools that read and write files", () => {
    const deny = JSON.parse(contentOf(".claude", "settings.json")).permissions.deny;
    for (const rule of ["Read(/page-session)", "Edit(/page-session)", "Read(/page-link)", "Edit(/page-link)"]) {
      assert.ok(deny.includes(rule), `${rule} not in ${deny.join(", ")}`);
    }
  });

  // The server takes openovai.json while it runs (lib/chat/lifecycle.mjs), so a session that wrote
  // it would set its own limits: refused to the tools that write files, and open to reading.
  it("refuses openovai.json to the tools that write files, and leaves it readable", () => {
    const deny = JSON.parse(contentOf(".claude", "settings.json")).permissions.deny;
    assert.ok(deny.includes("Edit(/openovai.json)"), deny.join(", "));
    assert.ok(!deny.includes("Read(/openovai.json)"), deny.join(", "));
  });

  // A desk file is edited in place with the file tools like any other file under the desk
  // directory: nothing under desks/ is refused, and the one rule an earlier release refused the
  // file by is what an update names as stale.
  it("refuses nothing under desks/ at install", () => {
    const deny = JSON.parse(contentOf(".claude", "settings.json")).permissions.deny;
    assert.deepEqual(deny.filter((rule) => rule.includes("desks/")), []);
  });

  // A push is the User's, and so are the machine's root and its other hosts: three shell rules
  // refused at install, and the refusal wins over the `git` rule that would let a push through.
  it("denies git push, sudo and ssh at install", () => {
    const deny = JSON.parse(contentOf(".claude", "settings.json")).permissions.deny;
    assert.deepEqual(deny.filter((rule) => rule.startsWith("Bash(")), ["Bash(git push:*)", "Bash(sudo:*)", "Bash(ssh:*)"]);
  });

  // And the third list, the first of its two rules: a change to what the person added to a persona is
  // theirs to press for, every seat alike. Not refused, because a refusal would close the files to
  // everybody here; not granted, because the lines are the User's. The Leader is in it with
  // everybody else — one settings file serves every seat, so there is no per-role list to leave it
  // out of. Spelled out whole rather than asked of the code, so a second spelling of the same rule
  // or a path quietly added beside it is caught here.
  it("asks the User before any seat changes what they added to a persona", () => {
    const permissions = JSON.parse(contentOf(".claude", "settings.json")).permissions;
    assert.deepEqual(permissions.ask, ["Edit(/customization/**)", "Edit(/knowledge/common.md)"]);
  });

  // The second rule in that list, and the pair it makes with the allow above: the common note
  // lives inside `knowledge/`, which every seat may write, so one file is matched by a rule in
  // each list at once. The overlap is the point — the note is framed into every session, so a
  // change to it is asked for, while the rest of the tree stays open to write.
  it("asks before the common note is changed, inside a tree it otherwise grants", () => {
    const permissions = JSON.parse(contentOf(".claude", "settings.json")).permissions;
    assert.equal(permissions.ask.includes("Edit(/knowledge/common.md)"), true);
    assert.equal(permissions.allow.includes("Edit(/knowledge/**)"), true);
  });

  // The allow list, exactly: the tool server, the reads, the edit rule for each of the three
  // trees the User works in, the one for `knowledge/` — every seat writes what it learnt, and a
  // session that must ask before recording it records nothing — the shell commands of a seat's
  // ordinary day, and the Leader's own desk directory, a desk being a working directory. Spelled
  // out rather than asked of the code, so a widened list is caught here.
  it("allows the tool server, the reads, the three trees, the knowledge directory, the shell commands of a seat's day, the Leader's desk directory, and nothing else", () => {
    const permissions = JSON.parse(contentOf(".claude", "settings.json")).permissions;
    assert.deepEqual(permissions.allow, [
      "mcp__openovai",
      "AskUserQuestion",
      "Read(/**)",
      "Edit(/reference/**)",
      "Edit(/projects/**)",
      "Edit(/temp/**)",
      "Edit(/knowledge/**)",
      "Bash(git:*)",
      "Bash(mkdir:*)",
      "Bash(cd:*)",
      "Bash(cp:*)",
      "Bash(mv:*)",
      "Bash(rm:*)",
      "Bash(ls:*)",
      "Bash(cat:*)",
      "Bash(tar:*)",
      "Bash(diff:*)",
      "Bash(cmp:*)",
      "Bash(sha256sum:*)",
      "Bash(shasum:*)",
      "Bash(grep:*)",
      "Bash(find:*)",
      "Bash(sed:*)",
      "Bash(awk:*)",
      "Bash(head:*)",
      "Bash(tail:*)",
      "Bash(wc:*)",
      "Bash(echo:*)",
      "Bash(chmod:*)",
      "Bash(touch:*)",
      "Bash(curl:*)",
      "Bash(npm:*)",
      `Edit(/desks/${LEADER}/**)`,
    ]);
  });

  // A refusal is absolute: no rule overrides it, the call never reaches a panel, and somebody who
  // works differently is blocked rather than defaulted away. So these name the workspace's account
  // of itself, ovai's own code, and the three shell commands that are the User's — and nothing
  // else anybody works on.
  it("refuses nothing about anybody's work beyond the push, the root and the other hosts", () => {
    const deny = JSON.parse(contentOf(".claude", "settings.json")).permissions.deny;
    assert.deepEqual(deny.filter((rule) => !rule.startsWith("Edit(/.claude") && !rule.startsWith("Edit(/.local") && rule !== "Read(/.local/.credentials.json)" && rule !== "Edit(/openovai.json)" && !/^(Read|Edit)\(\/page-(session|link)\)$/.test(rule) && !/^(Read|Edit)\(\/peers(\/\*\*|\.json)\)$/.test(rule) && !/^Edit\(\/(lib|bin)\/\*\*\)$/.test(rule)),["Bash(git push:*)", "Bash(sudo:*)", "Bash(ssh:*)"]);
  });

  // The keys and tokens an instance holds for its peers, and the table of what they are granted:
  // refused to the tools that read and write files, so no session reads a key or widens a grant.
  it("refuses the peer keys and the peer table to the tools that read and write files", () => {
    const deny = JSON.parse(contentOf(".claude", "settings.json")).permissions.deny;
    for (const rule of ["Read(/peers/**)", "Edit(/peers/**)", "Read(/peers.json)", "Edit(/peers.json)"]) {
      assert.ok(deny.includes(rule), `${rule} not in ${deny.join(", ")}`);
    }
  });

  // ovai's own code, run at the next start and replaced whole by an update: refused to the tools
  // that write files, anchored at the root so a checkout under projects/ keeps its lib/ and bin/.
  // Plugins stay writable, since Users write ovai plugins with ovai: nothing under plugins/,
  // .local/plugins/ or .mcp.json is refused.
  it("refuses ovai's own lib/ and bin/ to the tools that write files, and leaves plugins writable", () => {
    const deny = JSON.parse(contentOf(".claude", "settings.json")).permissions.deny;
    for (const rule of ["Edit(/lib/**)", "Edit(/bin/**)"]) {
      assert.ok(deny.includes(rule), `${rule} not in ${deny.join(", ")}`);
    }
    assert.deepEqual(deny.filter((rule) => /plugins|mcp/.test(rule)), []);
  });

  // What the harness would add to every commit and pull request — a trailer naming the model, a
  // "Generated with" line, a session link — is off from the first commit: a commit is the seat's,
  // made as the User asked, and says what its message says. Spelled out rather than asked of the
  // code, so a key left on is caught here.
  it("turns the harness's commit and pull request attribution off", () => {
    assert.deepEqual(JSON.parse(contentOf(".claude", "settings.json")).attribution, { commit: "", pr: "", sessionUrl: false });
  });

  // And the subtree deliberately left open, because the memory index and the transcripts live in
  // it: refusing that one would break memory to protect nothing.
  it("leaves what the instance remembers alone", () => {
    const deny = JSON.parse(contentOf(".claude", "settings.json")).permissions.deny;
    assert.deepEqual(deny.filter((rule) => rule.includes("projects")), []);
  });

  // The ledger is what this workspace allows beyond a desk, and a refusal is not a grant. A fresh
  // instance has nothing to account for, which is also what the first turn of one reads to decide
  // whether it has ever settled anything.
  it("accounts for none of them, since a refusal is not something somebody asked for", () => {
    assert.ok(!fs.existsSync(inside(".claude", "allowed.md")));
  });

  // It replaced two rules, one per spelling of a command. Nothing should be left granting a shell
  // line no persona names any more: a grant nobody uses is a grant nobody is watching.
  it("grants no shell line for saying something to somebody", () => {
    const allow = JSON.parse(contentOf(".claude", "settings.json")).permissions.allow;
    assert.ok(!allow.some((rule) => rule.includes("ovai say")));
  });

  // Seeing who else works here is a tool now, under the one rule above. Watched before there was
  // any rule for it: a Leader sat parked on `bin/ovai status` for six and a half minutes and would not
  // have stopped, so nothing may be left telling a session to type it.
  it("grants no shell line for seeing who works here", () => {
    const allow = JSON.parse(contentOf(".claude", "settings.json")).permissions.allow;
    assert.ok(!allow.some((rule) => rule.includes("ovai status")));
  });

  // A persona naming a shell line would be telling a session to type something the instance does
  // not grant, which is a session stopped for doing as it was told.
  it("does not tell the leader to type a shell line for either", () => {
    assert.ok(!leadPersona().includes("ovai say"));
    assert.ok(!leadPersona().includes("ovai status"));
  });

  it("grants no shell line for the room", () => {
    const allow = JSON.parse(contentOf(".claude", "settings.json")).permissions.allow;
    assert.ok(!allow.some((rule) => rule.includes("ovai room")));
  });

  it("does not tell the leader to type a shell line for the room", () => {
    assert.ok(!leadPersona().includes("ovai room"));
  });

  it("describes the instance that was asked for", () => {
    assert.deepEqual(
      configProblems(inside("openovai.json"), {
        user: USER,
        leader: LEADER,
        leaderModel: LEADER_MODEL,
        workerModel: WORKER_MODEL,
        port: PORT,
        auth: AUTH,
      }),
      [],
    );
  });
});

// Installing over an instance is the same act as taking a newer version of it: the payload is
// replaced whole, the person's files are kept whatever is in them, and a file of theirs that a
// fresh install would have given them is seeded if it is missing. Each file is marked with a line
// no template holds, so the check reads content rather than counting files. The one file that is
// read rather than kept is the instance's own description: what the command line says is written
// into it, what it leaves off is read off it.
describe("installing over an instance", () => {
  const root = `${instance}-over`;
  const MARK = "kept by the person\n";
  const USER_FILES = [
    [".claude", "settings.json"],
    [".local", "settings.json"],
    ["desks", LEADER, "STATE.md"],
  ];
  let again;
  let before_;

  remove(root);
  installed(options(root));
  for (const parts of USER_FILES) {
    fs.appendFileSync(path.join(root, ...parts), MARK);
  }
  // Something the person added to their description, which no answer names and which has to
  // survive the answers being written in.
  before_ = JSON.parse(fs.readFileSync(path.join(root, "openovai.json"), "utf8"));
  fs.writeFileSync(path.join(root, "openovai.json"), `${JSON.stringify({ ...before_, quietHours: "22-07" }, null, 2)}\n`);
  // Something the person put beside the layout: read by nothing, and not the installer's to take
  // away.
  fs.mkdirSync(path.join(root, "notes"), { recursive: true });
  fs.writeFileSync(path.join(root, "notes", `${LEADER}.md`), MARK);
  fs.writeFileSync(path.join(root, "lib", "left-behind.mjs"), "// not in the source\n");
  fs.rmSync(path.join(root, ".claude", "allowed.md"), { force: true });
  again = install(options(root, { "--force": true, "--port": 4242, "--leader-model": "haiku" }));

  it("goes through", () => {
    assert.equal(again.status, 0, again.stderr);
  });

  for (const parts of USER_FILES) {
    it(`keeps ${parts.join("/")} as the person left it`, () => {
      assert.ok(fs.readFileSync(path.join(root, ...parts), "utf8").endsWith(MARK));
    });
  }

  // An answer given over an instance is written into its description — a person typing a port
  // means the port — and everything the answer does not name is left as it was, the person's own
  // additions included.
  it("writes the answers given into the description the instance has, and keeps the rest of it", () => {
    const config = JSON.parse(fs.readFileSync(path.join(root, "openovai.json"), "utf8"));
    assert.deepEqual(
      [config.port, config.models.leader, config.models.worker, config.createdAt, config.quietHours],
      [4242, "haiku", WORKER_MODEL, before_.createdAt, "22-07"],
    );
  });

  it("names the description among what it wrote, since it changed it", () => {
    assert.ok(again.stdout.includes(path.join(root, "openovai.json")));
  });

  // What is not given is not missing: the instance's own description answers for it.
  it("takes an answer left off the command line from the description the instance has", () => {
    const fewer = install({ "--root": root, "--source": source(), "--force": true });
    const config = JSON.parse(fs.readFileSync(path.join(root, "openovai.json"), "utf8"));
    assert.equal(fewer.status, 0, fewer.stderr);
    assert.deepEqual([config.port, config.models.leader, config.user], [4242, "haiku", USER]);
    assert.ok(!fewer.stdout.includes(path.join(root, "openovai.json")));
  });

  it("replaces the payload whole, taking away what the source has not got", () => {
    assert.ok(!fs.existsSync(path.join(root, "lib", "left-behind.mjs")));
  });

  it("leaves what the person put beside the layout exactly as it found it", () => {
    assert.equal(fs.readFileSync(path.join(root, "notes", `${LEADER}.md`), "utf8"), MARK);
  });

  it("names what it seeded and what it replaced, and nothing it kept", () => {
    assert.ok(again.stdout.includes(path.join(root, "lib")));
    assert.ok(!again.stdout.includes(path.join(root, "notes")));
    assert.ok(!again.stdout.includes(path.join(root, ".claude", "settings.json")));
    assert.ok(!again.stdout.includes(path.join(root, ".local", "settings.json")));
  });

  // A file the person has not got is placed as a fresh install places it — the case of an
  // instance made before the toolkit wrote that file at all.
  describe("a file of the person's that is missing", () => {
    let seeded;

    before(() => {
      fs.rmSync(path.join(root, ".local", "settings.json"));
      fs.rmSync(path.join(root, "desks", LEADER, "STATE.md"));
      seeded = install(options(root, { "--force": true }));
    });

    it("is seeded as a fresh install would seed it", () => {
      const settings = JSON.parse(fs.readFileSync(path.join(root, ".local", "settings.json"), "utf8"));
      assert.equal(settings.autoContinueAtUsageLimit, true);
      assert.ok(fs.readFileSync(path.join(root, "desks", LEADER, "STATE.md"), "utf8").includes(LEADER));
    });

    it("is named among what was written", () => {
      assert.ok(seeded.stdout.includes(path.join(root, ".local", "settings.json")));
      assert.ok(seeded.stdout.includes(path.join(root, "desks", LEADER, "STATE.md")));
    });

    it("leaves the rest of the person's files as they were", () => {
      assert.ok(fs.readFileSync(path.join(root, ".claude", "settings.json"), "utf8").endsWith(MARK));
    });
  });
});

// An instance made before the attribution was off is brought up to date the way a hook is: an
// update turns it off in settings that say nothing about it, and a settings file that says
// something about it is the person's, whatever it says.
describe("turning the attribution off at update", () => {
  const root = scratch("install-attribution-instance");
  const theirs = { permissions: { allow: ["mcp__openovai"] }, hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "theirs" }] }] } };
  before(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(path.join(root, ".claude"), { recursive: true });
  });
  after(() => {
    remove(root);
  });

  it("turns it off in settings that say nothing about it, and leaves the rest as it was", () => {
    writeSettings(root, theirs);
    assert.deepEqual(turnAttributionOff(root), [settingsFile(root)]);
    const after = readSettings(root);
    assert.deepEqual(after.attribution, { commit: "", pr: "", sessionUrl: false });
    assert.deepEqual(after.permissions, theirs.permissions);
    assert.deepEqual(after.hooks, theirs.hooks);
  });

  it("leaves an attribution the person set, whatever it says", () => {
    writeSettings(root, { ...theirs, attribution: { commit: "Signed by the seat" } });
    const text = fs.readFileSync(settingsFile(root), "utf8");
    assert.deepEqual(turnAttributionOff(root), []);
    assert.equal(fs.readFileSync(settingsFile(root), "utf8"), text);
  });

  it("leaves settings it cannot read exactly as they are", () => {
    fs.writeFileSync(settingsFile(root), "{ not json\n");
    assert.deepEqual(turnAttributionOff(root), []);
    assert.equal(fs.readFileSync(settingsFile(root), "utf8"), "{ not json\n");
  });

  it("turns it off in settings that are not there at all, granting nothing", () => {
    fs.rmSync(settingsFile(root), { force: true });
    assert.deepEqual(turnAttributionOff(root), [settingsFile(root)]);
    assert.deepEqual(readSettings(root), { attribution: { commit: "", pr: "", sessionUrl: false } });
  });
});

describe("what the installer refuses", () => {
  it("refuses a directory that is not empty", () => {
    assert.notEqual(install(options(instance)).status, 0);
  });

  it("installs into a directory that is not empty when told to", () => {
    assert.equal(install(options(instance, { "--force": true })).status, 0);
  });

  it("refuses a command line with an option missing", () => {
    const asked = {
      "--root": instance,
      "--source": source(),
      "--user": USER,
      "--leader": LEADER,
    };
    assert.notEqual(install(asked).status, 0);
  });

  // A source with no version in it is not a version of the toolkit, whatever else is in it. The
  // same function answers for a clone and for an unpacked release, so this is also what stops an
  // update taking a package that is something else entirely.
  // One check and not two. A refusal and the reason for it are separate things wherever a refusal
  // can arrive for more than one reason, and here it cannot: with the version in the payload, a
  // source without one cannot be installed successfully whatever this function does, so a check on
  // the exit status alone would pass on a crash. Both in one expression, so neither half can go
  // missing quietly.
  //
  // And it reads the installer's OWN sentence, not the word VERSION anywhere in the output. An
  // installer that carried on past this would fall over copying the file that is not there, and
  // that crash names the same path on stderr — so a looser check passes on the failure it exists
  // to rule out. Measured: both a removed refusal and one downgraded to a warning went unnoticed
  // until this was anchored on the line the installer writes itself.
  it("refuses a source with no version in it, saying which entry that is", () => {
    const refused = install(options(`${instance}-noversion`, { "--source": withoutVersion() }));
    const said = refused.stderr
      .split("\n")
      .includes(`install: ${versionless} does not look like an OpenOv AI instance: no ${path.join(versionless, "lib", "VERSION")}`);
    assert.equal([refused.status === 0, said].join(" "), "false true", refused.stderr);
  });

  it("refuses a port below 1024", () => {
    assert.notEqual(install(options(`${instance}-lowport`, { "--port": 80 })).status, 0);
  });

  it("refuses a port that is not a number", () => {
    assert.notEqual(install(options(`${instance}-badport`, { "--port": "banana" })).status, 0);
  });

  it("refuses a way of signing in that does not exist", () => {
    assert.notEqual(install(options(`${instance}-badauth`, { "--auth": "sometimes" })).status, 0);
  });

  it("refuses a port that is not written in digits", () => {
    assert.notEqual(install(options(`${instance}-hexport`, { "--port": "0x1f90" })).status, 0);
  });

  it("refuses a command line with no way of signing in", () => {
    assert.notEqual(install(options(`${instance}-noauth`, { "--auth": undefined })).status, 0);
  });
});

// On a terminal, what the command line and the instance leave unanswered is asked for; the
// checks play the person, and drive the planning in-process because a check has no terminal to
// type at. Every mutation in tests/mutations-install.json names the check it was written to redden.
describe("what the installer asks for", () => {
  // The command line as parsed, whole, which a check then leaves one thing off.
  const typed = (changes = {}) => ({
    root: `${instance}-asked`,
    source: repo,
    user: USER,
    leader: LEADER,
    leaderModel: LEADER_MODEL,
    workerModel: WORKER_MODEL,
    port: String(PORT),
    auth: AUTH,
    ...changes,
  });

  // A person at the terminal, played from a list: each question takes the next answer, and what
  // was asked is kept, line for line. A question past the last answer is a question the check
  // did not expect, and says so rather than answering nothing for ever.
  function person(answers) {
    const asked = [];
    const ask = async (line) => {
      asked.push(line);
      if (answers.length === 0) {
        throw new Error(`asked more than the person had to say: ${JSON.stringify(line)}`);
      }
      return answers.shift();
    };
    return { asked, ask };
  }

  it("off a terminal, refuses a command line with an option missing, as it always did", async () => {
    await assert.rejects(resolvePlan(typed({ port: undefined }), null), UsageError);
    await assert.rejects(resolvePlan(typed({ root: undefined }), null), UsageError);
  });

  it("asks nothing when the command line says it all", async () => {
    const { asked, ask } = person([]);
    const plan = await resolvePlan(typed(), ask);
    assert.deepEqual(asked, []);
    assert.equal(plan.port, PORT);
  });

  it("asks only for what is missing, in order, with the default shown where there is one", async () => {
    const { asked, ask } = person(["Ann", "1234"]);
    const plan = await resolvePlan(typed({ user: undefined, port: undefined }), ask);
    assert.deepEqual(asked, ["Who does the team work for: ", "Which port does the chat page listen on, 0 for one picked at start [0]: "]);
    assert.deepEqual([plan.user, plan.port, plan.leader, plan.auth], ["Ann", 1234, LEADER, AUTH]);
  });

  it("takes the default on Enter", async () => {
    const { asked, ask } = person(["", ""]);
    const plan = await resolvePlan(typed({ leaderModel: undefined, auth: undefined }), ask);
    assert.equal(asked.length, 2);
    assert.deepEqual([plan.leaderModel, plan.auth], ["opus", "login"]);
  });

  // The Leader defaults to Opus and Workers to Sonnet, with no effort, and the question shows it.
  it("offers opus for the Leader and sonnet for Workers", async () => {
    const { asked, ask } = person(["", ""]);
    const plan = await resolvePlan(typed({ leaderModel: undefined, workerModel: undefined }), ask);
    assert.deepEqual(asked, ["Which model does the Leader run on [opus]: ", "Which model do Workers run on [sonnet]: "]);
    assert.deepEqual([plan.leaderModel, plan.workerModel], ["opus", "sonnet"]);
  });

  it("asks again on Enter where there is no default", async () => {
    const { asked, ask } = person(["", "   ", "Zed"]);
    const plan = await resolvePlan(typed({ leader: undefined }), ask);
    assert.equal(asked.length, 3);
    assert.equal(plan.leader, "Zed");
  });

  it("never asks for what was typed", async () => {
    const { asked, ask } = person(["Ann", "Zed"]);
    const plan = await resolvePlan(typed({ user: undefined, leader: undefined, port: "8000" }), ask);
    assert.equal(asked.some((line) => /port/.test(line)), false);
    assert.equal(plan.port, 8000);
  });

  // The instance made at the top of this file: its openovai.json has every answer.
  it("lets an instance's own openovai.json answer before any question", async () => {
    const { asked, ask } = person([]);
    const plan = await resolvePlan({ root: instance, source: repo }, ask);
    assert.deepEqual(asked, []);
    assert.deepEqual([plan.user, plan.leader, plan.port, plan.auth], [USER, LEADER, PORT, AUTH]);
  });

  it("refuses a command line without --source before asking anything", async () => {
    const { asked, ask } = person([]);
    await assert.rejects(resolvePlan(typed({ source: undefined, user: undefined }), ask), UsageError);
    assert.deepEqual(asked, []);
  });

  it("checks an answer as it checks a typed option, and asks no second time", async () => {
    const { asked, ask } = person(["80"]);
    await assert.rejects(resolvePlan(typed({ port: undefined }), ask), /--port must be/);
    assert.equal(asked.length, 1);
  });
});

// The toolkit runs on the node and claude its source tree pins, fetched by install.sh before
// anything else; what the machine has is neither asked about nor used.
describe("the runtime the installer needs", () => {
  it("installs on the toolkit's own node, by path", () => {
    const log = path.join(empty, "calls.txt");
    fs.mkdirSync(empty, { recursive: true });
    const made = install(options(`${instance}-own-node`), { ...process.env, OPENOVAI_STAND_IN_LOG: log });
    assert.equal(made.status, 0, made.stderr);
    assert.match(fs.readFileSync(log, "utf8"), new RegExp(`^node: ${path.join(repo, "lib", "install.mjs")} --root ${instance}-own-node `, "m"));
    remove(`${instance}-own-node`);
  });

  // Nothing under the data directory and nowhere to fetch from: refused in the bootstrap's words
  // and the installer's own, and nothing is installed.
  it("refuses to install when the runtime is not there and cannot be fetched", () => {
    fs.mkdirSync(empty, { recursive: true });
    const refused = install(options(`${instance}-no-runtime`), { ...process.env, XDG_DATA_HOME: empty, OPENOVAI_NODE_DIST: "http://127.0.0.1:9" });
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, new RegExp(`^runtime\\.sh: could not download http://127\\.0\\.0\\.1:9/v${pins(repo).node}/`, "m"));
    assert.match(refused.stderr, /^install\.sh: the runtime could not be fetched, so nothing can be installed$/m);
    assert.equal(fs.existsSync(`${instance}-no-runtime`), false);
  });
});

describe("a port the machine picks", () => {
  it("installs with --port 0", () => {
    assert.equal(install(options(chosen, { "--port": 0 })).status, 0);
  });

  it("records the port as 0 rather than one it chose", () => {
    assert.deepEqual(
      configProblems(path.join(chosen, "openovai.json"), {
        user: USER,
        leader: LEADER,
        leaderModel: LEADER_MODEL,
        workerModel: WORKER_MODEL,
        port: 0,
        auth: AUTH,
      }),
      [],
    );
  });
});

// The instance runs on the same runtimes the installer fetched, from the same data directory.
describe("the instance runs", () => {
  it("answers ovai configuration", () => {
    assert.equal(runOvai(instance, ["configuration"], process.env).status, 0);
  });

  it("names the User in ovai configuration", () => {
    assert.match(runOvai(instance, ["configuration"], process.env).stdout, new RegExp(USER));
  });

  it("names the runtimes it is on, under the data directory the installer used", () => {
    const pinned = pins(repo);
    assert.match(runOvai(instance, ["configuration"], process.env).stdout, new RegExp(`^runtime\\s+node ${pinned.node}, claude ${pinned.claude}, under ${path.join(runtimeData, "openovai")}$`, "m"));
  });
});

// A source is this workspace's payload with a version of its own, so what an instance ends up on
// can only have come from the source or from its commit — never from the repository these checks
// run in, whatever state that is in. `branch` makes it a checkout committed on that branch.
const SOURCE_VERSION = "0.0.0-source";

function makeSource(name, { branch = null } = {}) {
  const tree = `${instance}-${name}`;
  remove(tree);
  for (const entry of PAYLOAD) {
    fs.cpSync(path.join(repo, entry), path.join(tree, entry), { recursive: true });
  }
  fs.writeFileSync(path.join(tree, "lib", "VERSION"), `${SOURCE_VERSION}\n`);
  if (branch === null) {
    return { tree, hash: null };
  }
  const git = (...words) => {
    const done = spawnSync("git", ["-c", "user.name=OpenOv AI", "-c", "user.email=ovai@example.invalid", "-c", "commit.gpgsign=false", ...words], { cwd: tree, encoding: "utf8" });
    assert.equal(done.status, 0, done.stderr);
    return done.stdout.trim();
  };
  git("init", "--quiet", "--initial-branch", branch);
  git("add", "--all");
  git("commit", "--quiet", "--message", "the build");
  return { tree, hash: git("rev-parse", "HEAD").slice(0, 8) };
}

function installedFrom(name, tree) {
  const root = `${instance}-${name}`;
  remove(root);
  installed(options(root, { "--source": tree }));
  return fs.readFileSync(path.join(root, "lib", "VERSION"), "utf8").trim();
}

// A lab is installed from whatever branch is being tried, and its header has to say which commit
// that was rather than the last release. A checkout's hash is taken only committed and clean, as
// `update --from` takes it; anything else is installed on the version it carries.
describe("the version an install is on", () => {
  const trees = [];
  after(() => remove(...trees));

  it("carries the version a source that is no checkout says", () => {
    const { tree } = makeSource("plain-source");
    trees.push(tree,`${instance}-from-plain`);
    assert.equal(installedFrom("from-plain", tree), SOURCE_VERSION);
  });

  it("carries the first eight characters of the commit a clean checkout is on, whatever its branch", () => {
    const { tree, hash } = makeSource("feature-source", { branch: "feature" });
    trees.push(tree,`${instance}-from-feature`);
    assert.equal(installedFrom("from-feature", tree), hash);
  });

  it("carries the version a checkout with uncommitted changes says", () => {
    const { tree } = makeSource("dirty-source", { branch: "feature" });
    fs.writeFileSync(path.join(tree, "lib", "work-in-progress.mjs"), "\n");
    trees.push(tree,`${instance}-from-dirty`);
    assert.equal(installedFrom("from-dirty", tree), SOURCE_VERSION);
  });
});

// One version, written in two places for two readers: the file the payload carries, and the
// package declaration for tooling that reads that instead. Nothing makes one follow the other, so
// this is what says they have not drifted.
describe("the version the toolkit is on", () => {
  it("says the same thing in the payload and in the package", () => {
    const declared = JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8")).version;
    assert.equal(fs.readFileSync(path.join(repo, "lib", "VERSION"), "utf8").trim(), declared);
  });
});

// `npx @openovai/ovai` runs the command the package declares, through a link npm makes to it, and
// what that command must do is the installer on the package it sits in. The package here is the
// one npm would unpack: the payload and the wrapper, with the link made by hand.
describe("the npm package", () => {
  const declared = JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8"));
  const wrapper = path.join(repo, declared.bin.openovai);
  const unpacked = `${instance}-npm-package`;
  const linked = `${instance}-npm-link`;
  const root = `${instance}-from-npm`;
  after(() => remove(unpacked, linked, root));

  function unpackedPackage() {
    if (!fs.existsSync(unpacked)) {
      for (const entry of [...PAYLOAD, path.dirname(declared.bin.openovai)]) {
        fs.cpSync(path.join(repo, entry), path.join(unpacked, entry), { recursive: true });
      }
      fs.mkdirSync(linked, { recursive: true });
      fs.symlinkSync(path.join(unpacked, declared.bin.openovai), path.join(linked, "openovai"));
    }
    return path.join(linked, "openovai");
  }

  it("holds the payload and the command it runs, and the command is outside the payload", () => {
    for (const entry of PAYLOAD) {
      assert.ok(declared.files.includes(entry), `${entry} is not in files`);
    }
    assert.ok(declared.files.includes(path.dirname(declared.bin.openovai)));
    assert.equal(PAYLOAD.includes(path.dirname(declared.bin.openovai)), false);
    assert.match(fs.readFileSync(wrapper, "utf8"), /^#!\/usr\/bin\/env node\n/);
  });

  // The instance's launcher is sh and the runtime fetch accepts Linux and macOS only, so npm
  // refuses anything else before an instance exists that could not start.
  it("is refused by npm on any system the instance cannot run on", () => {
    assert.deepEqual([...declared.os].sort(), ["darwin", "linux"]);
  });

  it("installs an instance when run through a link, with the arguments it was given", () => {
    const done = spawnSync(unpackedPackage(), optionsToArguments(options(root, { "--source": undefined })), { encoding: "utf8" });
    assert.equal(done.status, 0, done.stderr);
    assert.ok(fs.existsSync(path.join(root, "bin", "ovai")));
    assert.match(fs.readFileSync(path.join(root, "desks", LEADER, "STATE.md"), "utf8"), /\S/);
    assert.equal(fs.readFileSync(path.join(root, "lib", "VERSION"), "utf8"), fs.readFileSync(path.join(repo, "lib", "VERSION"), "utf8"));
  });

  it("says what the installer refuses, and fails the way it does", () => {
    const done = spawnSync(unpackedPackage(), ["--root", root, "--no-such-flag"], { encoding: "utf8" });
    assert.notEqual(done.status, 0);
    assert.match(done.stderr, /no-such-flag/);
  });
});

// A release is cut from the repository, and what it carries for the Leader of a workspace taking it
// is a file in that repository. A release cut without one tells the Leader an update happened and
// nothing about what it was — which is the whole of what this feature is for.
describe("what a release says for itself", () => {
  it("carries notes for the Leader at the root of the repository", () => {
    assert.match(fs.readFileSync(path.join(repo, RELEASE_NOTES), "utf8").trim(), /\S/);
  });

  it("says something about the version being released", () => {
    assert.match(fs.readFileSync(path.join(repo, RELEASE_NOTES), "utf8"), new RegExp(fs.readFileSync(path.join(repo, "lib", "VERSION"), "utf8").trim()));
  });

  it("is not in the payload, since it describes a release rather than an instance", () => {
    assert.equal(PAYLOAD.includes(RELEASE_NOTES), false);
  });
});
