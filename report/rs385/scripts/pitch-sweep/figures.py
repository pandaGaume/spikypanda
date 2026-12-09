"""RS-385 pitch sweep, revision B figures (SVG and PNG) from the derived indicators.

Input:  data/pitch-sweep/derived/indicators-rev-b.json, checks-rev-b.json (from analyze.py)
Output: images/pitch-sweep/rev-b/fig<NN>-*.svg and .png (PNG at 200 dpi for the Word file)

Run from report/rs385:  python -I scripts/pitch-sweep/figures.py
Labels are in French, as the report.
"""
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
DERIVED = ROOT / "data" / "pitch-sweep" / "derived"
OUT = ROOT / "images" / "pitch-sweep" / "rev-b"
G = 9.81

# DotVision palette (logo cyan 21B2E7, deck navy 0B2138 and blue 0E7CAE), as the report.
PRIMARY, SECONDARY, ADDITIONAL = "#0E7CAE", "#21B2E7", "#B06A16"
WARNING, TEXT, MUTED, BORDER = "#B06A16", "#16232E", "#5C6E7C", "#C6D7E4"
NAVY = "#0B2138"

plt.rcParams.update({
    "font.family": ["Calibri", "DejaVu Sans"], "font.size": 9.5, "axes.edgecolor": MUTED, "axes.labelcolor": TEXT,
    "xtick.color": TEXT, "ytick.color": TEXT, "axes.grid": True, "grid.color": BORDER, "grid.linewidth": 0.6,
    "axes.spines.top": False, "axes.spines.right": False, "legend.frameon": False, "svg.fonttype": "none",
})
SOURCE = "Source : data/pitch-sweep/derived/indicators-rev-b.json (simulation, pas de 80 µs, 5 000 échantillons par angle)"


def save(fig, name: str):
    OUT.mkdir(parents=True, exist_ok=True)
    fig.text(0.01, 0.005, SOURCE, fontsize=6.5, color=MUTED, ha="left", va="bottom")
    fig.savefig(OUT / f"{name}.svg")
    fig.savefig(OUT / f"{name}.png", dpi=200)
    plt.close(fig)


def main():
    rows = json.loads((DERIVED / "indicators-rev-b.json").read_text(encoding="utf-8"))["rows"]
    checks = json.loads((DERIVED / "checks-rev-b.json").read_text(encoding="utf-8"))["checks"]
    p = np.array([r["pitch_deg"] for r in rows], dtype=float)
    pf = np.linspace(0, 90, 181)
    cos, cosf = np.cos(np.radians(p)), np.cos(np.radians(pf))

    # Figure 7: current 1x against the cosine law, with residuals.
    i1 = np.array([r["current_1x"] for r in rows])
    U = np.array([r["current_1x_U_k2"] for r in rows])
    fig, (ax, axr) = plt.subplots(2, 1, figsize=(6.3, 4.6), sharex=True, gridspec_kw={"height_ratios": [2.2, 1]})
    ax.plot(pf, i1[0] * cosf, color=MUTED, lw=1.2, ls="--", label="I₁ₓ(0°) · cos(pitch)")
    ax.errorbar(p, i1, yerr=U, fmt="o", color=PRIMARY, ms=5, capsize=3, label="Composante 1x simulée (U, k = 2)")
    ax.set_ylabel("Courant 1x (A)")
    ax.legend(loc="upper right")
    res = np.array(checks["current_1x_vs_cos_anchored"]["residual_A"]) * 1e3
    axr.axhline(0, color=MUTED, lw=0.8)
    axr.errorbar(p, res, yerr=U * 1e3, fmt="s", color=PRIMARY, ms=4, capsize=3)
    axr.set_ylabel("Écart (mA)")
    axr.set_xlabel("Pitch (°)")
    axr.set_xticks(p)
    fig.tight_layout(rect=(0, 0.03, 1, 1))
    save(fig, "fig07-current-1x-vs-pitch")

    # Figure 8: current 2x against cos^2.
    i2 = np.array([r["current_2x"] for r in rows]) * 1e3
    fig, ax = plt.subplots(figsize=(6.3, 3.2))
    ax.plot(pf, i2[0] * cosf**2, color=MUTED, lw=1.2, ls="--", label="I₂ₓ(0°) · cos²(pitch)")
    ax.plot(p, i2, "o", color=SECONDARY, ms=5, label="Composante 2x simulée")
    ax.set_xlabel("Pitch (°)")
    ax.set_ylabel("Courant 2x (mA)")
    ax.set_xticks(p)
    ax.legend(loc="upper right")
    fig.tight_layout(rect=(0, 0.04, 1, 1))
    save(fig, "fig08-current-2x-vs-pitch")

    # Figure 9: sag and mean radial force Z, with its known terms.
    sag = np.array([r["sagZ_um"] for r in rows])
    fz = np.array([r["forceZ_mean"] for r in rows])
    dec = checks["forceZ_mean_decomposition"]
    fig, (a1, a2) = plt.subplots(1, 2, figsize=(7.0, 3.2))
    a1.plot(pf, -0.013 * G * cosf / 2000 * 1e6, color=MUTED, lw=1.2, ls="--", label="−m·g·cos(pitch)/k")
    a1.plot(p, sag, "o", color=PRIMARY, ms=5, label="Flèche (nœud Rotor Sag)")
    a1.set_xlabel("Pitch (°)")
    a1.set_ylabel("Flèche selon Z (µm)")
    a1.set_xticks(p)
    a1.legend(loc="lower right", fontsize=7.5)
    a2.plot(p, fz, "o", color=PRIMARY, ms=5, label="Force Z moyenne simulée")
    a2.plot(pf, -(0.05 * G + 4000 * 0.013 * G / 2000) * cosf, "--", color=MUTED, lw=1.2, label="Poids turbine + UMP de la flèche")
    a2.plot(p, dec["unexplained_N"], "^", color=WARNING, ms=5, label="Écart non expliqué")
    a2.set_xlabel("Pitch (°)")
    a2.set_ylabel("Force (N)")
    a2.set_xticks(p)
    a2.legend(loc="center left", bbox_to_anchor=(0.02, 0.62), fontsize=7)
    fig.tight_layout(rect=(0, 0.05, 1, 1))
    save(fig, "fig09-sag-and-force-vs-pitch")

    # Figure 10: IMU mean acceleration in the motor frame.
    ax_, ay_, az_ = (np.array([r[f"a{k}_mean"] for r in rows]) for k in "XYZ")
    fig, ax = plt.subplots(figsize=(6.3, 3.4))
    ax.plot(pf, -G * np.sin(np.radians(pf)), color=PRIMARY, lw=1, ls="--", alpha=0.8)
    ax.plot(pf, G * cosf, color=ADDITIONAL, lw=1, ls="--", alpha=0.8)
    ax.plot(p, ax_, "o", color=PRIMARY, ms=5, label="X (−g·sin(pitch) en tirets)")
    ax.plot(p, ay_, "s", color=SECONDARY, ms=4, label="Y")
    ax.plot(p, az_, "D", color=ADDITIONAL, ms=4, label="Z (g·cos(pitch) en tirets)")
    ax.set_xlabel("Pitch (°)")
    ax.set_ylabel("Accélération moyenne (m/s²)")
    ax.set_xticks(p)
    ax.legend(loc="lower left", fontsize=7.5)
    fig.tight_layout(rect=(0, 0.04, 1, 1))
    save(fig, "fig10-imu-mean-vs-pitch")

    # Figure 11: accelerometer 1x amplitude against the omega^2 scaling.
    omega = np.array([r["omega_mean_rad_s"] for r in rows])
    ay1 = np.array([r["aY_1x"] for r in rows])
    az1 = np.array([r["aZ_1x"] for r in rows])
    fig, ax = plt.subplots(figsize=(6.3, 3.2))
    f1 = omega / (2 * np.pi)
    h = 1 / np.hypot(1 - (f1 / 500) ** 2, 2 * 0.02 * f1 / 500)
    ax.plot(p, ay1[0] * (omega / omega[0]) ** 2, ":", color=MUTED, lw=1.2, label="a₁ₓ(0°) · (ω/ω₀)²")
    ax.plot(p, ay1[0] * (omega / omega[0]) ** 4 * h / h[0], "--", color=PRIMARY, lw=1.2, label="a₁ₓ(0°) · (ω/ω₀)⁴ · H(f)/H(f₀)")
    ax.plot(p, ay1, "s", color=SECONDARY, ms=4, label="Y, composante 1x")
    ax.plot(p, az1, "D", color=ADDITIONAL, ms=4, fillstyle="none", label="Z, composante 1x")
    ax.set_xlabel("Pitch (°)")
    ax.set_ylabel("Accélération 1x (m/s²)")
    ax.set_xticks(p)
    ax.legend(loc="upper left", fontsize=7.5)
    fig.tight_layout(rect=(0, 0.04, 1, 1))
    save(fig, "fig11-accel-1x-vs-pitch")


if __name__ == "__main__":
    main()
