/**
 * The runtime behind a real broker 1.16.0, with caller disclosure.
 *
 * An operator rule names the provider identity `spk-runtime` and the slot
 * `runtime`. The runtime publishes there with that identity's secret, a caller
 * builds a document over Streamable HTTP, and the runtime's event log names
 * the caller the broker disclosed. The same identity on a slot the rule does
 * not cover learns nothing, and records no author.
 *
 * The broker runs in its own process (helpers/test-broker.mjs): it is ESM with
 * ESM dependencies that the CommonJS Jest runtime does not load.
 */
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { join } from "node:path";
import { DirectTransport } from "@cyanmycelium/mcp-broker-provider";
import { McpServerBuilder } from "@cyanmycelium/mcp-core/server";
import { RuntimeAdapter, RuntimeBehavior } from "spikypanda-mcp/runtime.behavior";
import { buildJobRegistry } from "spikypanda-factory";

// Jest's node environment does not expose Node's global WebSocket; `ws`
// accepts the same handshake headers (the provider secret).
// eslint-disable-next-line @typescript-eslint/no-var-requires
if (typeof globalThis.WebSocket === "undefined") globalThis.WebSocket = (require("ws") as { WebSocket: unknown }).WebSocket as typeof globalThis.WebSocket;

interface BrokerInfo {
    url: string;
    providerUrl: string;
    undisclosedProviderUrl: string;
    secret: string;
}

const registry = buildJobRegistry();
const SPEC = {
    nodes: [
        { id: "crew", typeId: "Physics.LifeSupport:crew", params: { count: 4, activity: "sleep" } },
        { id: "cabin", typeId: "Physics.LifeSupport:cabin-air", params: { initialPpm: 1500 } },
    ],
    connections: [{ from: ["crew", "co2Emission"], to: ["cabin", "emissionA"] }],
};

let child: ChildProcessWithoutNullStreams;
let broker: BrokerInfo;
const servers: Array<ReturnType<McpServerBuilder["build"]>> = [];

function startBroker(): Promise<BrokerInfo> {
    child = spawn(process.execPath, [join(__dirname, "helpers", "test-broker.mjs")], { stdio: "pipe" });
    return new Promise((resolve, reject) => {
        let out = "";
        let err = "";
        child.stderr.on("data", (d) => (err += String(d)));
        child.stdout.on("data", (d) => {
            out += String(d);
            const line = out.split("\n")[0];
            if (out.includes("\n")) resolve(JSON.parse(line) as BrokerInfo);
        });
        child.on("exit", (code) => reject(new Error(`test broker exited with ${code}: ${err}`)));
    });
}

async function publish(url: string): Promise<RuntimeAdapter> {
    const adapter = new RuntimeAdapter(registry);
    const transport = new DirectTransport(url, { secret: broker.secret });
    const server = new McpServerBuilder().withName("spk-runtime").withTransport(transport).register(new RuntimeBehavior(adapter)).build();
    servers.push(server);
    await server.start();
    return adapter;
}

/** One JSON-RPC answer, whether the endpoint replied in JSON or as an event stream. */
async function answer(response: Response): Promise<{ result?: unknown; error?: { message: string } }> {
    const text = await response.text();
    const data = text.trimStart().startsWith("{") ? text : text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).pop() ?? "";
    return JSON.parse(data);
}

async function call(slot: string, caller: string, tool: string, args: Record<string, unknown>): Promise<{ result?: unknown; error?: { message: string } }> {
    const headers = { authorization: `Bearer ${caller}`, "content-type": "application/json", accept: "application/json, text/event-stream" };
    const init = await fetch(`${broker.url}/${slot}/mcp`, {
        method: "POST",
        headers,
        body: JSON.stringify({ jsonrpc: "2.0", id: "init", method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "spk-tests", version: "0" } } }),
    });
    const sessionId = init.headers.get("mcp-session-id");
    await init.text();
    if (!sessionId) throw new Error(`no session on ${slot}: HTTP ${init.status}`);
    const session = { ...headers, "mcp-session-id": sessionId };
    await fetch(`${broker.url}/${slot}/mcp`, { method: "POST", headers: session, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }).then((r) => r.text());
    const response = await fetch(`${broker.url}/${slot}/mcp`, { method: "POST", headers: session, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: tool, arguments: args } }) });
    return answer(response);
}

const lastEvent = (a: RuntimeAdapter) => {
    const events = a.controller.events.read().events;
    return events[events.length - 1];
};

describe("the runtime behind a real broker 1.16.0, caller disclosure", () => {
    beforeAll(async () => {
        broker = await startBroker();
    }, 30_000);

    afterAll(async () => {
        for (const s of servers) await s.stop();
        child?.stdin.end();
    });

    it("records the caller the broker disclosed on the slot the rule covers", async () => {
        const runtime = await publish(broker.providerUrl);
        const reply = await call("runtime", "alice", "document_build", { spec: SPEC, name: "cabin" });
        expect(reply.error).toBeUndefined();
        expect(lastEvent(runtime)).toMatchObject({ kind: "tool.called", tool: "document_build", ok: true, caller: { disclosure: "runtime-authors" } });
        const caller = lastEvent(runtime).caller as { ids: string[]; correlationId: string };
        expect(caller.ids).toEqual(expect.arrayContaining(["user:alice", "client:claude-code"]));
        expect(typeof caller.correlationId).toBe("string");
    }, 30_000);

    it("records no author on a slot the rule does not cover", async () => {
        const runtime = await publish(broker.undisclosedProviderUrl);
        const reply = await call("runtime-other", "bob", "document_build", { spec: SPEC, name: "cabin" });
        expect(reply.error).toBeUndefined();
        expect(lastEvent(runtime)).toMatchObject({ kind: "tool.called", tool: "document_build", ok: true });
        expect(lastEvent(runtime)).not.toHaveProperty("caller");
    }, 30_000);
});
