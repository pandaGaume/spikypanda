import { ApplyTo, Channel, RuntimeGraphBuilder, RuntimeNode, Session } from "spikypanda-core";
import { Attitude } from "../../dev/plugins/geometry/src/nodes/attitude";
import { Transform } from "../../dev/plugins/geometry/src/nodes/transform";
import { NumberConstantNode } from "../../dev/plugins/logic/src/nodes/constant";
import { DcMotorDynamicNode } from "../../dev/plugins/physics/src/electric/motor-dc/dynamic.node";
import { EccentricityFaultNode } from "../../dev/plugins/physics/src/mechanical/fault/eccentricity.node";
import { RotorEccentricityFaultNode } from "../../dev/plugins/physics/src/mechanical/fault/rotor-eccentricity.node";

class ObservedMotor extends DcMotorDynamicNode {
    public get appliedTorque(): number {
        return this.getFault("tau");
    }
}

function montage(slot: string, feedback = false) {
    const attitude = new Attitude();
    const placement = new Transform();
    const motor = new ObservedMotor();
    motor.initialAngularVelocity = 100;
    const fault = new EccentricityFaultNode();
    fault.severity = 0.5;
    const builder = new RuntimeGraphBuilder<RuntimeNode, Channel>()
        .withMode("dynamic")
        .withNodes(attitude, placement, motor, fault)
        .withChannel(attitude, placement, "rotation", "rotation")
        .withChannel(placement, motor, "matrix", "parentWorld")
        .withChannel(fault, motor, "flux", slot);
    if (feedback) builder.withChannel(motor, fault, "angularVelocity", "rotorAngle");
    const session = new Session(builder.build());
    const motorFire = jest.spyOn(motor, "fire");
    return { session, motor, motorFire, fault, attitude, placement };
}

function runTicks(session: Session, first: number, count: number): void {
    for (let tick = first; tick < first + count; tick++) session.run(tick / 12200);
}

describe("optional fault inputs do not block the motor's transform stream", () => {
    test.each(["fault_0", "fault_1"])("an active D4 source on %s keeps the pose stream drained", (slot) => {
        const { session, motorFire } = montage(slot);
        expect(() => runTicks(session, 0, 20)).not.toThrow();
        expect(motorFire).toHaveBeenCalledTimes(20);
    });

    test.each(["fault_0", "fault_1"])("a disabled D4 source on %s does not overflow parentWorld or rotation", (slot) => {
        const { session, motorFire, fault } = montage(slot);
        fault.enabled = false;
        expect(() => runTicks(session, 0, 20)).not.toThrow();
        expect(motorFire).toHaveBeenCalledTimes(20);
    });

    test.each(["fault_0", "fault_1"])("a motor feedback path through D4 on %s starts without a seeded fault token", (slot) => {
        const { session, motorFire, fault } = montage(slot, true);
        expect(() => runTicks(session, 0, 20)).not.toThrow();
        expect(motorFire).toHaveBeenCalledTimes(20);
        expect(fault.flux_delta).not.toBe(0);
    });

    test("disabling and re-enabling D4 while running preserves the pose pipeline", () => {
        const { session, motorFire, fault } = montage("fault_1");
        runTicks(session, 0, 5);
        fault.enabled = false;
        expect(() => runTicks(session, 5, 5)).not.toThrow();
        fault.enabled = true;
        expect(() => runTicks(session, 10, 5)).not.toThrow();
        expect(motorFire).toHaveBeenCalledTimes(15);
    });

    test("legacy torque values still reach the model and become neutral when their source is disabled", () => {
        const attitude = new Attitude();
        const placement = new Transform();
        const motor = new ObservedMotor();
        const torque = new NumberConstantNode();
        torque.value = 0.25;
        const graph = new RuntimeGraphBuilder<RuntimeNode, Channel>()
            .withMode("dynamic")
            .withNodes(attitude, placement, motor, torque)
            .withChannel(attitude, placement, "rotation", "rotation")
            .withChannel(placement, motor, "matrix", "parentWorld")
            .withChannel(torque, motor, "value", "fault_1")
            .build();
        const session = new Session(graph);
        session.run(0);
        expect(motor.appliedTorque).toBe(0.25);

        torque.enabled = false;
        expect(() => runTicks(session, 1, 5)).not.toThrow();
        expect(motor.appliedTorque).toBe(0);

        torque.value = 0.5;
        torque.enabled = true;
        expect(() => runTicks(session, 6, 5)).not.toThrow();
        expect(motor.appliedTorque).toBe(0.5);
    });

    test("a torque token published once is not retained on subsequent ticks", () => {
        const attitude = new Attitude();
        const placement = new Transform();
        const motor = new ObservedMotor();
        const graph = new RuntimeGraphBuilder<RuntimeNode, Channel>()
            .withMode("dynamic")
            .withNodes(attitude, placement, motor)
            .withChannel(attitude, placement, "rotation", "rotation")
            .withChannel(placement, motor, "matrix", "parentWorld")
            .withInputPort(motor, "fault_1")
            .build();
        const session = new Session(graph);
        const input = graph.links.findIndex((link) => (link.toSlot ?? link.slot) === "fault_1");
        session.publish(input, 0.25);
        session.run(0);
        expect(motor.appliedTorque).toBe(0.25);

        for (let tick = 1; tick <= 5; tick++) {
            session.run(tick / 12200);
            expect(motor.appliedTorque).toBe(0);
        }
    });

    test("adding an ApplyTo relation to an existing session does not introduce a gating stream", () => {
        const attitude = new Attitude();
        const placement = new Transform();
        const motor = new ObservedMotor();
        const fault = new RotorEccentricityFaultNode();
        const graph = new RuntimeGraphBuilder<RuntimeNode, Channel>()
            .withMode("dynamic")
            .withNodes(attitude, placement, motor, fault)
            .withChannel(attitude, placement, "rotation", "rotation")
            .withChannel(placement, motor, "matrix", "parentWorld")
            .build();
        const session = new Session(graph);
        runTicks(session, 0, 5);
        const relation = new ApplyTo(fault, motor);
        try {
            expect(() => runTicks(session, 5, 10)).not.toThrow();
            expect(session.tickIndex).toBe(15);
        } finally {
            relation.dispose();
        }
    });
});
