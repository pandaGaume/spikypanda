"""RS-385 pitch sweep: indicators, checks and uncertainty from the raw series.

Input  (immutable): data/pitch-sweep/raw/pitch_<deg>.json, written by
                    acquisition/sweep2.mjs through the Studio MCP (sweep_run).
Output (derived):   data/pitch-sweep/derived/indicators-rev-b.json
                    data/pitch-sweep/derived/checks-rev-b.json

Run from report/rs385:  python -I scripts/pitch-sweep/analyze.py

Method (revision B):
- f1 = mean(angular velocity) / 2 pi, per angle.
- Tone amplitudes at f1 and 2 f1 by linear least squares on
  [1, cos, sin at f1, cos, sin at 2 f1] over the whole capture (5000 samples).
  Revision A used a single-bin DFT of the mean-removed signal; both are given.
- Means are taken over the whole capture and, as a check, over the largest
  whole number of rotations.
- Type A dispersion: the capture is cut into 5 consecutive blocks of 1000
  samples (about 9.7 rotations each); the standard deviation of the block
  estimates over sqrt(5) is reported as u_A. The blocks are not independent
  repetitions of the experiment (one deterministic run, seeded noise), so u_A
  measures the stationarity of the capture, not repeatability.
- Type B for the current: sensor resolution 0.005 A (rectangular,
  u = 0.005 / sqrt(12)) and white noise 0.01 A (contribution to a tone
  amplitude from N samples: sigma * sqrt(2 / N)).
"""
import hashlib
import json
import math
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "pitch-sweep" / "raw"
OUT = ROOT / "data" / "pitch-sweep" / "derived"
PITCHES = [0, 15, 30, 45, 60, 75, 90]
G = 9.81
ROTOR_MASS = 0.013          # kg, DC Motor node, _rotorMass
PAYLOAD_MASS = 0.05         # kg, Turbine Payload node, _payloadMass
BEARING_K = 2000.0          # N/m, DC Motor node, _bearingRadialStiffness
UMP_K = 4000.0              # N/m, DC Motor node, _umpRadialStiffness
CURRENT_RESOLUTION = 0.005  # A, Current Sensor node, _resolution
CURRENT_NOISE = 0.01        # A, Current Sensor node, _noiseStdDev
BLOCKS = 5

SIGNALS = {
    "current": ("node_14", "measuredCurrent"),
    "armature": ("node_6", "armatureCurrent"),
    "omega": ("node_6", "angularVelocity"),
    "load": ("node_7", "loadTorque"),
    "flux": ("node_6", "fluxModulation"),
    "forceY": ("node_6", "forceY"),
    "forceZ": ("node_6", "forceZ"),
    "sagY": ("node_38", "eccentricityY"),
    "sagZ": ("node_38", "eccentricityZ"),
    "gravityTorque": ("node_8", "gravityTorque"),
    "aX": ("node_12", "measuredAccelerationX"),
    "aY": ("node_12", "measuredAccelerationY"),
    "aZ": ("node_12", "measuredAccelerationZ"),
}


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(pitch: int):
    path = RAW / f"pitch_{pitch}.json"
    doc = json.loads(path.read_text(encoding="utf-8"))
    result = doc["results"][0]
    by_key = {(s["nodeId"], s["property"]): np.asarray(s["values"], dtype=float) for s in result["signals"]}
    series = {name: by_key[key] for name, key in SIGNALS.items()}
    return path, doc, np.asarray(result["t"], dtype=float), series


def tones_lsq(x: np.ndarray, t: np.ndarray, f1: float):
    """Mean, amplitude at f1 and at 2 f1 by least squares."""
    w = 2 * math.pi * f1 * t
    basis = np.column_stack([np.ones_like(t), np.cos(w), np.sin(w), np.cos(2 * w), np.sin(2 * w)])
    coef, *_ = np.linalg.lstsq(basis, x, rcond=None)
    return coef[0], math.hypot(coef[1], coef[2]), math.hypot(coef[3], coef[4])


def tone_dft(x: np.ndarray, f: float, dt: float) -> float:
    """Revision A estimator: single-bin DFT of the mean-removed signal."""
    k = np.arange(len(x))
    return 2 * abs(np.sum((x - x.mean()) * np.exp(-2j * math.pi * f * k * dt))) / len(x)


def integrity(t: np.ndarray, series: dict) -> dict:
    dt = np.diff(t)
    current = series["current"]
    steps = np.round(current / CURRENT_RESOLUTION, 6)
    return {
        "samples": int(len(t)),
        "t_first_s": float(t[0]),
        "t_last_s": float(t[-1]),
        "dt_min_s": float(dt.min()),
        "dt_max_s": float(dt.max()),
        "non_finite": int(sum((~np.isfinite(v)).sum() for v in series.values())),
        "duplicate_timestamps": int(len(t) - len(np.unique(t))),
        "current_on_resolution_grid": bool(np.allclose(steps, np.round(steps))),
        "current_distinct_levels": int(len(np.unique(current))),
    }


def analyse(pitch: int):
    path, doc, t, s = load(pitch)
    dt = float(np.median(np.diff(t)))
    omega = s["omega"]
    f1 = float(omega.mean() / (2 * math.pi))
    row = {"pitch_deg": pitch, "omega_mean_rad_s": float(omega.mean()), "omega_std_rad_s": float(omega.std()),
           "omega_p2p_rad_s": float(omega.max() - omega.min()), "f1_hz": f1}

    for name in ("current", "flux", "forceY", "forceZ", "aX", "aY", "aZ", "load", "armature"):
        mean, a1, a2 = tones_lsq(s[name], t, f1)
        row[f"{name}_mean"] = float(mean)
        row[f"{name}_1x"] = float(a1)
        row[f"{name}_2x"] = float(a2)
        row[f"{name}_1x_dft_rev_a"] = float(tone_dft(s[name], f1, dt))
        # Type A: block estimates.
        blocks = np.array_split(np.arange(len(t)), BLOCKS)
        est = np.array([tones_lsq(s[name][b], t[b], f1)[:2] for b in blocks])
        row[f"{name}_mean_uA"] = float(est[:, 0].std(ddof=1) / math.sqrt(BLOCKS))
        row[f"{name}_1x_uA"] = float(est[:, 1].std(ddof=1) / math.sqrt(BLOCKS))
        # Mean over whole rotations only.
        n_rot = int(len(t) * dt * f1)
        n_samples = int(round(n_rot / (f1 * dt)))
        row[f"{name}_mean_whole_rotations"] = float(s[name][:n_samples].mean())

    row["current_p2p_A"] = float(s["current"].max() - s["current"].min())
    row["current_min_A"], row["current_max_A"] = float(s["current"].min()), float(s["current"].max())
    row["omega_min_rad_s"], row["omega_max_rad_s"] = float(omega.min()), float(omega.max())
    row["sagY_um"] = float(s["sagY"].mean() * 1e6)
    row["sagZ_um"] = float(s["sagZ"].mean() * 1e6)
    row["sagZ_std_um"] = float(s["sagZ"].std() * 1e6)
    row["gravityTorque_abs_max_Nm"] = float(np.abs(s["gravityTorque"]).max())
    row["rotations_in_capture"] = float(len(t) * dt * f1)

    # Stationarity: first half against second half of the capture.
    half = len(t) // 2
    a_first = tones_lsq(s["current"][:half], t[:half], f1)[1]
    a_second = tones_lsq(s["current"][half:], t[half:], f1)[1]
    row["current_1x_half_drift"] = float((a_second - a_first) / a_first) if a_first > 1e-3 else None

    # Type B and combined uncertainty on the current 1x amplitude.
    u_res = CURRENT_RESOLUTION / math.sqrt(12)
    u_noise = CURRENT_NOISE * math.sqrt(2 / len(t))
    u_res_tone = u_res * math.sqrt(2 / len(t))  # quantization treated as white noise
    u_b = math.hypot(u_noise, u_res_tone)
    u_c = math.hypot(row["current_1x_uA"], u_b)
    row["current_1x_uB"] = u_b
    row["current_1x_uc"] = u_c
    row["current_1x_U_k2"] = 2 * u_c

    source = {"file": str(path.relative_to(ROOT)).replace("\\", "/"), "sha256": sha256(path),
              "dt_s": dt, "settleSteps": doc["settleSteps"], "captureSteps": doc["captureSteps"], "label": doc["results"][0]["label"]}
    return row, integrity(t, s), source


HOUSING_FN = 500.0          # Hz, Housing Mechanics node, _naturalFrequencyY/Z
HOUSING_ZETA = 0.02         # Housing Mechanics node, _dampingRatioY/Z


def transmissibility(f: float) -> float:
    """|H| of a mass-spring-damper driven by a force, normalised to the static deflection."""
    r = f / HOUSING_FN
    return 1 / math.hypot(1 - r * r, 2 * HOUSING_ZETA * r)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    rows, integ, sources = [], {}, {}
    for p in PITCHES:
        row, i, src = analyse(p)
        rows.append(row)
        integ[str(p)] = i
        sources[str(p)] = src

    rad = np.radians(PITCHES)
    cos, sin = np.cos(rad), np.sin(rad)
    i1 = np.array([r["current_1x"] for r in rows])
    # Cosine law, anchored at 0 deg (as in revision A) and fitted (one parameter).
    anchored = i1[0] * cos
    fitted_a = float(np.dot(i1, cos) / np.dot(cos, cos))
    sag = np.array([r["sagZ_um"] for r in rows])
    sag_theory = -ROTOR_MASS * G * cos / BEARING_K * 1e6
    fz = np.array([r["forceZ_mean"] for r in rows])
    fz_weight = PAYLOAD_MASS * G * cos
    fz_ump = UMP_K * ROTOR_MASS * G * cos / BEARING_K
    ax = np.array([r["aX_mean"] for r in rows])
    az = np.array([r["aZ_mean"] for r in rows])
    az_whole = np.array([r["aZ_mean_whole_rotations"] for r in rows])
    ax_whole = np.array([r["aX_mean_whole_rotations"] for r in rows])
    omega = np.array([r["omega_mean_rad_s"] for r in rows])
    ay1 = np.array([r["aY_1x"] for r in rows])
    az1 = np.array([r["aZ_1x"] for r in rows])

    checks = {
        "current_1x_vs_cos_anchored": {
            "law": "I1(p) = I1(0) cos(p)", "I1_0_A": float(i1[0]),
            "residual_A": (i1 - anchored).tolist(),
            "residual_max_abs_pct_of_I1_0": float(np.max(np.abs(i1 - anchored)) / i1[0] * 100)},
        "current_1x_vs_cos_fitted": {
            "law": "I1(p) = A cos(p), A by least squares", "A_A": fitted_a,
            "residual_A": (i1 - fitted_a * cos).tolist(),
            "residual_max_abs_pct_of_A": float(np.max(np.abs(i1 - fitted_a * cos)) / fitted_a * 100)},
        "sag_vs_model": {
            "law": "sagZ = - m_rotor g cos(p) / k_bearing", "theory_um": sag_theory.tolist(),
            "residual_um": (sag - sag_theory).tolist(),
            "note": "Compares the node output with its own documented formula: an implementation check, not a physical validation."},
        "forceZ_mean_decomposition": {
            "measured_N": fz.tolist(), "payload_weight_N": (-fz_weight).tolist(), "ump_from_sag_N": (-fz_ump).tolist(),
            "sum_N": (-(fz_weight + fz_ump)).tolist(), "unexplained_N": (fz + fz_weight + fz_ump).tolist(),
            "unexplained_over_cos_N": [float(u / c) if c > 1e-9 else None for u, c in zip(fz + fz_weight + fz_ump, cos)]},
        "imu_dc_vs_gravity": {
            "law": "aX = -g sin(p), aZ = g cos(p) in the motor frame",
            "aX_residual": (ax + G * sin).tolist(), "aZ_residual": (az - G * cos).tolist(),
            "aX_residual_whole_rotations": (ax_whole + G * sin).tolist(),
            "aZ_residual_whole_rotations": (az_whole - G * cos).tolist()},
        "accel_1x_vs_omega": {
            "law": "imbalance force F = m r w^2; housing displacement x = F H(f) / k; acceleration a = w^2 x, so a ~ w^4 H(f)",
            "aY_1x_ratio_90_over_0": float(ay1[-1] / ay1[0]), "aZ_1x_ratio_90_over_0": float(az1[-1] / az1[0]),
            "forceY_1x_ratio_90_over_0": float(rows[-1]["forceY_1x"] / rows[0]["forceY_1x"]),
            "omega_squared_ratio_90_over_0": float((omega[-1] / omega[0]) ** 2),
            "omega_fourth_ratio_90_over_0": float((omega[-1] / omega[0]) ** 4),
            "transmissibility_ratio_90_over_0": float(transmissibility(rows[-1]["f1_hz"]) / transmissibility(rows[0]["f1_hz"])),
            "expected_accel_ratio_90_over_0": float((omega[-1] / omega[0]) ** 4 * transmissibility(rows[-1]["f1_hz"]) / transmissibility(rows[0]["f1_hz"]))},
        "rev_a_vs_rev_b_current_1x": {
            "rev_a_dft_A": [r["current_1x_dft_rev_a"] for r in rows], "rev_b_lsq_A": i1.tolist(),
            "relative_difference": [float((b - a) / b) if b > 1e-3 else None for a, b in zip([r["current_1x_dft_rev_a"] for r in rows], i1)]},
    }

    (OUT / "indicators-rev-b.json").write_text(json.dumps({"method": __doc__, "sources": sources, "rows": rows}, indent=1), encoding="utf-8")
    (OUT / "checks-rev-b.json").write_text(json.dumps({"integrity": integ, "checks": checks}, indent=1), encoding="utf-8")
    for key in ("pitch_deg", "f1_hz", "omega_mean_rad_s", "omega_p2p_rad_s", "current_mean", "current_1x", "current_1x_dft_rev_a", "current_1x_U_k2", "current_1x_uA", "current_2x", "current_p2p_A", "current_1x_half_drift", "sagZ_um", "forceZ_mean", "aX_mean", "aY_mean", "aZ_mean", "aZ_mean_whole_rotations", "aY_1x", "aZ_1x", "aZ_mean_uA", "rotations_in_capture"):
        print(f"{key:26s}", " ".join("      None" if r[key] is None else f"{r[key]:10.4g}" for r in rows))
    print(json.dumps(checks, indent=1)[:6000])


if __name__ == "__main__":
    main()
