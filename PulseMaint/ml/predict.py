"""
PulseMaint — Inference Engine & Explainability Module

Loads trained artifacts from ml/artifacts/ and produces rich predictions:
  - Calibrated ML failure probability (0–100%)
  - Risk tier (Low / Moderate / High / Critical)
  - Predicted failure mode (via multi-class Random Forest)
  - Estimated Remaining Useful Life (RUL hours)
  - Top contributing sensor factors for operator explainability
  - Actionable maintenance recommendation
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from ml.features import NOMINAL, engineer_features

ROOT_DIR = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = ROOT_DIR / "ml" / "artifacts"

SENSOR_RANGES = {
    "temperature": {"unit": "°C", "nominal": 60.0, "warn": 78.0, "crit": 95.0, "label": "Temperature"},
    "vibration": {"unit": "mm/s", "nominal": 2.2, "warn": 5.0, "crit": 8.5, "label": "Vibration"},
    "pressure": {"unit": "bar", "nominal": 5.3, "warn": 6.4, "crit": 7.5, "label": "Pressure"},
    "voltage": {"unit": "V", "nominal": 230.0, "warn": 244.0, "crit": 255.0, "label": "Voltage"},
    "rpm": {"unit": "RPM", "nominal": 1480.0, "warn": 1620.0, "crit": 1750.0, "label": "Rotational Speed"},
}


class ModelBundle:
    def __init__(self) -> None:
        self.best_model = joblib.load(ARTIFACTS_DIR / "best_model.joblib")
        self.mode_model = joblib.load(ARTIFACTS_DIR / "mode_model.joblib")
        self.metrics = json.loads((ARTIFACTS_DIR / "model_metrics.json").read_text(encoding="utf-8"))
        self.roc_curves = json.loads((ARTIFACTS_DIR / "roc_curves.json").read_text(encoding="utf-8"))
        self.test_predictions = json.loads(
            (ARTIFACTS_DIR / "test_predictions.json").read_text(encoding="utf-8")
        )


@lru_cache(maxsize=1)
def load_bundle() -> ModelBundle:
    if not (ARTIFACTS_DIR / "best_model.joblib").exists():
        raise FileNotFoundError(
            "Trained model artifacts not found. Run `python ml/train.py` first."
        )
    return ModelBundle()


def classify_risk(probability: float) -> str:
    """Map failure probability (0–1) to operational risk tier."""
    if probability >= 0.78:
        return "Critical"
    if probability >= 0.55:
        return "High"
    if probability >= 0.30:
        return "Moderate"
    return "Low"


def estimate_rul_hours(probability: float) -> int:
    """Estimate approximate Remaining Useful Life (hours) from risk probability."""
    if probability >= 0.90:
        return int(max(4, round((1.0 - probability) * 180)))
    if probability >= 0.75:
        return int(round(24 + (0.90 - probability) * 280))
    if probability >= 0.50:
        return int(round(68 + (0.75 - probability) * 520))
    if probability >= 0.30:
        return int(round(200 + (0.50 - probability) * 900))
    return int(round(400 + (0.30 - probability) * 1400))


def build_countdown_fields(rul_hours: int, base_time: datetime | None = None) -> dict:
    """Convert RUL hours into day-based countdown metadata and estimated failure date."""
    anchor = base_time or datetime.now(timezone.utc)
    days_float = round(rul_hours / 24.0, 1)
    whole_days = rul_hours // 24
    rem_hours = rul_hours % 24
    failure_dt = anchor + timedelta(hours=rul_hours)
    return {
        "estimated_rul_hours": int(rul_hours),
        "estimated_rul_days": days_float,
        "countdown_days": int(whole_days),
        "countdown_hours": int(rem_hours),
        "estimated_failure_date": failure_dt.isoformat(),
    }


def recommendation_for(tier: str, failure_mode: str) -> str:
    """Return concrete, mode-aware maintenance action guidance."""
    if tier == "Critical":
        return (
            f"Immediate shutdown inspection recommended. Probable {failure_mode.lower()} "
            "detected — dispatch reliability technician and lock out asset."
        )
    if tier == "High":
        return (
            f"Schedule priority maintenance within 24–48 hours. Monitor trends closely "
            f"for escalating {failure_mode.lower()} signatures."
        )
    if tier == "Moderate":
        return (
            f"Plan preventive condition check during next shift window. Watch early "
            f"indicators associated with {failure_mode.lower()}."
        )
    return "Operating within nominal envelope. Continue automated telemetry monitoring."


def explain_reading(reading: dict) -> list[dict]:
    """Compute normalized per-sensor stress contribution scores for explainability."""
    raw_weights = {
        "temperature": max(0.0, float(reading["temperature"]) - NOMINAL["temperature"]) / 38.0 * 1.15,
        "vibration": max(0.0, float(reading["vibration"]) - NOMINAL["vibration"]) / 7.2 * 1.25,
        "pressure": abs(float(reading["pressure"]) - NOMINAL["pressure"]) / 2.4 * 0.85,
        "voltage": abs(float(reading["voltage"]) - NOMINAL["voltage"]) / 26.0 * 0.75,
        "rpm": abs(float(reading["rpm"]) - NOMINAL["rpm"]) / 300.0 * 0.65,
    }
    total = sum(raw_weights.values())
    factors = []
    for key, val in raw_weights.items():
        meta = SENSOR_RANGES[key]
        reading_val = float(reading[key])
        delta = reading_val - meta["nominal"]
        pct = (val / total * 100.0) if total > 0.01 else 20.0
        status = "normal"
        if key in ("temperature", "vibration"):
            if reading_val >= meta["crit"]:
                status = "critical"
            elif reading_val >= meta["warn"]:
                status = "warning"
        else:
            abs_diff = abs(delta)
            crit_diff = meta["crit"] - meta["nominal"]
            warn_diff = meta["warn"] - meta["nominal"]
            if abs_diff >= crit_diff:
                status = "critical"
            elif abs_diff >= warn_diff:
                status = "warning"

        factors.append(
            {
                "sensor": key,
                "label": meta["label"],
                "value": round(reading_val, 2),
                "unit": meta["unit"],
                "nominal": meta["nominal"],
                "delta": round(delta, 2),
                "contribution_pct": round(pct, 1),
                "status": status,
            }
        )
    factors.sort(key=lambda f: f["contribution_pct"], reverse=True)
    return factors


def predict_single(reading: dict) -> dict:
    """Run full ML inference on a single sensor reading dictionary."""
    bundle = load_bundle()
    X = engineer_features(pd.DataFrame([reading]))
    prob = float(bundle.best_model.predict_proba(X)[0, 1])
    risk_pct = round(prob * 100.0, 1)
    tier = classify_risk(prob)

    if tier == "Low":
        failure_mode = "Normal Operation"
        mode_confidence = round((1.0 - prob) * 100.0, 1)
    else:
        mode_probs = bundle.mode_model.predict_proba(X)[0]
        top_idx = int(np.argmax(mode_probs))
        failure_mode = str(bundle.mode_model.classes_[top_idx])
        mode_confidence = round(float(mode_probs[top_idx]) * 100.0, 1)

    factors = explain_reading(reading)
    rul_hours = estimate_rul_hours(prob)
    countdown = build_countdown_fields(rul_hours)

    return {
        "probability": round(prob, 4),
        "risk_score": risk_pct,
        "risk_level": tier,
        "failure_mode": failure_mode,
        "mode_confidence": mode_confidence,
        **countdown,
        "recommendation": recommendation_for(tier, failure_mode),
        "factors": factors,
        "model_name": bundle.metrics["best_model_name"],
        "model_key": bundle.metrics["best_model_key"],
    }


def predict_batch(readings: list[dict]) -> list[dict]:
    """Vectorized batch inference for CSV uploads."""
    if not readings:
        return []
    bundle = load_bundle()
    df = pd.DataFrame(readings)
    X = engineer_features(df)
    probs = bundle.best_model.predict_proba(X)[:, 1]
    mode_probs = bundle.mode_model.predict_proba(X)
    mode_classes = bundle.mode_model.classes_

    results = []
    for idx, reading in enumerate(readings):
        prob = float(probs[idx])
        tier = classify_risk(prob)
        if tier == "Low":
            mode = "Normal Operation"
        else:
            mode = str(mode_classes[int(np.argmax(mode_probs[idx]))])
        countdown = build_countdown_fields(estimate_rul_hours(prob))
        results.append(
            {
                **reading,
                "probability": round(prob, 4),
                "risk_score": round(prob * 100.0, 1),
                "risk_level": tier,
                "failure_mode": mode,
                **countdown,
                "recommendation": recommendation_for(tier, mode),
            }
        )
    return results


def evaluate_threshold(threshold: float, model_key: str | None = None) -> dict:
    """Recompute real confusion matrix and metrics on held-out test probabilities."""
    bundle = load_bundle()
    tp_data = bundle.test_predictions
    key = model_key or tp_data["best_model_key"]
    if key not in tp_data["probabilities"]:
        raise ValueError(f"Unknown model key: {key}")

    y_true = np.asarray(tp_data["y_true"], dtype=int)
    y_prob = np.asarray(tp_data["probabilities"][key], dtype=float)
    y_pred = (y_prob >= threshold).astype(int)

    tp = int(np.sum((y_true == 1) & (y_pred == 1)))
    tn = int(np.sum((y_true == 0) & (y_pred == 0)))
    fp = int(np.sum((y_true == 0) & (y_pred == 1)))
    fn = int(np.sum((y_true == 1) & (y_pred == 0)))

    total = max(1, len(y_true))
    accuracy = (tp + tn) / total
    precision = tp / max(1, tp + fp)
    recall = tp / max(1, tp + fn)
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    specificity = tn / max(1, tn + fp)
    flagged_rate = (tp + fp) / total

    return {
        "model_key": key,
        "model_name": bundle.metrics["models"][key]["display_name"],
        "threshold": round(float(threshold), 3),
        "sample_count": int(total),
        "accuracy": round(accuracy, 4),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "specificity": round(specificity, 4),
        "flagged_rate": round(flagged_rate, 4),
        "confusion_matrix": {"tn": tn, "fp": fp, "fn": fn, "tp": tp},
    }
