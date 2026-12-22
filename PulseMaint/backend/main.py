"""
PulseMaint — FastAPI Application Server

Serves both the REST API (/api/*) and the modular frontend UI (/).
"""

from __future__ import annotations

import csv
import io
import math
from contextlib import asynccontextmanager
from typing import Any

import pandas as pd
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend import database as db
from backend.config import (
    APP_DESCRIPTION,
    APP_TITLE,
    APP_VERSION,
    FRONTEND_DIR,
    RAW_DATASET_PATH,
    REQUIRED_CSV_COLUMNS,
    SAMPLE_CSV_PATH,
    SENSOR_LIMITS,
)
from backend.schemas import (
    AlertCreateInput,
    AlertUpdateInput,
    AssetCreateInput,
    BatchPredictInput,
    SensorReadingInput,
)
from ml.predict import evaluate_threshold, load_bundle, predict_batch, predict_single

_HISTORY_DF_CACHE: pd.DataFrame | None = None


def _get_history_df() -> pd.DataFrame | None:
    global _HISTORY_DF_CACHE
    if _HISTORY_DF_CACHE is None and RAW_DATASET_PATH.exists():
        _HISTORY_DF_CACHE = pd.read_csv(RAW_DATASET_PATH)
    return _HISTORY_DF_CACHE


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.init_db()
    load_bundle()
    db.seed_initial_predictions_and_alerts(predict_single)
    yield


app = FastAPI(
    title=APP_TITLE,
    version=APP_VERSION,
    description=APP_DESCRIPTION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check() -> dict[str, Any]:
    bundle = load_bundle()
    return {
        "status": "ok",
        "app": "PulseMaint",
        "version": APP_VERSION,
        "model_ready": True,
        "best_model": bundle.metrics["best_model_name"],
        "test_rows": bundle.metrics["dataset"]["test_rows"],
    }


@app.get("/api/overview")
def get_overview() -> dict[str, Any]:
    bundle = load_bundle()
    assets = db.list_assets()
    scored_assets = []
    for asset in assets:
        pred = predict_single(
            {
                "temperature": asset["temperature"],
                "vibration": asset["vibration"],
                "pressure": asset["pressure"],
                "voltage": asset["voltage"],
                "rpm": asset["rpm"],
            }
        )
        scored_assets.append({**asset, "prediction": pred})

    predictions = db.list_predictions(limit=100)
    alerts = db.list_alerts()
    open_alerts = [a for a in alerts if a["status"] != "Resolved"]

    risk_counts = {
        "Low": sum(1 for p in predictions if p["risk_level"] == "Low"),
        "Moderate": sum(1 for p in predictions if p["risk_level"] == "Moderate"),
        "High": sum(1 for p in predictions if p["risk_level"] == "High"),
        "Critical": sum(1 for p in predictions if p["risk_level"] == "Critical"),
    }

    priority_queue = sorted(
        scored_assets,
        key=lambda a: a["prediction"]["risk_score"],
        reverse=True,
    )

    fleet_avg_health = (
        round(100.0 - (sum(a["prediction"]["risk_score"] for a in scored_assets) / len(scored_assets)), 1)
        if scored_assets
        else 100.0
    )

    return {
        "kpis": {
            "total_assets": len(scored_assets),
            "fleet_health_index": fleet_avg_health,
            "recorded_predictions": len(predictions),
            "open_alerts": len(open_alerts),
            "high_or_critical": risk_counts["High"] + risk_counts["Critical"],
            "critical_assets": sum(1 for a in scored_assets if a["prediction"]["risk_level"] == "Critical"),
        },
        "risk_distribution": risk_counts,
        "assets": scored_assets,
        "priority_queue": priority_queue,
        "recent_predictions": predictions[:6],
        "active_model": {
            "name": bundle.metrics["best_model_name"],
            "roc_auc": bundle.metrics["models"][bundle.metrics["best_model_key"]]["roc_auc"],
            "accuracy": bundle.metrics["models"][bundle.metrics["best_model_key"]]["accuracy"],
        },
    }


@app.get("/api/assets")
def list_assets_endpoint() -> list[dict[str, Any]]:
    assets = db.list_assets()
    out = []
    for asset in assets:
        pred = predict_single(
            {
                "temperature": asset["temperature"],
                "vibration": asset["vibration"],
                "pressure": asset["pressure"],
                "voltage": asset["voltage"],
                "rpm": asset["rpm"],
            }
        )
        out.append({**asset, "prediction": pred})
    return out


@app.post("/api/assets", status_code=201)
def create_asset_endpoint(payload: AssetCreateInput) -> dict[str, Any]:
    saved = db.upsert_asset(payload.model_dump())
    pred = predict_single(payload.model_dump())
    return {**saved, "prediction": pred}


@app.delete("/api/assets/{machine_id}")
def delete_asset_endpoint(machine_id: str) -> dict[str, Any]:
    deleted = db.delete_asset(machine_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Asset '{machine_id}' not found.")
    return {"deleted": True, "machine_id": machine_id}


@app.get("/api/telemetry/{machine_id}")
def get_telemetry(machine_id: str, points: int = Query(default=32, ge=8, le=120)) -> dict[str, Any]:
    df = _get_history_df()
    if df is not None:
        sub = df[df["machine_id"] == machine_id].tail(points)
        if not sub.empty:
            series = [
                {
                    "timestamp": str(row["timestamp"]),
                    "temperature": float(row["temperature"]),
                    "vibration": float(row["vibration"]),
                    "pressure": float(row["pressure"]),
                    "voltage": float(row["voltage"]),
                    "rpm": float(row["rpm"]),
                    "failure": int(row["failure"]),
                }
                for _, row in sub.iterrows()
            ]
            return {"machine_id": machine_id, "source": "historical_dataset", "series": series}

    # Fallback: synthetic curve anchored on the registered asset's current reading
    asset = db.get_asset(machine_id)
    if not asset:
        raise HTTPException(status_code=404, detail=f"Machine '{machine_id}' not found.")
    series = []
    for i in range(points):
        wave = math.sin(i * 0.45) * 2.8 + math.cos(i * 0.9) * 1.4
        series.append(
            {
                "timestamp": f"T-{points - i}h",
                "temperature": round(max(20.0, asset["temperature"] + wave), 2),
                "vibration": round(max(0.2, asset["vibration"] + wave * 0.14), 2),
                "pressure": round(max(1.0, asset["pressure"] + wave * 0.08), 2),
                "voltage": round(max(170.0, asset["voltage"] + wave * 1.1), 2),
                "rpm": round(max(800.0, asset["rpm"] + wave * 11.0), 1),
                "failure": 0,
            }
        )
    return {"machine_id": machine_id, "source": "asset_baseline", "series": series}


@app.post("/api/predict")
def predict_endpoint(payload: SensorReadingInput) -> dict[str, Any]:
    reading = payload.model_dump()
    result = predict_single(reading)

    saved_record = None
    created_alert = None
    if payload.save_record:
        saved_record = db.insert_prediction(
            machine_id=payload.machine_id.strip(),
            reading=reading,
            result=result,
            notes=payload.notes,
        )
        # Update matching asset's latest telemetry if registered
        if db.get_asset(payload.machine_id.strip()):
            db.update_asset_reading(payload.machine_id.strip(), reading)

        if result["risk_score"] >= 35.0:
            created_alert = db.insert_alert(
                machine_id=payload.machine_id.strip(),
                risk_score=result["risk_score"],
                risk_level=result["risk_level"],
                failure_mode=result["failure_mode"],
                notes=result["recommendation"],
            )

    return {
        "machine_id": payload.machine_id.strip(),
        "reading": {
            "temperature": payload.temperature,
            "vibration": payload.vibration,
            "pressure": payload.pressure,
            "voltage": payload.voltage,
            "rpm": payload.rpm,
        },
        **result,
        "saved": saved_record is not None,
        "record_id": saved_record["id"] if saved_record else None,
        "alert_created": created_alert is not None,
        "alert_id": created_alert["id"] if created_alert else None,
    }


def _clean_csv_text(text: str) -> dict[str, Any]:
    cleaned_text = text.lstrip("\ufeff").strip()
    if not cleaned_text:
        raise HTTPException(status_code=400, detail="Uploaded CSV file is empty.")

    reader = csv.DictReader(io.StringIO(cleaned_text))
    if not reader.fieldnames:
        raise HTTPException(status_code=400, detail="CSV file is missing a header row.")

    header_map = {h.strip().lower(): h for h in reader.fieldnames if h}
    missing = [col for col in REQUIRED_CSV_COLUMNS if col not in header_map]
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"CSV is missing required columns: {', '.join(missing)}",
        )

    raw_rows = []
    cleaned_rows = []
    issues = []
    seen_keys: set[tuple] = set()
    invalid_count = 0
    duplicate_count = 0

    for row_num, raw in enumerate(reader, start=2):
        if len(raw_rows) >= 500:
            break
        normalized = {col: (raw.get(header_map[col]) or "").strip() for col in REQUIRED_CSV_COLUMNS}
        raw_rows.append(normalized)

        machine_id = normalized["machine_id"]
        if not machine_id:
            invalid_count += 1
            issues.append({"row": row_num, "reason": "Missing machine_id"})
            continue

        parsed_vals: dict[str, float] = {}
        row_error = None
        for col, (lo, hi) in SENSOR_LIMITS.items():
            raw_val = normalized[col]
            if raw_val == "":
                row_error = f"Missing {col}"
                break
            try:
                num = float(raw_val)
            except ValueError:
                row_error = f"Non-numeric {col}: '{raw_val}'"
                break
            if not math.isfinite(num) or num < lo or num > hi:
                row_error = f"Out-of-range {col}: {num} (allowed {lo}–{hi})"
                break
            parsed_vals[col] = num

        if row_error:
            invalid_count += 1
            issues.append({"row": row_num, "machine_id": machine_id, "reason": row_error})
            continue

        dedupe_key = (
            machine_id.lower(),
            parsed_vals["temperature"],
            parsed_vals["vibration"],
            parsed_vals["pressure"],
            parsed_vals["voltage"],
            parsed_vals["rpm"],
        )
        if dedupe_key in seen_keys:
            duplicate_count += 1
            issues.append({"row": row_num, "machine_id": machine_id, "reason": "Duplicate sensor reading"})
            continue

        seen_keys.add(dedupe_key)
        cleaned_rows.append({"machine_id": machine_id, **parsed_vals})

    return {
        "raw_preview": raw_rows[:8],
        "cleaned_rows": cleaned_rows,
        "quality": {
            "raw_count": len(raw_rows),
            "valid_count": len(cleaned_rows),
            "invalid_count": invalid_count,
            "duplicate_count": duplicate_count,
            "pass_rate": round((len(cleaned_rows) / max(1, len(raw_rows))) * 100.0, 1),
        },
        "issues": issues[:20],
    }


@app.post("/api/batch/clean")
async def batch_clean_endpoint(file: UploadFile = File(...)) -> dict[str, Any]:
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Please upload a valid .csv file.")
    content = await file.read()
    if len(content) > 2 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="CSV file must be 2 MB or smaller.")
    try:
        text = content.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise HTTPException(status_code=400, detail="File must be UTF-8 encoded text.") from exc
    return _clean_csv_text(text)


@app.post("/api/batch/load-sample")
def batch_load_sample_endpoint() -> dict[str, Any]:
    if not SAMPLE_CSV_PATH.exists():
        raise HTTPException(status_code=404, detail="Sample CSV file not found.")
    return _clean_csv_text(SAMPLE_CSV_PATH.read_text(encoding="utf-8"))


@app.get("/api/sample-csv")
def download_sample_csv():
    if not SAMPLE_CSV_PATH.exists():
        raise HTTPException(status_code=404, detail="Sample CSV file not found.")
    return FileResponse(SAMPLE_CSV_PATH, media_type="text/csv", filename="sample_upload.csv")


@app.post("/api/batch/predict")
def batch_predict_endpoint(payload: BatchPredictInput) -> dict[str, Any]:
    if not payload.rows:
        raise HTTPException(status_code=400, detail="No valid rows supplied for batch prediction.")
    if len(payload.rows) > 500:
        raise HTTPException(status_code=400, detail="Maximum 500 rows per batch request.")

    raw_dicts = [row.model_dump() for row in payload.rows]
    predictions = predict_batch(raw_dicts)

    saved_count = 0
    if payload.save_records:
        for item in predictions:
            db.insert_prediction(
                machine_id=item["machine_id"],
                reading=item,
                result={
                    "probability": item["probability"],
                    "risk_score": item["risk_score"],
                    "risk_level": item["risk_level"],
                    "failure_mode": item["failure_mode"],
                    "mode_confidence": 0.0,
                    "estimated_rul_hours": item["estimated_rul_hours"],
                    "recommendation": item["recommendation"],
                    "factors": [],
                    "model_name": load_bundle().metrics["best_model_name"],
                },
                notes="Batch CSV prediction",
            )
            saved_count += 1

    summary = {
        "total": len(predictions),
        "Low": sum(1 for r in predictions if r["risk_level"] == "Low"),
        "Moderate": sum(1 for r in predictions if r["risk_level"] == "Moderate"),
        "High": sum(1 for r in predictions if r["risk_level"] == "High"),
        "Critical": sum(1 for r in predictions if r["risk_level"] == "Critical"),
        "saved_count": saved_count,
    }
    return {"summary": summary, "results": predictions}


@app.get("/api/alerts")
def list_alerts_endpoint(status: str = Query(default="all")) -> dict[str, Any]:
    all_alerts = db.list_alerts("all")
    filtered = db.list_alerts(status)
    counts = {
        "Open": sum(1 for a in all_alerts if a["status"] == "Open"),
        "Acknowledged": sum(1 for a in all_alerts if a["status"] == "Acknowledged"),
        "In progress": sum(1 for a in all_alerts if a["status"] == "In progress"),
        "Resolved": sum(1 for a in all_alerts if a["status"] == "Resolved"),
    }
    return {"counts": counts, "alerts": filtered}


@app.post("/api/alerts", status_code=201)
def create_alert_endpoint(payload: AlertCreateInput) -> dict[str, Any]:
    return db.insert_alert(
        machine_id=payload.machine_id,
        risk_score=payload.risk_score,
        risk_level=payload.risk_level,
        failure_mode=payload.failure_mode,
        assignee=payload.assignee,
        planned_date=payload.planned_date,
        notes=payload.notes,
    )


@app.patch("/api/alerts/{alert_id}")
def update_alert_endpoint(alert_id: str, payload: AlertUpdateInput) -> dict[str, Any]:
    updated = db.update_alert(alert_id, payload.model_dump(exclude_none=True))
    if not updated:
        raise HTTPException(status_code=404, detail="Alert not found.")
    return updated


@app.delete("/api/alerts/{alert_id}")
def delete_alert_endpoint(alert_id: str) -> dict[str, Any]:
    if not db.delete_alert(alert_id):
        raise HTTPException(status_code=404, detail="Alert not found.")
    return {"deleted": True, "id": alert_id}


@app.get("/api/history")
def list_history_endpoint(
    search: str = Query(default=""),
    risk_level: str = Query(default="all"),
    limit: int = Query(default=200, ge=1, le=1000),
) -> list[dict[str, Any]]:
    return db.list_predictions(search=search, risk_level=risk_level, limit=limit)


@app.delete("/api/history")
def clear_history_endpoint() -> dict[str, Any]:
    deleted = db.clear_predictions()
    return {"deleted_count": deleted}


@app.get("/api/model/metrics")
def model_metrics_endpoint() -> dict[str, Any]:
    bundle = load_bundle()
    return {
        **bundle.metrics,
        "roc_curves": bundle.roc_curves,
    }


@app.get("/api/model/threshold")
def model_threshold_endpoint(
    threshold: float = Query(default=0.5, ge=0.05, le=0.95),
    model_key: str | None = Query(default=None),
) -> dict[str, Any]:
    try:
        return evaluate_threshold(threshold=threshold, model_key=model_key)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# Serve frontend assets
app.mount("/css", StaticFiles(directory=str(FRONTEND_DIR / "css")), name="css")
app.mount("/js", StaticFiles(directory=str(FRONTEND_DIR / "js")), name="js")


@app.get("/{full_path:path}")
def serve_spa(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="API endpoint not found.")
    candidate = FRONTEND_DIR / full_path
    if full_path and candidate.is_file():
        return FileResponse(candidate)
    return FileResponse(FRONTEND_DIR / "index.html")
