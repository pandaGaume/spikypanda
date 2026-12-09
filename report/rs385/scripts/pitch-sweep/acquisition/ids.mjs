import { open } from "./session.mjs";
export async function resolve(call) {
  const g = await call("graph_describe");
  const one = (re) => { const m = g.nodes.filter((n) => re.test(n.typeId)); if (m.length !== 1) throw new Error(`${re}: ${m.length} nodes`); return m[0].id; };
  const byLabel = (l) => g.nodes.find((n) => n.label === l)?.id;
  return {
    attitude: one(/attitude/i), motor: one(/Motor\.DC:dynamic/), imu: one(/:imu$/i), sensor: one(/current.?sensor/i), turbine: one(/turbine/i),
    housing: one(/housing/i), imbalance: one(/rotor-imbalance/), eccentricity: one(/rotor-eccentricity/), sag: one(/rotor-sag/), slider: byLabel("Number Slider"),
  };
}
if (process.argv[1].endsWith("ids.mjs")) {
  const call = await open(process.argv[2] ?? "spikypanda-build");
  const ids = await resolve(call); console.log(JSON.stringify(ids));
  for (const [k, id] of Object.entries(ids)) { const d = await call("node_describe", { nodeId: id }); console.log(k, id, d.typeId, (d.properties ?? []).filter((p) => ["yaw", "pitch", "roll", "bearingRadialStiffness", "severity", "gravityCoupling", "value", "umpStiffness"].includes(p.key)).map((p) => p.key + "=" + p.value).join(" ")); }
}
