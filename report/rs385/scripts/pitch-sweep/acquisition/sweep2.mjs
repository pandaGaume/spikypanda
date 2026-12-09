import { mkdirSync, writeFileSync } from "node:fs";
import { open } from "./session.mjs";
import { resolve } from "./ids.mjs";
const call = await open("spikypanda-build");
const id = await resolve(call);
const before = await call("node_describe", { nodeId: id.attitude });
const keep = Object.fromEntries(before.properties.filter((p) => ["yaw", "pitch", "roll"].includes(p.key)).map((p) => [p.key, p.value]));
const signals = [
  [id.sensor, "measuredCurrent"], [id.imu, "measuredAccelerationX"], [id.imu, "measuredAccelerationY"], [id.imu, "measuredAccelerationZ"],
  [id.motor, "angularVelocity"], [id.turbine, "loadTorque"], [id.motor, "forceY"], [id.motor, "forceZ"], [id.motor, "armatureCurrent"],
  [id.sag, "eccentricityY"], [id.sag, "eccentricityZ"], [id.imbalance, "gravityTorque"], [id.motor, "fluxModulation"],
].map(([nodeId, property]) => ({ nodeId, property }));
mkdirSync("sweep2", { recursive: true });
await call("sim_reset");
for (const pitch of [0, 15, 30, 45, 60, 75, 90]) {
  const t0 = Date.now();
  const r = await call("sweep_run", { cells: [{ label: `pitch ${pitch}`, nodes: [{ nodeId: id.attitude, properties: { yaw: 0, roll: 0, pitch } }] }], signals, dt: 8e-5, settleSteps: 5000, captureSteps: 5000 });
  // Rename signal node ids to the old ones so analyze.py reads it unchanged.
  const old = { [id.sensor]: "node_14", [id.imu]: "node_12", [id.motor]: "node_6", [id.turbine]: "node_7", [id.sag]: "node_38", [id.imbalance]: "node_8" };
  for (const s of r.results[0].signals) s.nodeId = old[s.nodeId];
  writeFileSync(`sweep2/pitch_${pitch}.json`, JSON.stringify(r));
  const small = (await call("widget_list")).tiles.filter((t) => t.width < 400);
  if (small.length) throw new Error(`tiles too small at pitch ${pitch}: ${small.map((t) => `${t.width}x${t.height}`).join(" ")}`);
  const snap = await call("widget_snapshot", { scale: 2 }, true);
  if (snap.isError) throw new Error(snap.content[0].text);
  const summary = JSON.parse(snap.content[0].text);
  const images = snap.content.filter((c) => c.type === "image");
  const dir = `widgets-pitch/${pitch}`; mkdirSync(dir, { recursive: true });
  for (const s of summary.snapshots) writeFileSync(`${dir}/${s.label.replace(/[^a-z0-9]+/gi, "-").replace(/-+$/, "").toLowerCase()}.png`, Buffer.from(images[s.image].data, "base64"));
  console.log(`pitch ${pitch}: ${((Date.now() - t0) / 1000).toFixed(1)} s, ${summary.snapshots.length} images (${[...new Set(summary.snapshots.map((s) => s.method))]}), failed ${summary.failed.length}`);
}
await call("sim_reset");
await call("node_set_properties", { nodeId: id.attitude, properties: keep });
console.log("restored", JSON.stringify(keep));
