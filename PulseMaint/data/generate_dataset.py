"""
PulseMaint — Physics-Informed Synthetic Industrial Sensor Dataset Generator

Generates realistic time-series sensor readings across 24 industrial machines
covering all 5 core telemetry channels:
  - temperature (°C)
  - vibration (mm/s RMS)
  - pressure (bar)
  - voltage (V)
  - rpm (rotational speed)

Includes degradation trajectories, stochastic noise, and realistic failure modes:
  - Bearing Wear
  - Thermal Overload
  - Pressure Surge
  - Electrical Fault
  - Shaft Misalignment
"""

from pathlib import Path
import numpy as np
import pandas as pd

ROOT_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT_DIR / "data" / "raw"
OUTPUT_PATH = RAW_DIR / "sensor_history.csv"

MACHINE_TYPES = [
    ("Motor", "Induction Motor"),
    ("Pump", "Hydraulic Pump"),
    ("Comp", "Rotary Compressor"),
    ("Turb", "Gas Turbine"),
    ("Spindle", "CNC Spindle"),
    ("Drive", "Conveyor Drive"),
]

ZONES = ["Line A — North", "Line B — Assembly", "Line C — Utilities", "Line D — Finishing"]


def build_fleet_catalog() -> list[dict]:
    """Create 24 industrial assets with baseline operating specs."""
    fleet = []
    for idx in range(1, 25):
        code, label = MACHINE_TYPES[(idx - 1) % len(MACHINE_TYPES)]
        zone = ZONES[(idx - 1) % len(ZONES)]
        fleet.append(
            {
                "machine_id": f"{code.upper()}-{100 + idx}",
                "machine_type": label,
                "zone": zone,
                "base_temp": 55.0 + (idx % 5) * 2.1,
                "base_vib": 1.8 + (idx % 4) * 0.35,
                "base_pressure": 5.1 + (idx % 3) * 0.25,
                "base_voltage": 229.0 + ((idx % 5) - 2) * 1.6,
                "base_rpm": 1440.0 + (idx % 4) * 30.0,
            }
        )
    return fleet


def infer_failure_mode(
    temp_dev: float,
    vib_dev: float,
    pressure_dev: float,
    voltage_dev: float,
    rpm_dev: float,
) -> str:
    """Assign the dominant physical failure mode from normalized deviations."""
    scores = {
        "Thermal Overload": max(0.0, temp_dev) / 21.0,
        "Bearing Wear": max(0.0, vib_dev) / 3.9,
        "Pressure Surge": abs(pressure_dev) / 1.35,
        "Electrical Fault": abs(voltage_dev) / 16.0,
        "Shaft Misalignment": 0.55 * (max(0.0, vib_dev) / 4.2) + 0.55 * (abs(rpm_dev) / 185.0),
    }
    return max(scores, key=scores.get)


def generate_dataset(rows_per_machine: int = 240, seed: int = 42) -> pd.DataFrame:
    """Generate sensor history with realistic wear progression and label noise."""
    rng = np.random.default_rng(seed)
    fleet = build_fleet_catalog()
    records = []

    base_time = pd.Timestamp("2026-09-01 00:00:00", tz="UTC")

    for m_idx, asset in enumerate(fleet):
        # Assign each machine a degradation profile across its timeline
        wear_pattern = rng.choice(["gradual", "episodic", "stable", "severe"], p=[0.35, 0.25, 0.2, 0.2])
        start_hours = float(rng.integers(200, 3200))

        for step in range(rows_per_machine):
            progress = step / max(1, rows_per_machine - 1)
            operating_hours = start_hours + step * 2.0
            ts = base_time + pd.Timedelta(hours=step * 2 + (m_idx % 6))

            if wear_pattern == "stable":
                stress = max(0.0, 0.14 * np.sin(step * 0.08) + rng.normal(0.0, 0.10))
            elif wear_pattern == "gradual":
                stress = max(0.0, 0.12 + 1.05 * (progress ** 1.55) + rng.normal(0.0, 0.14))
            elif wear_pattern == "severe":
                stress = max(0.0, 0.25 + 1.38 * (progress ** 1.25) + rng.normal(0.0, 0.18))
            else:
                # Episodic overload spikes (e.g., batch manufacturing surges)
                burst = np.exp(-((progress - 0.35) / 0.11) ** 2) + 1.25 * np.exp(-((progress - 0.78) / 0.10) ** 2)
                stress = max(0.0, 0.10 + burst + rng.normal(0.0, 0.14))

            # Random fault subtype emphasis per window
            fault_bias = rng.choice(
                ["balanced", "thermal", "bearing", "pressure", "electrical", "shaft"],
                p=[0.18, 0.18, 0.18, 0.16, 0.15, 0.15],
            )
            t_mult = 1.65 if fault_bias == "thermal" else 1.0
            v_mult = 1.75 if fault_bias == "bearing" else (1.25 if fault_bias == "shaft" else 1.0)
            p_mult = 2.05 if fault_bias == "pressure" else 1.0
            e_mult = 2.05 if fault_bias == "electrical" else 1.0
            r_mult = 1.85 if fault_bias == "shaft" else 1.0

            temp_dev = stress * 25.0 * t_mult + rng.normal(0.0, 3.8)
            vib_dev = stress * 4.6 * v_mult + rng.normal(0.0, 0.75)
            p_sign = rng.choice([-1.0, 1.0], p=[0.3, 0.7])
            pressure_dev = p_sign * stress * 1.35 * p_mult + rng.normal(0.0, 0.28)
            e_sign = rng.choice([-1.0, 1.0])
            voltage_dev = e_sign * stress * 15.5 * e_mult + rng.normal(0.0, 4.8)
            rpm_dev = rng.choice([-1.0, 1.0], p=[0.25, 0.75]) * stress * 170.0 * r_mult + rng.normal(0.0, 36.0)

            temperature = round(float(np.clip(asset["base_temp"] + temp_dev, 28.0, 138.0)), 2)
            vibration = round(float(np.clip(asset["base_vib"] + vib_dev, 0.25, 22.0)), 2)
            pressure = round(float(np.clip(asset["base_pressure"] + pressure_dev, 1.2, 11.8)), 2)
            voltage = round(float(np.clip(asset["base_voltage"] + voltage_dev, 175.0, 285.0)), 2)
            rpm = round(float(np.clip(asset["base_rpm"] + rpm_dev, 850.0, 2250.0)), 1)

            # True latent failure probability (non-linear physical interaction)
            logit = (
                -4.45
                + 0.115 * max(0.0, temperature - 67.0)
                + 0.78 * max(0.0, vibration - 3.3)
                + 1.05 * max(0.0, abs(pressure - 5.3) - 0.65)
                + 0.088 * max(0.0, abs(voltage - 230.0) - 9.5)
                + 0.0085 * max(0.0, abs(rpm - 1480.0) - 85.0)
                + 0.030 * max(0.0, temperature - 78.0) * max(0.0, vibration - 4.5)
                + rng.normal(0.0, 0.42)
            )
            prob = 1.0 / (1.0 + np.exp(-logit))
            failure = int(rng.random() < prob)

            mode = (
                infer_failure_mode(
                    temperature - asset["base_temp"],
                    vibration - asset["base_vib"],
                    pressure - asset["base_pressure"],
                    voltage - asset["base_voltage"],
                    rpm - asset["base_rpm"],
                )
                if failure == 1
                else "None"
            )

            records.append(
                {
                    "timestamp": ts.isoformat(),
                    "machine_id": asset["machine_id"],
                    "machine_type": asset["machine_type"],
                    "zone": asset["zone"],
                    "operating_hours": round(operating_hours, 1),
                    "temperature": temperature,
                    "vibration": vibration,
                    "pressure": pressure,
                    "voltage": voltage,
                    "rpm": rpm,
                    "failure": failure,
                    "failure_mode": mode,
                }
            )

    df = pd.DataFrame(records)
    return df


def main() -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    df = generate_dataset(rows_per_machine=240, seed=42)
    df.to_csv(OUTPUT_PATH, index=False)

    print(f"Generated dataset: {OUTPUT_PATH}")
    print(f"Total rows: {len(df)} | Unique machines: {df['machine_id'].nunique()}")
    print(f"Failure rate: {df['failure'].mean() * 100:.2f}%")
    print("Failure mode breakdown:")
    print(df["failure_mode"].value_counts().to_string())


if __name__ == "__main__":
    main()
