import { ApplyTo, Cartesian3, Channel, RK4AdaptiveSolver, RuntimeGraphBuilder, RuntimeNode, Session } from "spikypanda-core";
import type { ISession } from "spikypanda-core";
import { NumberConstantNode } from "../../dev/plugins/logic/src/nodes/constant";
import { DcMotorDynamicNode } from "../../dev/plugins/physics/src/electric/motor-dc/dynamic.node";
import { RotorImbalanceFaultNode } from "../../dev/plugins/physics/src/mechanical/fault/rotor-imbalance.node";
import { TurbinePayloadNode } from "../../dev/plugins/physics/src/mechanical/load/turbine-payload.node";
import { createEarthSceneItem } from "../../dev/plugins/physics/src/scene/presets";

class ObservedMotor extends DcMotorDynamicNode {
    public gravityRefreshes = 0;
    public get projectedGravity() { return this._bodyGravity; }
    protected override _updateGravityCoupling(session: ISession): boolean {
        const refreshed = super._updateGravityCoupling(session);
        if (refreshed) this.gravityRefreshes++;
        return refreshed;
    }
}

class ObservedTurbine extends TurbinePayloadNode {
    public gravityRefreshes = 0;
    public get projectedGravity() { return this._bodyGravity; }
    protected override _updateGravityCoupling(session: ISession): boolean {
        const refreshed = super._updateGravityCoupling(session);
        if (refreshed) this.gravityRefreshes++;
        return refreshed;
    }
}

function acRms(values: number[]): number {
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}

describe("live scene gravity at a constant attitude", () => {
    test.each(["replace", "mutate"] as const)("Earth -> zero -> Earth updates the drive when gravity vectors %s", (edit) => {
        const scene = createEarthSceneItem();
        const voltage = new NumberConstantNode();
        voltage.value = 7.7;
        const motor = new ObservedMotor();
        motor.armatureResistance = 1.22;
        motor.armatureInductance = 0.001;
        motor.torqueConstant = 0.00822;
        motor.backEmfConstant = 0.00822;
        motor.rotorInertia = 6e-7;
        motor.viscousFriction = 1.03e-6;
        motor.initialAngularVelocity = 765;
        motor.initialArmatureCurrent = 1.16;
        const turbine = new ObservedTurbine();
        turbine.unbalanceRadius = 0.001;
        const imbalance = new RotorImbalanceFaultNode();
        imbalance.gravityCoupling = true;
        const imbalanceRelation = new ApplyTo(imbalance, turbine);
        const loadRelation = new ApplyTo(turbine, motor);
        const graph = new RuntimeGraphBuilder<RuntimeNode, Channel>()
            .withMode("dynamic")
            .withNodes(voltage, motor, turbine, imbalance)
            .withChannel(voltage, motor, "value", "armatureVoltage")
            .withChannel(motor, turbine, "angularVelocity", "angularVelocity")
            .build();
        const session = new Session(graph);
        session.sceneStateView = scene.buildStateView({
            resolveNumberSource: () => null,
            resolveCartesian3Source: () => null,
            resolveQuaternionSource: () => null,
            resolveAtmosphere: () => null,
            aggregateEffectiveHz: () => 12200,
        });
        const solver = new RK4AdaptiveSolver({ tolerance: 1e-8, maxStep: 1 / 12200 });
        solver.initialize([motor], 0);
        session.attachSolver(solver);
        let tick = 0;
        function segment() {
            const currents: number[] = [];
            const torques: number[] = [];
            for (let i = 0; i < 6000; i++) {
                session.run(tick++ / 12200);
                if (i >= 6000 - 2048) {
                    currents.push(motor.armatureCurrent);
                    torques.push(imbalance.gravityTorque);
                }
            }
            return { currentAc: acRms(currents), torqueAc: acRms(torques) };
        }
        function setGravity(z: number) {
            if (edit === "replace") scene.gravity = new Cartesian3(0, 0, z);
            else scene.gravity.z = z;
        }

        try {
            const earth = segment();
            const motorGravity = motor.projectedGravity;
            const turbineGravity = turbine.projectedGravity;
            expect(motorGravity).toMatchObject({ x: 0, y: 0, z: -9.81 });
            expect(turbineGravity).toMatchObject({ x: 0, y: 0, z: -9.81 });
            expect(earth.torqueAc).toBeGreaterThan(1e-5);
            expect(earth.currentAc).toBeGreaterThan(1e-4);
            expect(motor.gravityRefreshes).toBe(1);
            expect(turbine.gravityRefreshes).toBe(1);

            setGravity(0);
            const zero = segment();
            expect(motor.projectedGravity).toBe(motorGravity);
            expect(turbine.projectedGravity).toBe(turbineGravity);
            expect(motor.projectedGravity).toMatchObject({ x: 0, y: 0, z: 0 });
            expect(turbine.projectedGravity).toMatchObject({ x: 0, y: 0, z: 0 });
            expect(zero.torqueAc).toBe(0);
            expect(zero.currentAc).toBeLessThan(1e-8);
            expect(motor.gravityRefreshes).toBe(2);
            expect(turbine.gravityRefreshes).toBe(2);

            setGravity(-9.81);
            const restored = segment();
            expect(motor.projectedGravity).toBe(motorGravity);
            expect(turbine.projectedGravity).toBe(turbineGravity);
            expect(motor.projectedGravity).toMatchObject({ x: 0, y: 0, z: -9.81 });
            expect(turbine.projectedGravity).toMatchObject({ x: 0, y: 0, z: -9.81 });
            expect(restored.torqueAc).toBeGreaterThan(1e-5);
            expect(restored.currentAc).toBeGreaterThan(1e-4);
            expect(motor.gravityRefreshes).toBe(3);
            expect(turbine.gravityRefreshes).toBe(3);

            scene.gravity = new Cartesian3(0, 0, -9.81);
            session.run(tick++ / 12200);
            expect(motor.gravityRefreshes).toBe(3);
            expect(turbine.gravityRefreshes).toBe(3);
        } finally {
            imbalanceRelation.dispose();
            loadRelation.dispose();
        }
    });
});
