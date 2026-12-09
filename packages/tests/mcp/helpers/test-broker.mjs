/**
 * A real broker for the runtime's caller-disclosure test, in its own process.
 *
 * The broker ships ESM with ESM dependencies (jose, re2js) that the CommonJS
 * Jest runtime does not load, so the test starts it here and talks to it over
 * the network, as any provider and client would. One JSON line on stdout
 * gives the addresses and the provider secret; closing stdin stops it.
 */
import { startTestBroker } from "@cyanmycelium/mcp-broker/testing";

const broker = await startTestBroker({
    callers: { alice: { client: "claude-code" }, bob: {} },
    providers: { "spk-runtime": {} },
    callerDisclosure: [{ id: "runtime-authors", provider: "spk-runtime", slots: ["runtime"] }],
});

process.stdout.write(
    JSON.stringify({
        url: broker.url,
        providerUrl: broker.providerUrl("runtime"),
        undisclosedProviderUrl: broker.providerUrl("runtime-other"),
        secret: broker.providerSecret("spk-runtime"),
    }) + "\n",
);

const stop = async () => {
    await broker.stop();
    process.exit(0);
};
process.stdin.on("end", stop);
process.stdin.on("close", stop);
process.stdin.resume();
