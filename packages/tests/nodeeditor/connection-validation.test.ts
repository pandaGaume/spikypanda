import type { IConnectionEndpoint, IPortDescriptor } from "spikypanda-core";
import { validateConnection } from "../../dev/nodeeditor/src/connection-validation";
import type { NodeUI } from "../../dev/nodeeditor/src/node-ui";
import type { Port } from "../../dev/nodeeditor/src/port";
import type { PortDirection, PortType } from "../../dev/nodeeditor/src/types";
import { DcMotorDynamicNode } from "../../dev/plugins/physics/src/electric/motor-dc/dynamic.node";
import { PmsmMachineDqNode } from "../../dev/plugins/physics/src/electric/motor-pmsm/machine-dq.node";
import { EccentricityFaultNode } from "../../dev/plugins/physics/src/mechanical/fault/eccentricity.node";

function node(data?: unknown): NodeUI {
    return { item: { data } } as unknown as NodeUI;
}

function port(name: string, type: PortType, direction: PortDirection): Port {
    return { name, type, direction } as Port;
}

function declared(slot: string, unit: IPortDescriptor["unit"]): IPortDescriptor {
    return { slot, optional: true, type: "float", unit };
}

const output = port("out", "float", "output");
const input = port("in", "float", "input");
const volts = { quantity: "Voltage", unit: "volt" };
const millivolts = { quantity: "Voltage", unit: "mvolt" };
const amps = { quantity: "Current", unit: "amp" };

describe("validateConnection", () => {
    test("matching types and missing model declarations stay compatible", () => {
        expect(validateConnection(node(), node(), output, input)).toEqual([]);
        expect(validateConnection(node(null), node(4), output, input)).toEqual([]);
    });

    test.each([null, {}, "broken", [null, undefined, false, 7, "broken", {}, { slot: null }]])("malformed port declarations remain unknown without crashing: %p", (ports) => {
        expect(validateConnection(node({ outputPorts: ports }), node({ inputPorts: ports }), output, input)).toEqual([]);
        expect(validateConnection(node({ controlOutputPorts: ports }), node({ controlInputPorts: ports }), output, input)).toEqual([]);
    });

    test("unreadable declarations do not prevent the model hooks from running", () => {
        const source = {
            get outputPorts() {
                throw new Error("Unavailable declarations");
            },
        };
        const target = { validateInputConnection: jest.fn(() => "Input contract mismatch.") };
        expect(validateConnection(node(source), node(target), output, input)).toEqual(["Input contract mismatch."]);
        expect(target.validateInputConnection).toHaveBeenCalledTimes(1);
    });

    test("malformed entries do not hide valid unit declarations in the same list", () => {
        expect(validateConnection(node({ outputPorts: [null, declared("out", volts)] }), node({ inputPorts: [undefined, declared("in", amps)] }), output, input)).toEqual([
            "Incompatible physical quantities: Voltage -> Current.",
        ]);
    });

    test.each<[PortDirection, PortDirection]>([
        ["input", "input"],
        ["output", "output"],
        ["input", "output"],
    ])("reports an invalid %s -> %s direction", (from, to) => {
        expect(validateConnection(node(), node(), port("a", "float", from), port("b", "float", to))).toEqual(["A connection must run from an output port to an input port."]);
    });

    test("reports incompatible concrete types", () => {
        expect(validateConnection(node(), node(), output, port("vector", "vec3", "input"))).toEqual(["Incompatible port types: float -> vec3."]);
    });

    test("any is not evidence of an incompatible data payload", () => {
        expect(validateConnection(node({}), node({}), port("out", "any", "output"), input)).toEqual([]);
        expect(validateConnection(node({}), node({}), output, port("in", "any", "input"))).toEqual([]);
    });

    test("binding relation types keep the existing strict compatibility rule", () => {
        expect(validateConnection(node(), node(), port("scene", "scene", "output"), port("in", "any", "input"))).toEqual(["Incompatible port types: scene -> any."]);
    });

    test("calls both model hooks with their owning model and opposite endpoint", () => {
        const source = {
            validateOutputConnection: jest.fn(function (this: unknown, endpoint: IConnectionEndpoint, slot: string | number) {
                expect(this).toBe(source);
                expect(endpoint).toEqual({ node: target, slot: "in", type: "float" });
                expect(slot).toBe("out");
                return "Output contract mismatch.";
            }),
        };
        const target = {
            validateInputConnection: jest.fn(function (this: unknown, endpoint: IConnectionEndpoint, slot: string | number) {
                expect(this).toBe(target);
                expect(endpoint).toEqual({ node: source, slot: "out", type: "float" });
                expect(slot).toBe("in");
                return "Input contract mismatch.";
            }),
        };
        expect(validateConnection(node(source), node(target), output, input)).toEqual(["Output contract mismatch.", "Input contract mismatch."]);
        expect(source.validateOutputConnection).toHaveBeenCalledTimes(1);
        expect(target.validateInputConnection).toHaveBeenCalledTimes(1);
    });

    test("model hooks can validate any payloads without editor knowledge of the domain", () => {
        const target = { validateInputConnection: (source: IConnectionEndpoint) => (source.node === incompatible ? "Unsupported descriptor target." : undefined) };
        const incompatible = {};
        const anyOutput = port("descriptor", "any", "output");
        const anyInput = port("bank_2", "any", "input");
        expect(validateConnection(node(incompatible), node(target), anyOutput, anyInput)).toEqual(["Unsupported descriptor target."]);
        expect(validateConnection(node({}), node(target), anyOutput, anyInput)).toEqual([]);
    });

    test("a failing hook produces a diagnostic and does not prevent the other hook", () => {
        const source = {
            validateOutputConnection: () => {
                throw new Error("Unavailable metadata");
            },
        };
        const target = { validateInputConnection: jest.fn(() => "Input contract mismatch.") };
        expect(validateConnection(node(source), node(target), output, input)).toEqual(["Unable to validate output connection: Unavailable metadata", "Input contract mismatch."]);
        expect(target.validateInputConnection).toHaveBeenCalledTimes(1);
    });

    test("input hook failures and duplicate or empty diagnostics are safe", () => {
        expect(
            validateConnection(
                node({ validateOutputConnection: () => "" }),
                node({
                    validateInputConnection: () => {
                        throw "Missing contract";
                    },
                }),
                output,
                input
            )
        ).toEqual(["Unable to validate input connection: Missing contract"]);
        expect(validateConnection(node({ validateOutputConnection: () => "Mismatch." }), node({ validateInputConnection: () => "Mismatch." }), output, input)).toEqual([
            "Mismatch.",
        ]);
    });

    test("reports different known physical quantities", () => {
        expect(validateConnection(node({ outputPorts: [declared("out", volts)] }), node({ inputPorts: [declared("in", amps)] }), output, input)).toEqual([
            "Incompatible physical quantities: Voltage -> Current.",
        ]);
    });

    test("warns that a direct cable does not convert between declared units", () => {
        expect(validateConnection(node({ outputPorts: [declared("out", millivolts)] }), node({ inputPorts: [declared("in", volts)] }), output, input)).toEqual([
            "Units differ: Voltage.mvolt -> Voltage.volt; this connection does not convert values.",
        ]);
    });

    test("matching units, including a converter's correctly declared output, produce no warning", () => {
        expect(
            validateConnection(
                node({ inputPorts: [declared("convert", millivolts)], outputPorts: [declared("out", volts)] }),
                node({ inputPorts: [declared("in", volts)] }),
                output,
                input
            )
        ).toEqual([]);
    });

    test.each([
        undefined,
        { quantity: "Voltage" },
        { quantity: "Voltage", unit: "unknown" },
        { quantity: "CustomQuantity", unit: "custom" },
        { quantity: "__proto__", unit: "custom" },
        { quantity: "Voltage", unit: "__proto__" },
    ])("incomplete or unknown units are not evidence of incompatibility: %p", (unit) => {
        expect(validateConnection(node({ outputPorts: [declared("out", unit)] }), node({ inputPorts: [declared("in", amps)] }), output, input)).toEqual([]);
        expect(validateConnection(node({ outputPorts: [declared("out", volts)] }), node({}), output, input)).toEqual([]);
    });

    test("unit declarations follow grown variadic ports on both sides", () => {
        expect(
            validateConnection(
                node({ outputPorts: [declared("out_0", volts)] }),
                node({ inputPorts: [declared("in_0", amps)] }),
                port("out_3", "float", "output"),
                port("in_2", "float", "input")
            )
        ).toEqual(["Incompatible physical quantities: Voltage -> Current."]);
    });

    test("an exact variadic slot declaration takes precedence over its family", () => {
        const source = { outputPorts: [declared("out_0", volts), declared("out_3", amps)] };
        expect(validateConnection(node(source), node({ inputPorts: [declared("in_0", amps)] }), port("out_3", "float", "output"), port("in_2", "float", "input"))).toEqual([]);
    });

    test("control ports use their own declarations and reach the generic hooks", () => {
        const source = { controlOutputPorts: [declared("_out", volts)] };
        const target = { controlInputPorts: [declared("_in", amps)], validateInputConnection: jest.fn(() => undefined) };
        expect(validateConnection(node(source), node(target), port("_out", "float", "output"), port("_in", "float", "input"))).toEqual([
            "Incompatible physical quantities: Voltage -> Current.",
        ]);
        expect(target.validateInputConnection).toHaveBeenCalledWith({ node: source, slot: "_out", type: "float" }, "_in");
        expect(validateConnection(node({}), node({}), port("_enabled", "boolean", "output"), port("_enable", "boolean", "input"))).toEqual([]);
    });

    test("real DC angular velocity cannot supply the angle required by the D4 fault despite both ports being floats", () => {
        expect(
            validateConnection(node(new DcMotorDynamicNode()), node(new EccentricityFaultNode()), port("angularVelocity", "float", "output"), port("rotorAngle", "float", "input"))
        ).toEqual(["Incompatible physical quantities: AngularVelocity -> Angle."]);
    });

    test("real D4 flux descriptors report the DC model's incompatibility on a grown fault input", () => {
        const warnings = validateConnection(node(new EccentricityFaultNode()), node(new DcMotorDynamicNode()), port("flux", "any", "output"), port("fault_1", "any", "input"));
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain('Fault target "flux"');
        expect(warnings[0]).toContain('use "Rotor Eccentricity (static cause)"');
    });

    test("real D4 flux descriptors remain compatible with the PMSM model", () => {
        expect(validateConnection(node(new EccentricityFaultNode()), node(new PmsmMachineDqNode()), port("flux", "any", "output"), port("fault_1", "any", "input"))).toEqual([]);
    });
});
