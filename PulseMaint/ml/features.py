"""
PulseMaint — Shared Feature Engineering Module

Transforms the 5 raw industrial sensor readings into domain-informed
features used consistently by both training (ml/train.py) and real-time
inference (ml/predict.py).
"""

from __future__ import annotations

import numpy as np
import pandas as pd

RAW_SENSOR_COLUMNS = ["temperature", "vibration", "pressure", "voltage", "rpm"]

NOMINAL = {
    "temperature": 60.0,
    "vibration": 2.2,
    "pressure": 5.3,
    "voltage": 230.0,
    "rpm": 1480.0,
}

ENGINEERED_COLUMNS = [
    "temp_excess",
    "vib_excess",
    "pressure_dev",
    "voltage_dev",
    "rpm_dev",
    "thermal_vib_index",
    "mech_stress_score",
]

FEATURE_COLUMNS = RAW_SENSOR_COLUMNS + ENGINEERED_COLUMNS

FEATURE_LABELS = {
    "temperature": "Temperature (°C)",
    "vibration": "Vibration (mm/s)",
    "pressure": "Pressure (bar)",
    "voltage": "Voltage (V)",
    "rpm": "Rotational Speed (RPM)",
    "temp_excess": "Thermal Excess Above 60°C",
    "vib_excess": "Vibration Excess Above 2.2 mm/s",
    "pressure_dev": "Pressure Deviation |bar - 5.3|",
    "voltage_dev": "Voltage Deviation |V - 230|",
    "rpm_dev": "RPM Deviation |RPM - 1480|",
    "thermal_vib_index": "Thermal × Vibration Stress",
    "mech_stress_score": "Composite Mechanical Stress",
}


def engineer_features(df: pd.DataFrame) -> pd.DataFrame:
    """Compute standardized domain features from raw sensor columns."""
    out = pd.DataFrame(index=df.index)
    for col in RAW_SENSOR_COLUMNS:
        out[col] = pd.to_numeric(df[col], errors="coerce").astype(float)

    out["temp_excess"] = np.maximum(0.0, out["temperature"] - NOMINAL["temperature"])
    out["vib_excess"] = np.maximum(0.0, out["vibration"] - NOMINAL["vibration"])
    out["pressure_dev"] = np.abs(out["pressure"] - NOMINAL["pressure"])
    out["voltage_dev"] = np.abs(out["voltage"] - NOMINAL["voltage"])
    out["rpm_dev"] = np.abs(out["rpm"] - NOMINAL["rpm"])
    out["thermal_vib_index"] = (out["temp_excess"] / 30.0) * (out["vib_excess"] / 5.0)
    out["mech_stress_score"] = (
        0.34 * (out["temp_excess"] / 40.0)
        + 0.36 * (out["vib_excess"] / 8.0)
        + 0.12 * (out["pressure_dev"] / 2.5)
        + 0.10 * (out["voltage_dev"] / 30.0)
        + 0.08 * (out["rpm_dev"] / 350.0)
    )
    return out[FEATURE_COLUMNS]


def build_feature_row(reading: dict) -> pd.DataFrame:
    """Convenience helper for single-reading inference."""
    return engineer_features(pd.DataFrame([reading]))
