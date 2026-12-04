import { FaultableNode, RuntimeNode } from "spikypanda-core";
import type { IConnectionEndpoint, IFault, IFaultDescriptor, IValidatesConnections } from "spikypanda-core";
import { DcMotorDynamicNode } from "../../dev/plugins/physics/src/electric/motor-dc/dynamic.node";
import { PmsmMachineDqNode } from "../../dev/plugins/physics/src/electric/motor-pmsm/machine-dq.node";
import { BearingFaultNode } from "../../dev/plugins/physics/src/mechanical/bearing/fault.node";
import { EccentricityFaultNode } from "../../dev/plugins/physics/src/mechanical/fault/eccentricity.node";
import { FaultModulatorNode } from "../../dev/plugins/physics/src/mechanical/fault/modulator.node";
import { RotorEccentricityFaultNode } from "../../dev/plugins/physics/src/mechanical/fault/rotor-eccentricity.node";
import { RotorImbalanceFaultNode } from "../../dev/plugins/physics/src/mechanical/fault/rotor-imbalance.node";
import { RotorSagFaultNode } from "../../dev/plugins/physics/src/mechanical/fault/rotor-sag.node";
import { GearMeshNode } from "../../dev/plugins/physics/src/mechanical/gear/mesh.node";
import { ShaftUnbalanceNode } from "../../dev/plugins/physics/src/mechanical/shaft/unbalance.node";

const endpoint = (node: unknown, slot: string, type = "any"): IConnectionEndpoint => ({ node, slot, type });

describe("model-owned fault connection diagnostics", () => {
    test.each(["fault_0", "fault_1", "fault_12"])("legacy D4 flux warns on DC input %s and recommends the existing cause node", (slot) => {
        const motor: IValidatesConnections = new DcMotorDynamicNode();
        const warning = motor.validateInputConnection!(endpoint(new EccentricityFaultNode(), "flux"), slot);
        expect(warning).toContain('"flux"');
        expect(warning).toContain("not supported");
        expect(warning).toContain("Rotor Eccentricity (static cause)");
        expect(warning).toContain(slot);
    });

    test("the PMSM model accepts the same legacy flux descriptor", () => {
        const motor = new PmsmMachineDqNode();
        expect(motor.validateInputConnection(endpoint(new EccentricityFaultNode(), "flux"), "fault_1")).toBeUndefined();
    });

    test.each([
        ["modulator", () => new FaultModulatorNode()],
        ["bearing", () => new BearingFaultNode()],
        ["shaft", () => new ShaftUnbalanceNode()],
        ["gear", () => new GearMeshNode()],
    ] as const)("known %s scalar fault output preserves its torque compatibility", (_name, make) => {
        const source = make();
        expect(source.faultOutputTargets.outputSignal).toEqual(["tau"]);
        expect(new DcMotorDynamicNode().validateInputConnection(endpoint(source, "outputSignal", "float"), "fault_1")).toBeUndefined();
        expect(new PmsmMachineDqNode().validateInputConnection(endpoint(source, "outputSignal", "float"), "fault_1")).toBeUndefined();
    });

    test.each([
        ["eccentricity", () => new RotorEccentricityFaultNode()],
        ["imbalance", () => new RotorImbalanceFaultNode()],
        ["sag", () => new RotorSagFaultNode()],
    ] as const)("supported structural %s cause does not produce a warning", (_name, make) => {
        const source = make();
        expect(new DcMotorDynamicNode().validateInputConnection(endpoint(source, "applyTo", "fault"), "fault_1")).toBeUndefined();
    });

    test("descriptor diagnostics follow the target filter and report only rejected targets", () => {
        class TorqueOnly extends FaultableNode {
            protected override acceptFault(fault: IFaultDescriptor): boolean {
                return fault.target === "tau";
            }
        }
        const source = { faultOutputTargets: { combined: ["tau", "flux", "flux"] } };
        const warning = new TorqueOnly().validateInputConnection(endpoint(source, "combined"), "fault_3");
        expect(warning).toBe('Fault target "flux" from output "combined" is not supported on input "fault_3".');
    });

    test("operator diagnostics follow acceptsFault without executing the operator", () => {
        class SelectiveModel extends FaultableNode {
            protected override acceptsFault(fault: IFault): boolean {
                return fault.faultType === "allowed";
            }
        }
        const applyTo = jest.fn();
        const target = new SelectiveModel();
        expect(target.validateInputConnection(endpoint({ faultType: "allowed", applyTo }, "applyTo", "fault"), "fault_0")).toBeUndefined();
        expect(target.validateInputConnection(endpoint({ faultType: "blocked", applyTo }, "applyTo", "fault"), "fault_0")).toContain('"blocked"');
        expect(applyTo).not.toHaveBeenCalled();
    });

    test("unknown producers and unrelated input slots are left to their own contracts", () => {
        const motor = new DcMotorDynamicNode();
        expect(motor.validateInputConnection(endpoint(new RuntimeNode(), "output", "float"), "fault_0")).toBeUndefined();
        for (const slot of ["armatureVoltage", "_enable", "fault_invalid", "fault_-1"]) {
            expect(motor.validateInputConnection(endpoint(new EccentricityFaultNode(), "flux"), slot)).toBeUndefined();
        }
        expect(motor.validateInputConnection(endpoint(new EccentricityFaultNode(), "unknown"), "fault_0")).toBeUndefined();
    });

    test("connection validation changes neither serialized model nor producer state", () => {
        const motor = new DcMotorDynamicNode();
        const source = new EccentricityFaultNode();
        const before = [motor.serialize(), source.serialize()];
        motor.validateInputConnection(endpoint(source, "flux"), "fault_1");
        expect([motor.serialize(), source.serialize()]).toEqual(before);
    });
});
