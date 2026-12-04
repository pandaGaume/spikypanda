import { ApplyTo, Channel, RuntimeGraphBuilder, RuntimeNode, Session } from "spikypanda-core";
import type { IEnabled } from "spikypanda-core";
import { NumberConstantNode } from "../../dev/plugins/logic/src/nodes/constant";
import { DcMotorDynamicNode } from "../../dev/plugins/physics/src/electric/motor-dc/dynamic.node";
import { RotorImbalanceFaultNode } from "../../dev/plugins/physics/src/mechanical/fault/rotor-imbalance.node";
import { TurbinePayloadNode } from "../../dev/plugins/physics/src/mechanical/load/turbine-payload.node";

describe("fault activation during a running session", () => {
    test.each(["operator", "relation"] as const)("disabling and re-enabling the %s removes and restores the motor force", (toggle) => {
        const motor = new DcMotorDynamicNode();
        motor.initialAngularVelocity = 100;
        const fault = new RotorImbalanceFaultNode();
        const relation = new ApplyTo(fault, motor);
        const session = new Session(new RuntimeGraphBuilder().withMode("dynamic").withNodes(motor, fault).build());
        const expectedForce = motor.rotorMass * motor.comOffset * motor.initialAngularVelocity ** 2;
        const force = () => Math.hypot(motor.forceY, motor.forceZ);
        const target = toggle === "operator" ? fault : (relation as ApplyTo & IEnabled);

        session.run(0);
        expect(force()).toBeCloseTo(expectedForce, 12);

        target.enabled = false;
        session.run(1e-4);
        expect(force()).toBe(0);

        target.enabled = true;
        session.run(2e-4);
        expect(force()).toBeCloseTo(expectedForce, 12);
    });

    test.each(["imbalance", "turbine"] as const)("disabling and re-enabling the %s controls the composed turbine force", (toggle) => {
        const speed = new NumberConstantNode();
        speed.value = 100;
        const motor = new DcMotorDynamicNode();
        const turbine = new TurbinePayloadNode();
        turbine.payloadMass = 0.05;
        turbine.unbalanceRadius = 0.001;
        const imbalance = new RotorImbalanceFaultNode();
        new ApplyTo(imbalance, turbine);
        new ApplyTo(turbine, motor);
        const graph = new RuntimeGraphBuilder<RuntimeNode, Channel>()
            .withMode("dynamic")
            .withNodes(speed, turbine, motor, imbalance)
            .withChannel(speed, turbine, "value", "angularVelocity")
            .build();
        const session = new Session(graph);
        const expectedForce = turbine.payloadMass * turbine.unbalanceRadius * speed.value ** 2;
        const force = () => Math.hypot(motor.forceY, motor.forceZ);
        const target = toggle === "imbalance" ? imbalance : turbine;

        session.run(0);
        session.run(1e-4);
        expect(force()).toBeCloseTo(expectedForce, 12);

        target.enabled = false;
        session.run(2e-4);
        session.run(3e-4);
        expect(force()).toBe(0);

        target.enabled = true;
        session.run(4e-4);
        session.run(5e-4);
        expect(force()).toBeCloseTo(expectedForce, 12);
    });
});
