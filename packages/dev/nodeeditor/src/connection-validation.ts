import { quantityUnits } from "spikypanda-core";
import type { IConnectionEndpoint, IDeclaresControlPorts, IDeclaresPorts, IPortDescriptor, IValidatesConnections } from "spikypanda-core";
import type { NodeUI } from "./node-ui";
import type { Port } from "./port";
import { arePortTypesCompatible } from "./types";

type PortDeclarations = Partial<IDeclaresPorts & IDeclaresControlPorts>;

function portArray(value: unknown): ReadonlyArray<IPortDescriptor> {
    if (!Array.isArray(value)) return [];
    return value.filter((port): port is IPortDescriptor => port !== null && typeof port === "object" && (typeof port.slot === "string" || typeof port.slot === "number"));
}

function declaredPort(node: unknown, direction: "input" | "output", slot: string | number): IPortDescriptor | undefined {
    try {
        const declarations = node as PortDeclarations | null | undefined;
        const ports =
            direction === "input"
                ? [...portArray(declarations?.inputPorts), ...portArray(declarations?.controlInputPorts)]
                : [...portArray(declarations?.outputPorts), ...portArray(declarations?.controlOutputPorts)];
        const exact = ports.find((port) => port.slot === slot);
        if (exact) return exact;
        const family = String(slot).replace(/_?\d+$/, "");
        return ports.find((port) => typeof port.slot === "string" && port.slot.replace(/_?\d+$/, "") === family);
    } catch {
        // Unreadable declarations cannot establish an incompatibility.
        return undefined;
    }
}

function knownUnit(tag: IPortDescriptor["unit"]) {
    if (typeof tag?.quantity !== "string" || typeof tag.unit !== "string") return undefined;
    const units = quantityUnits(tag.quantity);
    return units && Object.prototype.hasOwnProperty.call(units, tag.unit) ? units[tag.unit] : undefined;
}

function unitWarning(source: IPortDescriptor | undefined, target: IPortDescriptor | undefined): string | undefined {
    try {
        const from = source?.unit;
        const to = target?.unit;
        const fromUnit = knownUnit(from);
        const toUnit = knownUnit(to);
        if (!from || !to || !fromUnit || !toUnit) return undefined;
        if (from.quantity !== to.quantity) {
            return `Incompatible physical quantities: ${from.quantity} -> ${to.quantity}.`;
        }
        if (fromUnit !== toUnit) {
            return `Units differ: ${from.quantity}.${from.unit} -> ${to.quantity}.${to.unit}; this connection does not convert values.`;
        }
        return undefined;
    } catch {
        return undefined;
    }
}

function hookWarning(node: unknown, direction: "input" | "output", endpoint: IConnectionEndpoint, slot: string | number): string | undefined {
    try {
        const validator = node as IValidatesConnections | null | undefined;
        const validate = direction === "input" ? validator?.validateInputConnection : validator?.validateOutputConnection;
        if (typeof validate !== "function") return undefined;
        const message = validate.call(node, endpoint, slot);
        return typeof message === "string" && message.trim() ? message : undefined;
    } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        return `Unable to validate ${direction} connection: ${detail}`;
    }
}

/**
 * Diagnose a connection without changing its nodes, ports, or editor state.
 * Domain-specific compatibility belongs to the endpoint models' optional hooks.
 * Missing declarations remain unknown rather than being treated as incompatible.
 */
export function validateConnection(fromNode: NodeUI, toNode: NodeUI, from: Port, to: Port): ReadonlyArray<string> {
    if (from.direction !== "output" || to.direction !== "input") {
        return ["A connection must run from an output port to an input port."];
    }

    const warnings: string[] = [];
    if (from.type && to.type && !arePortTypesCompatible(from.type, to.type)) {
        warnings.push(`Incompatible port types: ${from.type} -> ${to.type}.`);
    }

    const source = fromNode.item?.data;
    const target = toNode.item?.data;
    const units = unitWarning(declaredPort(source, "output", from.name), declaredPort(target, "input", to.name));
    if (units) warnings.push(units);

    const output = hookWarning(source, "output", { node: target, slot: to.name, type: to.type }, from.name);
    if (output) warnings.push(output);
    const input = hookWarning(target, "input", { node: source, slot: from.name, type: from.type }, to.name);
    if (input) warnings.push(input);
    return [...new Set(warnings)];
}
