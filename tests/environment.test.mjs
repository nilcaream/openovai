// What a process started here carries of the one that started it. A server typed in a session's
// shell, and every session that server starts, get this instance's Claude Code home and nothing of
// the session or the seat they were started from; the machine's sign-in stays when the instance
// inherits it.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { environment, home, serverEnvironment } from "../lib/claude.mjs";

// What Claude Code and a seat put on a session, as read off a server started from a seat's shell.
const STARTERS = {
  CLAUDECODE: "1",
  CLAUDE_CODE_ENTRYPOINT: "sdk-cli",
  CLAUDE_CODE_SESSION_ID: "00000000-0000-0000-0000-000000000000",
  CLAUDE_CODE_SESSION_ATTENDED: "0",
  CLAUDE_CODE_CHILD_SESSION: "1",
  CLAUDE_CODE_MESSAGING_SOCKET: "/run/user/1000/cc-socks/1.sock",
  CLAUDE_CODE_MESSAGING_TOKEN: "token",
  CLAUDE_CODE_EXECPATH: "/somewhere/claude.exe",
  CLAUDE_CODE_PROJECT_DIR_NAME: "somebody-else",
  CLAUDE_PID: "1",
  CLAUDE_EFFORT: "medium",
  PWD: "/somewhere/else",
  OLDPWD: "/somewhere",
  OPENOVAI_SEAT: "Starter",
  CLAUDE_CONFIG_DIR: "/somewhere/else/.local",
};
const SIGN_IN = { CLAUDE_CODE_OAUTH_TOKEN: "machine-sign-in" };

describe("what a process started here carries of its starter", () => {
  let root;
  const saved = {};
  before(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "openovai-environment-"));
    for (const [name, value] of Object.entries({ ...STARTERS, ...SIGN_IN })) {
      saved[name] = process.env[name];
      process.env[name] = value;
    }
  });
  after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("starts the server with this instance's home and nothing of the session or seat it was typed in", () => {
    const env = serverEnvironment(root);
    for (const name of Object.keys(STARTERS)) {
      if (name === "CLAUDE_CONFIG_DIR") continue;
      assert.equal(env[name], undefined, `${name} is the starter's, not the server's`);
    }
    assert.equal(env.CLAUDE_CONFIG_DIR, home(root));
    assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, SIGN_IN.CLAUDE_CODE_OAUTH_TOKEN, "the machine's sign-in is not the starter's to take away");
  });

  it("starts a seat with nothing of the session the server was typed in, and its own seat and home", () => {
    const env = environment(root, "inherit", "Paul");
    for (const name of Object.keys(STARTERS)) {
      if (["CLAUDE_CONFIG_DIR", "OPENOVAI_SEAT", "CLAUDE_CODE_PROJECT_DIR_NAME"].includes(name)) continue;
      assert.equal(env[name], undefined, `${name} is the starter's, not the seat's`);
    }
    assert.equal(env.OPENOVAI_SEAT, "Paul");
    assert.equal(env.CLAUDE_CONFIG_DIR, home(root));
    assert.equal(env.CLAUDE_CODE_PROJECT_DIR_NAME, "workspace");
    assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, SIGN_IN.CLAUDE_CODE_OAUTH_TOKEN, "inherit keeps the machine's sign-in");
  });

  it("turns the Artifact tools on for a seat, and leaves a value the person set as it is", () => {
    const kept = process.env.CLAUDE_CODE_ARTIFACT;
    try {
      delete process.env.CLAUDE_CODE_ARTIFACT;
      assert.equal(environment(root, "inherit", "Paul").CLAUDE_CODE_ARTIFACT, "1");
      assert.equal(environment(root, "inherit", null).CLAUDE_CODE_ARTIFACT, undefined, "nobody's start has it forced");
      process.env.CLAUDE_CODE_ARTIFACT = "0";
      assert.equal(environment(root, "inherit", "Paul").CLAUDE_CODE_ARTIFACT, "0", "the person's own value was overruled");
    } finally {
      if (kept === undefined) delete process.env.CLAUDE_CODE_ARTIFACT;
      else process.env.CLAUDE_CODE_ARTIFACT = kept;
    }
  });

  it("keeps a seat's process alive when auto mode cannot check a call, and leaves a value the person set as it is", () => {
    const kept = process.env.CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR;
    try {
      delete process.env.CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR;
      assert.equal(environment(root, "inherit", "Paul").CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR, "1");
      assert.equal(environment(root, "inherit", null).CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR, undefined, "nobody's start has it forced");
      process.env.CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR = "0";
      assert.equal(environment(root, "inherit", "Paul").CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR, "0", "the person's own value was overruled");
    } finally {
      if (kept === undefined) delete process.env.CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR;
      else process.env.CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR = kept;
    }
  });

  it("turns Claude Code's silent-turn reminder off for a seat, and leaves a value the person set as it is", () => {
    const kept = process.env.CLAUDE_CODE_SILENT_TURN_REMINDER;
    try {
      delete process.env.CLAUDE_CODE_SILENT_TURN_REMINDER;
      assert.equal(environment(root, "inherit", "Paul").CLAUDE_CODE_SILENT_TURN_REMINDER, "0");
      assert.equal(environment(root, "inherit", null).CLAUDE_CODE_SILENT_TURN_REMINDER, undefined, "nobody's start has it forced");
      process.env.CLAUDE_CODE_SILENT_TURN_REMINDER = "1";
      assert.equal(environment(root, "inherit", "Paul").CLAUDE_CODE_SILENT_TURN_REMINDER, "1", "the person's own value was overruled");
    } finally {
      if (kept === undefined) delete process.env.CLAUDE_CODE_SILENT_TURN_REMINDER;
      else process.env.CLAUDE_CODE_SILENT_TURN_REMINDER = kept;
    }
  });


  it("leaves the claude.ai account's connectors to every start, a seat's among them, and the person's switch as it is", () => {
    const kept = process.env.ENABLE_CLAUDEAI_MCP_SERVERS;
    try {
      delete process.env.ENABLE_CLAUDEAI_MCP_SERVERS;
      assert.equal(environment(root, "inherit", "Paul").ENABLE_CLAUDEAI_MCP_SERVERS, undefined, "a seat's connectors were taken away");
      assert.equal(environment(root, "inherit", null).ENABLE_CLAUDEAI_MCP_SERVERS, undefined, "nobody's connectors were taken away");
      process.env.ENABLE_CLAUDEAI_MCP_SERVERS = "false";
      assert.equal(environment(root, "inherit", "Paul").ENABLE_CLAUDEAI_MCP_SERVERS, "false", "the person's own switch was dropped");
    } finally {
      if (kept === undefined) delete process.env.ENABLE_CLAUDEAI_MCP_SERVERS;
      else process.env.ENABLE_CLAUDEAI_MCP_SERVERS = kept;
    }
  });

  it("is what `ovai start` spawns the server with", () => {
    const source = fs.readFileSync(new URL("../lib/ovai.mjs", import.meta.url), "utf8");
    assert.match(source, /spawn\(nodeCommand\(root\), \[SERVER, "--root", root\], \{\s*cwd: root,\s*env: serverEnvironment\(root\),/);
  });
});
