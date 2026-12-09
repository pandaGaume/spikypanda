/**
 * Publishing the studio into a broker slot.
 *
 * A browser cannot be an MCP server in the ordinary sense: it listens on
 * nothing. The broker inverts the connection. The studio dials out over a
 * WebSocket and registers itself in a named slot, and clients reach that slot
 * through the broker's own endpoints. The broker owns transport and session
 * routing; graph state stays in the studio. Replacing the broker does not
 * change the graph controller's API.
 *
 * `DirectTransport`, not `MultiplexTransport`. The studio publishes exactly one
 * server into one slot, and the slot has its own URL, `/provider/<slot>`, so the
 * broker sends plain messages on it. Multiplex wraps everything in a named
 * envelope for sharing one socket between several servers; pointed at a single
 * slot URL it registers fine and then never answers, because the messages it
 * receives are not the shape it expects. The symptom is precise and misleading:
 * the broker reports the provider connected, and every request sits in its
 * pending queue forever.
 *
 * The transport lives in `@cyanmycelium/mcp-broker-provider`, not in
 * `mcp-core`. That split is deliberate on the library's side, the tunnel being
 * CyanMycelium topology rather than protocol, and it is why the broker is a
 * process to run (`npx @cyanmycelium/mcp-broker`) and not a dependency to
 * bundle.
 *
 * The studio never learns who calls it. Broker 1.16.0 discloses the caller
 * (`params._meta["io.cyanmycelium/caller"]`, read with `callerSubjectOf()`
 * from provider 0.6.0) only to a provider identity an operator rule names, and
 * that identity is proven by the `X-Provider-Token` handshake header, which a
 * browser WebSocket cannot send. A studio page is therefore an anonymous
 * provider, and its tool calls carry no author. A Node host publishing
 * `RuntimeBehavior` with a secret does receive it, and records it in
 * `spk://events`.
 */
import { DirectTransport } from "@cyanmycelium/mcp-broker-provider";
import { rasterizeSvg } from "./widget.raster.js";
import { McpServerBuilder } from "@cyanmycelium/mcp-core/server";
import type { GraphRunner } from "spikypanda-nodeeditor";
import { GraphAdapter } from "./graph.adapter.js";
import type { PluginLoader } from "./graph.controller.js";
import { GraphBehavior } from "./graph.behavior.js";
import { WidgetAdapter } from "./widget.adapter.js";
import { WidgetBehavior } from "./widget.behavior.js";
import type { WidgetHost } from "./widget.controller.js";

/** Where the studio publishes itself, and under what name. */
export interface PublishOptions {
    /**
     * Slot name. Clients reach the studio at `<broker>/<slot>/mcp`, and a
     * stdio bridge selects it with `MCP_BROKER_STDIO_PROVIDER=<slot>`.
     */
    readonly slot?: string;
    /**
     * Broker tunnel URL. Defaults to the broker's own default port on
     * localhost. Note the broker must list this page's origin in
     * `MCP_BROKER_ALLOWED_ORIGINS`, or the browser is refused on the client
     * endpoint.
     */
    readonly tunnelUrl?: string;
    /** Server name announced during the MCP handshake. */
    readonly name?: string;
    /** How long to wait for the tunnel to open before failing. Default 5000 ms. */
    readonly connectTimeoutMs?: number;
    /**
     * Locale for tool descriptions, "en" or "fr". Defaults to English.
     *
     * Selects the descriptions served by this publication. It does not infer
     * a language from the client name or from the graph being simulated.
     */
    readonly locale?: string;
    /**
     * Loads a plugin bundle into this studio, enabling the `plugin_load`
     * tool. Supplied by the host because activating a plugin needs the
     * registries the host owns and a document to inject a script into.
     */
    readonly pluginLoader?: PluginLoader;
    /**
     * The dashboard the studio draws, enabling `widget_list` and
     * `widget_snapshot`. Without it the widget behavior is not registered and
     * its tools are not listed.
     */
    readonly widgets?: WidgetHost;
}

/** A running publication, and the handle to take it down. */
export interface Publication {
    readonly adapter: GraphAdapter;
    readonly behavior: GraphBehavior;
    /** The widget behavior, when a dashboard was handed over. */
    readonly widgets?: WidgetBehavior;
    /**
     * What the transport reports about its own connection.
     *
     * Cross-check it against the broker's own view when it matters: a second
     * connection to `/provider/<slot>` closing with code 1008 and "already
     * connected" proves the slot is held, and the broker's `provider_status`
     * tool reports the same from the outside.
     */
    isConnected(): boolean;
    /** Stops the server and releases the slot. */
    stop(): Promise<void>;
}

const DEFAULT_SLOT = "spikypanda";
const DEFAULT_TUNNEL = "ws://localhost:3000/provider";

/**
 * Publish a studio's graph into a broker slot.
 *
 * Takes the runner the editor is already driving, so the session exposed is the
 * one on screen. Nothing is created behind the user's back: if the runner has
 * no session yet, tools that need one say so rather than starting it.
 */
export async function publishToBroker(runner: GraphRunner, options: PublishOptions = {}): Promise<Publication> {
    const slot = options.slot ?? DEFAULT_SLOT;
    const tunnelUrl = options.tunnelUrl ?? DEFAULT_TUNNEL;
    const timeoutMs = options.connectTimeoutMs ?? 5000;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error("connectTimeoutMs must be a positive number");

    const adapter = new GraphAdapter(runner, { pluginLoader: options.pluginLoader, rasterizeSvg });
    const behavior = new GraphBehavior(adapter);

    // Both locales describe the same API. Selection is explicit for this
    // publication so a translated description never changes execution.
    const fallback = options.locale === "fr" ? "fr" : "en";
    const widgets = options.widgets ? new WidgetBehavior(new WidgetAdapter(options.widgets)) : undefined;
    const transport = new DirectTransport(`${tunnelUrl}/${slot}`);
    const builder = new McpServerBuilder()
        .withName(options.name ?? "spikypanda-studio")
        .withTransport(transport)
        .withGrammarResolver(() => `default:${fallback}`)
        .register(behavior);
    if (widgets) builder.register(widgets);
    const server = builder.build();

    let stopping = false;
    const unsubscribeError = server.onTransportError?.subscribe((error) => {
        console.warn(`[spk/mcp] broker slot "${slot}": ${error.message}`);
    });
    const unsubscribeClose = server.onDisconnected?.subscribe(() => {
        if (!stopping) console.warn(`[spk/mcp] broker slot "${slot}" disconnected; publish again after the broker is available`);
    });
    const stop = async (): Promise<void> => {
        stopping = true;
        unsubscribeError?.();
        unsubscribeClose?.();
        try {
            await server.stop();
        } finally {
            // Before the first open, the server has no active transport to
            // close. Release the connecting socket on timeout as well.
            transport.close();
        }
    };

    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
        await Promise.race([
            server.start(),
            new Promise<never>((_resolve, reject) => {
                timeout = setTimeout(() => reject(new Error(`broker slot "${slot}" did not open within ${timeoutMs} ms`)), timeoutMs);
            }),
        ]);
        if (!transport.isOpen) throw new Error(`broker slot "${slot}" closed before publication completed`);
    } catch (error) {
        await stop();
        throw error;
    } finally {
        if (timeout !== undefined) clearTimeout(timeout);
    }

    return {
        adapter,
        behavior,
        widgets,
        isConnected: () => transport.isOpen,
        stop,
    };
}
