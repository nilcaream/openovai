// The storm and malformed-input run (tests/peer-storm.mjs) against the real server in-process:
// afterwards the page answers, the Leader's /mcp door answers, no fault was caught, and a paired
// client still sends. The gate before any listener binds an address other than loopback.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { read } from "../lib/chat/conversation.mjs";
import { rulesPending } from "../lib/chat/permissions.mjs";
import { waitFor } from "./helpers.mjs";
import { LEADER, instance, page, seatUp, settle, setup, tool, url } from "./lifecycle-helpers.mjs";
import { confirm, newClient, pairUpTo } from "./peer-client.mjs";
import { storm } from "./peer-storm.mjs";

setup("peer-storm", () => Date.now(), { extra: { peerPorts: [0] } });

describe("a storm on the peer listener", () => {
  it("leaves the page, the seats' door and a paired client working", { timeout: 120_000 }, async () => {
    const leader = await seatUp(LEADER);
    await tool(leader.secret, "peer", { listen: "127.0.0.1", why: "storm" });
    const listen = await waitFor(() => rulesPending(LEADER).find((card) => card.kind === "peer-listen") ?? null);
    await page("POST", `/sessions/${LEADER}/permission`, { id: listen.id, decision: "allow" });
    const port = JSON.parse((await tool(leader.secret, "peer", {})).text).listener.port;
    const client = newClient();
    await tool(leader.secret, "peer", { pair: "open", from: "127.0.0.1", as: "storm" });
    await pairUpTo(port, client, { name: "storm" });
    const card = await waitFor(() => rulesPending(LEADER).find((one) => one.kind === "peer-pair") ?? null);
    const confirmed = confirm(port, client);
    await settle(100);
    await page("POST", `/sessions/${LEADER}/permission`, { id: card.id, decision: "pair" });
    const { token } = (await confirmed).body;

    const { sent, slowEnded } = await storm({ port, client, token, say: (line) => console.log(`# ${line}`) });
    assert.equal(sent, true, "the paired client could not send after the storm");
    assert.equal(slowEnded, true, "a request sent a byte every 2 s was still open after 14 s");
    assert.equal((await fetch(`${url}/health`)).status, 200);
    const listed = await tool(leader.secret, "peer", {});
    assert.equal(listed.refused, false);
    const faults = read(instance, LEADER).filter((row) => typeof row.text === "string" && row.text.startsWith("A fault in the peer code"));
    assert.deepEqual(faults, []);
  });
});
