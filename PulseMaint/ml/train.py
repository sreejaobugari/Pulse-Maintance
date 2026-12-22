"""
PulseMaint — End-to-End ML Model Training & Evaluation Script

1. Loads historical sensor readings from data/raw/sensor_history.csv
2. Splits train/test by machine_id (GroupShuffleSplit) so test machines are
   completely unseen during training (prevents data leakage).
3. Engineers domain features via ml/features.py
4. Trains & compares 3 models:
     - Logistic Regression (standardized pipeline)
     - Random Forest Classifier
     - Gradient Boosting Classifier
5. Saves best binary model, multi-class failure-mode classifier, real ROC
   curves, feature importances, and real held-out test probabilities to
   ml/artifacts/ for live threshold exploration in the web UI.
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from ml.features import FEATURE_COLUMNS, FEATURE_LABELS, engineer_features

DATASET_PATH = ROOT_DIR / "data" / "raw" / "sensor_history.csv"
ARTIFACTS_DIR = ROOT_DIR / "ml" / "artifacts"


def compute_metrics(y_true: np.ndarray, y_prob: np.ndarray, threshold: float = 0.5) -> dict:
    """Calculate binary classification metrics at a given threshold."""
    y_pred = (y_prob >= threshold).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred, labels=[0, 1]).ravel()
    return {
        "threshold": round(float(threshold), 3),
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 4),
        "f1": round(float(f1_score(y_true, y_pred, zero_division=0)), 4),
        "roc_auc": round(float(roc_auc_score(y_true, y_prob)), 4),
        "confusion_matrix": {
            "tn": int(tn),
            "fp": int(fp),
            "fn": int(fn),
            "tp": int(tp),
        },
    }


def extract_roc_points(y_true: np.ndarray, y_prob: np.ndarray, max_points: int = 80) -> list[dict]:
    """Downsample ROC curve coordinates cleanly for fast frontend SVG rendering."""
    fpr, tpr, thresholds = roc_curve(y_true, y_prob)
    if len(fpr) > max_points:
        idx = np.linspace(0, len(fpr) - 1, max_points, dtype=int)
        fpr, tpr, thresholds = fpr[idx], tpr[idx], thresholds[idx]
    return [
        {
            "fpr": round(float(x), 4),
            "tpr": round(float(y), 4),
            "threshold": round(float(min(max(t, 0.0), 1.0)), 4),
        }
        for x, y, t in zip(fpr, tpr, thresholds)
    ]


def get_feature_importances(model, X_test: pd.DataFrame, y_test: np.ndarray) -> list[dict]:
    """Return normalized feature importances using native attrs or permutation importance."""
    if hasattr(model, "feature_importances_"):
        raw = np.asarray(model.feature_importances_, dtype=float)
    elif hasattr(model, "named_steps") and hasattr(model.named_steps.get("clf"), "coef_"):
        raw = np.abs(np.asarray(model.named_steps["clf"].coef_[0], dtype=float))
    else:
        perm = permutation_importance(model, X_test, y_test, n_repeats=5, random_state=42)
        raw = np.maximum(0.0, perm.importances_mean)

    total = raw.sum() or 1.0
    norm = raw / total
    items = [
        {
            "feature": col,
            "label": FEATURE_LABELS.get(col, col),
            "importance": round(float(val), 4),
        }
        for col, val in zip(FEATURE_COLUMNS, norm)
    ]
    items.sort(key=lambda d: d["importance"], reverse=True)
    return items


def train_and_evaluate() -> dict:
    """Run full training, evaluation, comparison, and artifact serialization."""
    if not DATASET_PATH.exists():
        raise FileNotFoundError(
            f"Dataset not found at {DATASET_PATH}. Run `python data/generate_dataset.py` first."
        )

    df = pd.read_csv(DATASET_PATH)
    df = df.dropna(subset=["temperature", "vibration", "pressure", "voltage", "rpm", "failure"])
    X = engineer_features(df)
    y = df["failure"].astype(int).to_numpy()
    groups = df["machine_id"].to_numpy()

    # Group-aware split ensures no machine leaks between train and test sets
    splitter = GroupShuffleSplit(n_splits=1, test_size=0.25, random_state=42)
    train_idx, test_idx = next(splitter.split(X, y, groups))

    X_train, X_test = X.iloc[train_idx], X.iloc[test_idx]
    y_train, y_test = y[train_idx], y[test_idx]
    train_machines = sorted(df.iloc[train_idx]["machine_id"].unique().tolist())
    test_machines = sorted(df.iloc[test_idx]["machine_id"].unique().tolist())

    candidates = {
        "logistic_regression": {
            "display_name": "Logistic Regression",
            "model": Pipeline(
                [
                    ("scaler", StandardScaler()),
                    ("clf", LogisticRegression(max_iter=1000, random_state=42)),
                ]
            ),
        },
        "random_forest": {
            "display_name": "Random Forest",
            "model": RandomForestClassifier(
                n_estimators=220,
                max_depth=12,
                min_samples_leaf=4,
                class_weight="balanced",
                random_state=42,
                n_jobs=-1,
            ),
        },
        "gradient_boosting": {
            "display_name": "Gradient Boosting",
            "model": GradientBoostingClassifier(
                n_estimators=160,
                learning_rate=0.06,
                max_depth=3,
                subsample=0.85,
                random_state=42,
            ),
        },
    }

    results = {}
    roc_curves = {}
    test_probs_by_model = {}
    fitted_models = {}

    for key, spec in candidates.items():
        clf = spec["model"]
        clf.fit(X_train, y_train)
        probs = clf.predict_proba(X_test)[:, 1]
        metrics = compute_metrics(y_test, probs, threshold=0.5)
        metrics["display_name"] = spec["display_name"]
        metrics["feature_importances"] = get_feature_importances(clf, X_test, y_test)
        results[key] = metrics
        roc_curves[key] = {
            "display_name": spec["display_name"],
            "roc_auc": metrics["roc_auc"],
            "points": extract_roc_points(y_test, probs),
        }
        test_probs_by_model[key] = [round(float(p), 5) for p in probs]
        fitted_models[key] = clf

    best_key = max(
        results.keys(),
        key=lambda k: (results[k]["roc_auc"], results[k]["f1"]),
    )
    best_model = fitted_models[best_key]

    # Train multi-class failure mode classifier on positive failure rows
    fail_df = df[df["failure"] == 1].copy()
    mode_model = Pipeline(
        [
            ("scaler", StandardScaler()),
            ("clf", RandomForestClassifier(n_estimators=140, max_depth=10, random_state=42, n_jobs=-1)),
        ]
    )
    mode_X = engineer_features(fail_df)
    mode_y = fail_df["failure_mode"].to_numpy()
    mode_model.fit(mode_X, mode_y)

    # Save artifacts
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(best_model, ARTIFACTS_DIR / "best_model.joblib")
    joblib.dump(mode_model, ARTIFACTS_DIR / "mode_model.joblib")

    summary = {
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "best_model_key": best_key,
        "best_model_name": results[best_key]["display_name"],
        "feature_columns": FEATURE_COLUMNS,
        "dataset": {
            "total_rows": int(len(df)),
            "train_rows": int(len(X_train)),
            "test_rows": int(len(X_test)),
            "total_machines": int(df["machine_id"].nunique()),
            "train_machines": train_machines,
            "test_machines": test_machines,
            "overall_failure_rate": round(float(df["failure"].mean()), 4),
            "test_failure_rate": round(float(y_test.mean()), 4),
            "failure_modes": df["failure_mode"].value_counts().to_dict(),
        },
        "models": results,
    }

    (ARTIFACTS_DIR / "model_metrics.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    (ARTIFACTS_DIR / "roc_curves.json").write_text(json.dumps(roc_curves, indent=2), encoding="utf-8")

    test_predictions = {
        "best_model_key": best_key,
        "y_true": [int(v) for v in y_test],
        "machine_ids": df.iloc[test_idx]["machine_id"].tolist(),
        "probabilities": test_probs_by_model,
    }
    (ARTIFACTS_DIR / "test_predictions.json").write_text(
        json.dumps(test_predictions),
        encoding="utf-8",
    )

    print("=== PulseMaint Model Training Complete ===")
    print(f"Train rows: {len(X_train)} ({len(train_machines)} machines)")
    print(f"Test rows : {len(X_test)} ({len(test_machines)} unseen machines)")
    for k, m in results.items():
        star = " ★ BEST" if k == best_key else ""
        print(
            f"  {m['display_name']:<20} | Acc {m['accuracy']*100:5.1f}% | "
            f"Prec {m['precision']*100:5.1f}% | Rec {m['recall']*100:5.1f}% | "
            f"F1 {m['f1']*100:5.1f}% | AUC {m['roc_auc']*100:5.1f}%{star}"
        )
    print(f"Saved artifacts to: {ARTIFACTS_DIR}")
    return summary


if __name__ == "__main__":
    train_and_evaluate()
