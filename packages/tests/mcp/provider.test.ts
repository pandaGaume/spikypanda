import type { GraphRunner } from "spikypanda-nodeeditor";
import { publishToBroker } from "spikypanda-mcp/provider";

/** Controllable socket boundary; the server and provider are the installed libraries. */
class TestSocket {
    static readonly OPEN = 1;
    static readonly CLOSED = 3;
    static instances: TestSocket[] = [];
    static mode: "open" | "pending" | "error" | "close-on-open" = "open";

    readyState = 0;
    onopen: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: ((event: { code: number; reason: string }) => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;

    constructor(readonly url: string) {
        TestSocket.instances.push(this);
        queueMicrotask(() => {
            if (TestSocket.mode === "pending") return;
            if (TestSocket.mode === "error") {
                this.onerror?.();
                return;
            }
            this.readyState = TestSocket.OPEN;
            this.onopen?.();
            if (TestSocket.mode === "close-on-open") this.close();
        });
    }

    send(_data: string): void {}

    close(): void {
        if (this.readyState === TestSocket.CLOSED) return;
        this.readyState = TestSocket.CLOSED;
        this.onclose?.({ code: 1000, reason: "" });
    }

    refuse(reason: string): void {
        this.readyState = TestSocket.CLOSED;
        this.onclose?.({ code: 1008, reason });
    }
}

const runner = {} as GraphRunner;
let socketDescriptor: PropertyDescriptor | undefined;

beforeEach(() => {
    socketDescriptor = Object.getOwnPropertyDescriptor(globalThis, "WebSocket");
    Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: TestSocket });
    TestSocket.instances = [];
    TestSocket.mode = "open";
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (socketDescriptor) Object.defineProperty(globalThis, "WebSocket", socketDescriptor);
    else Reflect.deleteProperty(globalThis, "WebSocket");
});

describe("studio publication lifecycle", () => {
    it("bounds the initial connection and closes a socket that never opens", async () => {
        jest.useFakeTimers();
        TestSocket.mode = "pending";
        const opening = publishToBroker(runner, { slot: "audit", connectTimeoutMs: 30 });
        const rejection = expect(opening).rejects.toThrow("did not open within 30 ms");
        await jest.advanceTimersByTimeAsync(30);
        await rejection;
        expect(TestSocket.instances[0].readyState).toBe(TestSocket.CLOSED);
    });

    it("rejects an opening error and releases the failed socket", async () => {
        TestSocket.mode = "error";
        await expect(publishToBroker(runner)).rejects.toThrow("transport failed to open");
        expect(TestSocket.instances[0].readyState).toBe(TestSocket.CLOSED);
    });

    it("rejects a transport that closed before publication completed", async () => {
        jest.spyOn(console, "warn").mockImplementation(() => {});
        TestSocket.mode = "close-on-open";
        await expect(publishToBroker(runner)).rejects.toThrow("closed before publication completed");
    });

    it("reports a post-open broker refusal and stops reporting a connected transport", async () => {
        const warning = jest.spyOn(console, "warn").mockImplementation(() => {});
        const publication = await publishToBroker(runner, { slot: "audit" });
        expect(publication.isConnected()).toBe(true);
        TestSocket.instances[0].refuse("Provider audit is already connected");
        expect(publication.isConnected()).toBe(false);
        expect(warning.mock.calls.flat().join(" ")).toContain("already connected");
        expect(warning.mock.calls.flat().join(" ")).toContain("disconnected");
        await publication.stop();
    });

    it("releases a successful publication without a false disconnect warning", async () => {
        const warning = jest.spyOn(console, "warn").mockImplementation(() => {});
        const publication = await publishToBroker(runner);
        await publication.stop();
        expect(publication.isConnected()).toBe(false);
        expect(warning).not.toHaveBeenCalled();
    });

    it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("rejects invalid connection timeout %s before opening a socket", async (connectTimeoutMs) => {
        await expect(publishToBroker(runner, { connectTimeoutMs })).rejects.toThrow("connectTimeoutMs must be a positive number");
        expect(TestSocket.instances).toHaveLength(0);
    });
});
