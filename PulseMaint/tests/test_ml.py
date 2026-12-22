"""Unit tests for the PulseMaint ML pipeline."""

import pandas as pd

from ml.features import FEATURE_COLUMNS, engineer_features
from ml.predict import evaluate_threshold, load_bundle, predict_batch, predict_single


def test_feature_engineering_shape_and_values():
    raw = pd.DataFrame(
        [
            {"temperature": 55.0, "vibration": 2.0, "pressure": 5.3, "voltage": 230.0, "rpm": 1480.0},
            {"temperature": 100.0, "vibration": 10.2, "pressure": 7.8, "voltage": 255.0, "rpm": 1780.0},
        ]
    )
    feats = engineer_features(raw)
    assert list(feats.columns) == FEATURE_COLUMNS
    assert feats.loc[0, "temp_excess"] == 0.0
    assert feats.loc[1, "temp_excess"] == 40.0
    assert feats.loc[1, "mech_stress_score"] > feats.loc[0, "mech_stress_score"]


def test_healthy_vs_critical_prediction_separation():
    healthy = predict_single(
        {"temperature": 56.0, "vibration": 1.8, "pressure": 5.2, "voltage": 230.0, "rpm": 1460.0}
    )
    critical = predict_single(
        {"temperature": 106.0, "vibration": 12.0, "pressure": 7.9, "voltage": 254.0, "rpm": 1770.0}
    )
    assert healthy["risk_level"] == "Low"
    assert healthy["risk_score"] < 25.0
    assert critical["risk_level"] in ("High", "Critical")
    assert critical["risk_score"] > 75.0
    assert critical["estimated_rul_hours"] < healthy["estimated_rul_hours"]
    assert critical["estimated_rul_days"] < healthy["estimated_rul_days"]
    assert "estimated_failure_date" in critical and len(critical["estimated_failure_date"]) >= 10
    assert len(critical["factors"]) == 5


def test_batch_prediction_returns_all_rows():
    rows = [
        {"machine_id": "M-1", "temperature": 58.0, "vibration": 2.0, "pressure": 5.3, "voltage": 230.0, "rpm": 1465.0},
        {"machine_id": "M-2", "temperature": 104.0, "vibration": 11.4, "pressure": 7.6, "voltage": 252.0, "rpm": 1750.0},
    ]
    out = predict_batch(rows)
    assert len(out) == 2
    assert out[1]["risk_score"] > out[0]["risk_score"]


def test_threshold_evaluation_monotonic_flagged_rate():
    bundle = load_bundle()
    best_key = bundle.metrics["best_model_key"]
    low_t = evaluate_threshold(0.2, best_key)
    high_t = evaluate_threshold(0.8, best_key)
    assert low_t["flagged_rate"] >= high_t["flagged_rate"]
    assert low_t["recall"] >= high_t["recall"]
    cm = low_t["confusion_matrix"]
    assert cm["tp"] + cm["tn"] + cm["fp"] + cm["fn"] == low_t["sample_count"]
