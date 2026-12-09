"""Numerical integration of the RS-385 pitch sweep: what ran, and what it does to the 1x acceleration.

The solver was not logged during the run. It is reconstructed here from the
measured graph (no solver item wired) and from the source at commit e74179f:
  - DC motor (current, speed): registry default, Cash-Karp RK4(5), tolerance
    1e-6, inputs held over the 80 us session step;
  - housing (position, velocity, per axis): integrated inside its own node by
    implicit Euler, force held over the step, substep 1 / (20 wn).

The housing scheme is linear, so its response to a 1x force is computed
exactly (transfer function of the discrete scheme) and compared with the
ratio acceleration 1x / force 1x measured in the raw series.

Output: data/pitch-sweep/derived/integration-rev-c.json
"""
import json
import math
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
DERIVED = ROOT / "data" / "pitch-sweep" / "derived"
DT = 8e-5

graph = json.loads((ROOT / "graphs" / "rs385-pitch-sweep.spikypanda").read_text(encoding="utf-8"))
nodes = {n["id"]: n for n in graph["model"]["nodes"]}
scene, housing = nodes["node_2"]["data"], nodes["node_11"]["data"]
solver_nodes = [i for i, n in nodes.items() if "solver" in n["typeId"].lower()]
assert not solver_nodes and not scene["_solverItemIds"], "a solver is wired: the default does not apply"

M, FN, ZETA = housing["_massY"], housing["_naturalFrequencyY"], housing["_dampingRatioY"]
WN = 2 * math.pi * FN
K, C = M * WN * WN, 2 * ZETA * math.sqrt(M * M * WN * WN)
HMAX = max(5e-6, 1 / (20 * WN))


def euler_matrices(h):
    den = M + h * C + h * h * K
    return np.array([[1 - h * h * K / den, h * M / den], [-h * K / den, M / den]]), np.array([h * h / den, h / den])


def scheme_gain(f, hmax=HMAX, dt=DT):
    """|acceleration / force| at f for the node's scheme, force held over dt."""
    a, b, t, n = np.eye(2), np.zeros(2), 0.0, 0
    while t < dt - 1e-18:
        h = min(hmax, dt - t)
        ah, bh = euler_matrices(h)
        a, b, t, n = ah @ a, ah @ b + bh, t + h, n + 1
    z = np.exp(2j * math.pi * f * dt)
    x = np.linalg.solve(z * np.eye(2) - a, b) * z
    return abs((1 - C * x[1] - K * x[0]) / M), n


def exact_gain(f):
    w = 2 * math.pi * f
    return abs(w * w / (K - M * w * w + 1j * C * w))


s = np.log(np.linalg.eigvals(euler_matrices(HMAX)[0]).astype(complex))[0] / HMAX
rows = []
for r in json.loads((DERIVED / "indicators-rev-b.json").read_text(encoding="utf-8"))["rows"]:
    f = r["omega_mean_rad_s"] / (2 * math.pi)
    g, n = scheme_gain(f)
    rows.append({"pitch_deg": r["pitch_deg"], "f1_hz": f, "measured_gain": r["aY_1x"] / r["forceY_1x"], "scheme_gain": g, "exact_gain": exact_gain(f)})
out = {
    "source": "reconstructed from the graph and the source at e74179f; not logged during the run",
    "session_step_s": DT,
    "motor": {"scheme": "Cash-Karp RK4(5), adaptive", "tolerance": 1e-6, "max_step_s": 1e-2, "min_step_s": 1e-9, "selected_by": "registry default"},
    "housing": {"scheme": "implicit Euler, force held", "substep_s": HMAX, "substeps_per_step": n, "effective_fn_hz": abs(s) / (2 * math.pi), "effective_zeta": -s.real / abs(s), "nominal_zeta": ZETA},
    "rows": rows,
    "measured_vs_scheme_max_rel": max(abs(r["measured_gain"] / r["scheme_gain"] - 1) for r in rows),
    "scheme_vs_exact_rel": [r["scheme_gain"] / r["exact_gain"] - 1 for r in rows],
}
(DERIVED / "integration-rev-c.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
print(json.dumps(out, indent=1))
