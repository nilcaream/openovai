// What a dialog on a panel shows, decided in lib/chat/dialog.mjs and drawn by the page: the
// words of the request and nothing else, and the three buttons each kind of question has.
//
// Every mutation in tests/mutations-dialog.json names the check it was written to redden.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { answerOf, answeredInput, dialogOf } from "../lib/chat/dialog.mjs";

const line = (dialog, kind) => dialog.lines.filter((held) => held.kind === kind).map((held) => held.text);
const decisions = (dialog) => dialog.buttons.map((button) => button.decision);

describe("a call stop", () => {
  const push = dialogOf({ id: "r1", tool: "Bash", input: { command: "git push", description: "push the branch" }, shape: ["Bash(git push:*)"] }, "Paul");

  it("heads a call stop with who wants which tool", () => {
    assert.equal(push.kind, "call");
    assert.equal(push.heading, "Paul wants to use Bash");
  });

  it("shows the command as the session wrote it", () => {
    assert.deepEqual(line(push, "command"), ["git push"]);
  });

  it("carries the reason the session gave, verbatim, or none", () => {
    assert.deepEqual(line(push, "reason"), ["push the branch"]);
    const bare = dialogOf({ id: "r2", tool: "Bash", input: { command: "ls" } }, "Paul");
    assert.deepEqual(line(bare, "reason"), []);
    const blank = dialogOf({ id: "r3", tool: "Bash", input: { command: "ls", description: "   " } }, "Paul");
    assert.deepEqual(line(blank, "reason"), []);
  });

  it("shows the path of a write, and no reason line for it", () => {
    const write = dialogOf({ id: "r4", tool: "Write", input: { file_path: "projects/Paul/notes.md", content: "x" }, shape: ["Edit(/projects/Paul/**)"] }, "Paul");
    assert.deepEqual(line(write, "path"), ["projects/Paul/notes.md"]);
    assert.deepEqual(line(write, "reason"), []);
    assert.deepEqual(line(write, "input"), []);
  });

  it("shows another tool's input whole, as the request made it", () => {
    const fetch_ = dialogOf({ id: "r5", tool: "WebFetch", input: { url: "https://x" } }, "Paul");
    assert.deepEqual(line(fetch_, "input"), ['{"url":"https://x"}']);
    assert.deepEqual(line(fetch_, "reason"), []);
    assert.deepEqual(line(fetch_, "command"), []);
  });

  it("offers Always only where a rule was composed", () => {
    assert.deepEqual(decisions(push), ["allow", "always", "deny"]);
    const bare = dialogOf({ id: "r6", tool: "WebFetch", input: { url: "https://x" } }, "Paul");
    assert.deepEqual(decisions(bare), ["allow", "deny"]);
    assert.deepEqual(line(bare, "rules"), [], "no rules line without an Always to save them");
  });

  it("says which subagent made the call, in the words it was started with, first under the heading", () => {
    const from = (agent) => dialogOf({ id: "r10", tool: "Bash", input: { command: "make" }, agent }, "Paul");
    const named = from({ id: "a7f3", type: "Explore", description: "build the thing" });
    assert.equal(named.heading, "Paul wants to use Bash");
    assert.deepEqual(named.lines[0], { kind: "agent", text: "from its subagent Explore — “build the thing”" });
    assert.deepEqual(line(from({ id: "a7f3", type: "Explore" }), "agent"), ["from its subagent Explore"]);
    assert.deepEqual(line(from({ id: "b9e1" }), "agent"), ["from a subagent"]);
    assert.deepEqual(line(push, "agent"), [], "the session's own call says nothing of a subagent");
    const other = dialogOf({ id: "r11", tool: "WebFetch", input: { url: "https://x" }, agent: { id: "b9e1" } }, "Paul");
    assert.deepEqual(line(other, "input"), ['{"url":"https://x"}'], "another tool's input is shown whole under the subagent's line too");
  });

  it("shows every rule the Always press saves, one to a line, and keeps the button's label short", () => {
    assert.deepEqual(line(push, "rules"), ["Bash(git push:*)"]);
    assert.equal(push.buttons[1].label, "Always allow");
    const compound = dialogOf({ id: "r8", tool: "Bash", input: { command: "npm test && make build" }, shape: ["Bash(npm:*)", "Bash(make:*)"] }, "Paul");
    assert.deepEqual(line(compound, "rules"), ["Bash(npm:*)\nBash(make:*)"]);
    assert.equal(compound.buttons[1].label, "Always allow");
    assert.deepEqual(compound.lines.slice(-2), [{ kind: "saves", text: "Always allow saves:" }, { kind: "rules", text: "Bash(npm:*)\nBash(make:*)" }], "the rules are the last line, right above the buttons, under what the press does with them");
    const bare = dialogOf({ id: "r9", tool: "WebFetch", input: { url: "https://x" } }, "Paul");
    assert.deepEqual(line(bare, "saves"), [], "no caption without rules");
  });
});

describe("a rule request for one seat", () => {
  const rule = dialogOf({ id: "q2", kind: "rule", rule: "Bash(cmake --build build)", why: "the whisper.cpp build", from: "Martin", for: "Paul", task: "Voice input: build whisper.cpp" }, "Martin");

  it("heads it with who asks and for whom, and names the seat's task under the rule", () => {
    assert.equal(rule.heading, "Martin asks you to allow a rule for Paul alone");
    assert.deepEqual(line(rule, "rule"), ["Bash(cmake --build build)"]);
    assert.deepEqual(line(rule, "held"), ["Paul's task: Voice input: build whisper.cpp"]);
    assert.deepEqual(line(rule, "why"), ["the whisper.cpp build"]);
  });

  it("offers Allow and Deny alone", () => {
    assert.deepEqual(decisions(rule), ["allow", "deny"]);
  });
});

describe("a rule request", () => {
  const rule = dialogOf({ id: "q1", kind: "rule", rule: "Bash(git push:*)", why: "the User asked to push without asking", from: "Martin" }, "Martin");

  it("heads a rule request with who asks", () => {
    assert.equal(rule.kind, "rule");
    assert.equal(rule.heading, "Martin asks you to settle a rule");
  });

  it("shows the rule", () => {
    assert.deepEqual(line(rule, "rule"), ["Bash(git push:*)"]);
  });

  it("shows why the rule was asked", () => {
    assert.deepEqual(line(rule, "why"), ["the User asked to push without asking"]);
  });

  it("gives a call stop and a rule request their own three buttons", () => {
    assert.deepEqual(decisions(rule), ["allow", "deny", "ask"]);
    assert.equal(rule.buttons[2].label, "Ask every time");
    const call = dialogOf({ id: "r7", tool: "Bash", input: { command: "git push" }, shape: ["Bash(git push:*)"] }, "Paul");
    assert.deepEqual(decisions(call), ["allow", "always", "deny"]);
    assert.ok(!decisions(call).includes("ask"));
    assert.ok(!decisions(rule).includes("always"));
  });
});

describe("a rule request for a rule already held", () => {
  const moved = dialogOf({ id: "q2", kind: "rule", rule: "Bash(git push:*)", why: "push without asking", from: "Martin", now: ["deny"] }, "Martin");

  it("says where the rule stands now, between the rule and the why, and keeps the three buttons", () => {
    assert.deepEqual(moved.lines, [
      { kind: "rule", text: "Bash(git push:*)" },
      { kind: "held", text: "Now: denied" },
      { kind: "why", text: "push without asking" },
    ]);
    assert.deepEqual(decisions(moved), ["allow", "deny", "ask"]);
  });

  it("says nothing of where a rule stands that no list holds", () => {
    assert.deepEqual(line(dialogOf({ id: "q1", kind: "rule", rule: "Bash(x:*)", why: "w", from: "Martin" }, "Martin"), "held"), []);
  });
});

describe("a removal", () => {
  const card = (extra) => dialogOf({ id: "r1", kind: "remove", rule: "Bash(npm ci:*)", why: "it is not needed any more", from: "Martin", now: ["ask"], ...extra }, "Martin");

  it("heads a removal with who asks", () => {
    assert.equal(card({}).kind, "remove");
    assert.equal(card({}).heading, "Martin asks you to remove a rule");
  });

  it("shows the rule, where it stands, the why, and the ledger's line for it", () => {
    const shown = card({ ledger: ["- `Bash(npm ci:*)` (ask) — Martin, 2026-10-03, for `npm ci`"] });
    assert.deepEqual(shown.lines, [
      { kind: "rule", text: "Bash(npm ci:*)" },
      { kind: "held", text: "Now: asked every time" },
      { kind: "why", text: "it is not needed any more" },
      { kind: "ledger", text: "- `Bash(npm ci:*)` (ask) — Martin, 2026-10-03, for `npm ci`" },
    ]);
  });

  it("shows the ledger's line for every list that holds it", () => {
    const shown = card({ now: ["allow", "ask"], ledger: ["- `Bash(npm ci:*)` (allow) — Martin, 2026-10-03, for `npm ci`", "- `Bash(npm ci:*)` (ask) — Martin, 2026-10-04, for `npm ci`"] });
    assert.deepEqual(line(shown, "ledger"), ["- `Bash(npm ci:*)` (allow) — Martin, 2026-10-03, for `npm ci`", "- `Bash(npm ci:*)` (ask) — Martin, 2026-10-04, for `npm ci`"]);
    assert.deepEqual(line(shown, "held"), ["Now: allowed and asked every time"]);
  });

  it("says so when the ledger has no line for it, and names every list a hand edit put it in", () => {
    const shown = card({ now: ["allow", "ask"] });
    assert.deepEqual(line(shown, "held"), ["Now: allowed and asked every time", "Not in .claude/allowed.md: written by hand, or when the instance was made."]);
    assert.deepEqual(line(shown, "ledger"), []);
  });

  it("says what one of ovai's defaults is for, and that removing it is remembered", () => {
    const shown = card({ default: "Refuses this command to every session." });
    assert.equal(line(shown, "held").at(-1), "One of ovai's default rules: Refuses this command to every session. Removing it also means ovai does not offer it again after an update.");
  });

  it("offers Remove and Keep, and nothing else", () => {
    assert.deepEqual(card({}).buttons, [{ decision: "remove", label: "Remove" }, { decision: "keep", label: "Keep" }]);
  });
});

describe("a default", () => {
  const card = (list) => dialogOf({ id: "d1", kind: "default", list, rule: "Bash(sudo:*)", why: "the rule's why", from: "OpenOv AI" }, "Bob");

  it("says it came with the update, whoever's panel it is on", () => {
    assert.equal(card("deny").kind, "default");
    assert.equal(card("deny").heading, "A new ovai default rule came with the update");
  });

  it("shows the rule, its why, and what Ignore does", () => {
    assert.deepEqual(line(card("deny"), "rule"), ["Bash(sudo:*)"]);
    assert.deepEqual(line(card("deny"), "why"), ["the rule's why", "Ignore, and ovai never asks about this rule again."]);
  });

  it("offers two buttons: the recommended list, labelled as what it does, and Ignore", () => {
    assert.deepEqual(card("deny").buttons, [{ decision: "deny", label: "Deny" }, { decision: "ignore", label: "Ignore" }]);
    assert.deepEqual(card("allow").buttons, [{ decision: "allow", label: "Allow" }, { decision: "ignore", label: "Ignore" }]);
    assert.deepEqual(card("ask").buttons, [{ decision: "ask", label: "Ask every time" }, { decision: "ignore", label: "Ignore" }]);
  });
});

describe("a question", () => {
  const input = {
    questions: [
      { question: "Which branch?", header: "Branch", options: [{ label: "main", description: "the default" }, { label: "next" }], multiSelect: false },
      { question: "Which checks?", header: "Checks", options: [{ label: "unit" }, { label: "lint" }], multiSelect: true },
    ],
  };
  const request = { id: "q1", tool: "AskUserQuestion", input, shape: ["AskUserQuestion"] };

  it("shows every question with its options, answered Send or Cancel and never Always", () => {
    const dialog = dialogOf(request, "Paul");
    assert.equal(dialog.kind, "questions");
    assert.equal(dialog.heading, "Paul asks you");
    assert.deepEqual(dialog.questions, [
      { question: "Which branch?", header: "Branch", multiSelect: false, options: [{ label: "main", description: "the default" }, { label: "next", description: "" }] },
      { question: "Which checks?", header: "Checks", multiSelect: true, options: [{ label: "unit", description: "" }, { label: "lint", description: "" }] },
    ]);
    assert.deepEqual(decisions(dialog), ["answer", "deny"]);
    assert.deepEqual(dialog.buttons.map((button) => button.label), ["Send", "Cancel"]);
  });

  it("sends the words typed in Other only while Other is picked", () => {
    assert.equal(answerOf({ picked: ["main"], other: false, own: "typed, then left" }), "main");
    assert.equal(answerOf({ picked: [], other: true, own: " a feature branch " }), "a feature branch");
    assert.equal(answerOf({ picked: ["unit", "lint"], other: true, own: "e2e" }), "unit, lint, e2e");
    assert.equal(answerOf({ picked: [], other: true, own: "  " }), "");
    assert.equal(answerOf({ picked: [], other: false, own: "" }), "");
  });

  it("goes back as its own input with an answer for every question", () => {
    assert.deepEqual(answeredInput(request, { "Which branch?": "main", "Which checks?": " unit, lint ", "Not asked": "x" }), {
      ...input,
      answers: { "Which branch?": "main", "Which checks?": "unit, lint" },
    });
  });

  it("goes back as nothing while a question has no answer, or for a call that is not a question", () => {
    assert.equal(answeredInput(request, { "Which branch?": "main" }), null);
    assert.equal(answeredInput(request, { "Which branch?": "main", "Which checks?": "  " }), null);
    assert.equal(answeredInput(request, null), null);
    assert.equal(answeredInput({ id: "b1", tool: "Bash", input: { command: "ls" } }, {}), null);
  });
});
