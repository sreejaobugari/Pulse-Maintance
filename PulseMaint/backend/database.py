"""
PulseMaint — SQLite Database Layer

Manages persistent storage for:
  - assets       : registered industrial machines and latest sensor state
  - predictions  : historical AI failure predictions with full explainability JSON
  - alerts       : risk-prioritized maintenance work orders and status workflow
"""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from backend.config import DB_PATH

DEFAULT_ASSETS = [
    {
        "machine_id": "MOTOR-101",
        "name": "Primary Induction Drive",
        "machine_type": "Induction Motor",
        "zone": "Line A — North",
        "temperature": 58.2,
        "vibration": 2.1,
        "pressure": 5.2,
        "voltage": 230.4,
        "rpm": 1455.0,
        "operating_hours": 1420.0,
    },
    {
        "machine_id": "PUMP-102",
        "name": "Coolant Hydraulic Pump",
        "machine_type": "Hydraulic Pump",
        "zone": "Line B — Assembly",
        "temperature": 77.8,
        "vibration": 5.6,
        "pressure": 6.1,
        "voltage": 223.5,
        "rpm": 1540.0,
        "operating_hours": 2680.0,
    },
    {
        "machine_id": "COMP-103",
        "name": "Main Air Compressor",
        "machine_type": "Rotary Compressor",
        "zone": "Line C — Utilities",
        "temperature": 102.6,
        "vibration": 10.9,
        "pressure": 7.6,
        "voltage": 248.2,
        "rpm": 1735.0,
        "operating_hours": 3910.0,
    },
    {
        "machine_id": "TURB-104",
        "name": "Auxiliary Gas Turbine",
        "machine_type": "Gas Turbine",
        "zone": "Line D — Finishing",
        "temperature": 63.5,
        "vibration": 2.8,
        "pressure": 5.4,
        "voltage": 229.1,
        "rpm": 1482.0,
        "operating_hours": 1890.0,
    },
    {
        "machine_id": "SPINDLE-105",
        "name": "High-Speed CNC Spindle",
        "machine_type": "CNC Spindle",
        "zone": "Line A — North",
        "temperature": 84.4,
        "vibration": 6.8,
        "pressure": 5.7,
        "voltage": 212.0,
        "rpm": 1625.0,
        "operating_hours": 3140.0,
    },
    {
        "machine_id": "DRIVE-106",
        "name": "Packaging Conveyor Drive",
        "machine_type": "Conveyor Drive",
        "zone": "Line B — Assembly",
        "temperature": 60.1,
        "vibration": 2.4,
        "pressure": 5.1,
        "voltage": 231.0,
        "rpm": 1468.0,
        "operating_hours": 1155.0,
    },
]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    conn = sqlite3.connect(str(db_path or DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: Path | None = None) -> None:
    """Create tables if absent and seed initial fleet assets."""
    conn = get_connection(db_path)
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS assets (
                machine_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                machine_type TEXT NOT NULL,
                zone TEXT NOT NULL,
                temperature REAL NOT NULL,
                vibration REAL NOT NULL,
                pressure REAL NOT NULL,
                voltage REAL NOT NULL,
                rpm REAL NOT NULL,
                operating_hours REAL NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS predictions (
                id TEXT PRIMARY KEY,
                machine_id TEXT NOT NULL,
                temperature REAL NOT NULL,
                vibration REAL NOT NULL,
                pressure REAL NOT NULL,
                voltage REAL NOT NULL,
                rpm REAL NOT NULL,
                probability REAL NOT NULL,
                risk_score REAL NOT NULL,
                risk_level TEXT NOT NULL,
                failure_mode TEXT NOT NULL,
                mode_confidence REAL NOT NULL,
                estimated_rul_hours INTEGER NOT NULL,
                recommendation TEXT NOT NULL,
                factors_json TEXT NOT NULL,
                model_name TEXT NOT NULL,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS alerts (
                id TEXT PRIMARY KEY,
                machine_id TEXT NOT NULL,
                risk_score REAL NOT NULL,
                risk_level TEXT NOT NULL,
                failure_mode TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'Open',
                assignee TEXT NOT NULL DEFAULT 'Unassigned',
                planned_date TEXT NOT NULL DEFAULT '',
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )

        existing_count = conn.execute("SELECT COUNT(*) FROM assets").fetchone()[0]
        if existing_count == 0:
            now = utc_now_iso()
            for asset in DEFAULT_ASSETS:
                conn.execute(
                    """
                    INSERT INTO assets (
                        machine_id, name, machine_type, zone,
                        temperature, vibration, pressure, voltage, rpm,
                        operating_hours, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        asset["machine_id"],
                        asset["name"],
                        asset["machine_type"],
                        asset["zone"],
                        asset["temperature"],
                        asset["vibration"],
                        asset["pressure"],
                        asset["voltage"],
                        asset["rpm"],
                        asset["operating_hours"],
                        now,
                    ),
                )
        conn.commit()
    finally:
        conn.close()


def seed_initial_predictions_and_alerts(predict_fn, db_path: Path | None = None) -> None:
    """Seed baseline predictions and alerts for default fleet if history is empty."""
    conn = get_connection(db_path)
    try:
        pred_count = conn.execute("SELECT COUNT(*) FROM predictions").fetchone()[0]
        if pred_count > 0:
            return
        assets = [dict(r) for r in conn.execute("SELECT * FROM assets ORDER BY machine_id").fetchall()]
    finally:
        conn.close()

    for asset in assets:
        pred = predict_fn(
            {
                "temperature": asset["temperature"],
                "vibration": asset["vibration"],
                "pressure": asset["pressure"],
                "voltage": asset["voltage"],
                "rpm": asset["rpm"],
            }
        )
        insert_prediction(asset["machine_id"], asset, pred, notes="Initial baseline scan", db_path=db_path)
        if pred["risk_score"] >= 35.0:
            insert_alert(
                machine_id=asset["machine_id"],
                risk_score=pred["risk_score"],
                risk_level=pred["risk_level"],
                failure_mode=pred["failure_mode"],
                assignee="A. Patel" if pred["risk_level"] == "Critical" else "Unassigned",
                planned_date="",
                notes=pred["recommendation"],
                db_path=db_path,
            )


def list_assets(db_path: Path | None = None) -> list[dict[str, Any]]:
    conn = get_connection(db_path)
    try:
        rows = conn.execute("SELECT * FROM assets ORDER BY machine_id").fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def get_asset(machine_id: str, db_path: Path | None = None) -> dict[str, Any] | None:
    conn = get_connection(db_path)
    try:
        row = conn.execute("SELECT * FROM assets WHERE machine_id = ?", (machine_id,)).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def upsert_asset(data: dict[str, Any], db_path: Path | None = None) -> dict[str, Any]:
    now = utc_now_iso()
    conn = get_connection(db_path)
    try:
        conn.execute(
            """
            INSERT INTO assets (
                machine_id, name, machine_type, zone,
                temperature, vibration, pressure, voltage, rpm,
                operating_hours, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(machine_id) DO UPDATE SET
                name = excluded.name,
                machine_type = excluded.machine_type,
                zone = excluded.zone,
                temperature = excluded.temperature,
                vibration = excluded.vibration,
                pressure = excluded.pressure,
                voltage = excluded.voltage,
                rpm = excluded.rpm,
                operating_hours = excluded.operating_hours,
                updated_at = excluded.updated_at
            """,
            (
                data["machine_id"].strip(),
                data["name"].strip(),
                data["machine_type"].strip(),
                data["zone"].strip(),
                float(data["temperature"]),
                float(data["vibration"]),
                float(data["pressure"]),
                float(data["voltage"]),
                float(data["rpm"]),
                float(data.get("operating_hours", 0.0)),
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM assets WHERE machine_id = ?", (data["machine_id"].strip(),)).fetchone()
        return dict(row)
    finally:
        conn.close()


def delete_asset(machine_id: str, db_path: Path | None = None) -> bool:
    conn = get_connection(db_path)
    try:
        cur = conn.execute("DELETE FROM assets WHERE machine_id = ?", (machine_id,))
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


def update_asset_reading(machine_id: str, reading: dict[str, Any], db_path: Path | None = None) -> None:
    conn = get_connection(db_path)
    try:
        conn.execute(
            """
            UPDATE assets
            SET temperature = ?, vibration = ?, pressure = ?, voltage = ?, rpm = ?, updated_at = ?
            WHERE machine_id = ?
            """,
            (
                float(reading["temperature"]),
                float(reading["vibration"]),
                float(reading["pressure"]),
                float(reading["voltage"]),
                float(reading["rpm"]),
                utc_now_iso(),
                machine_id,
            ),
        )
        conn.commit()
    finally:
        conn.close()


def _format_prediction_row(row: sqlite3.Row) -> dict[str, Any]:
    from datetime import timedelta

    item = dict(row)
    item["factors"] = json.loads(item.pop("factors_json", "[]"))
    rul_hours = int(item.get("estimated_rul_hours", 0))
    item["estimated_rul_days"] = round(rul_hours / 24.0, 1)
    item["countdown_days"] = rul_hours // 24
    item["countdown_hours"] = rul_hours % 24
    try:
        created = datetime.fromisoformat(item["created_at"])
        item["estimated_failure_date"] = (created + timedelta(hours=rul_hours)).isoformat()
    except (KeyError, TypeError, ValueError):
        item["estimated_failure_date"] = ""
    return item


def insert_prediction(
    machine_id: str,
    reading: dict[str, Any],
    result: dict[str, Any],
    notes: str = "",
    db_path: Path | None = None,
) -> dict[str, Any]:
    pid = str(uuid4())
    now = utc_now_iso()
    conn = get_connection(db_path)
    try:
        conn.execute(
            """
            INSERT INTO predictions (
                id, machine_id, temperature, vibration, pressure, voltage, rpm,
                probability, risk_score, risk_level, failure_mode, mode_confidence,
                estimated_rul_hours, recommendation, factors_json, model_name, notes, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                pid,
                machine_id,
                float(reading["temperature"]),
                float(reading["vibration"]),
                float(reading["pressure"]),
                float(reading["voltage"]),
                float(reading["rpm"]),
                float(result["probability"]),
                float(result["risk_score"]),
                result["risk_level"],
                result["failure_mode"],
                float(result.get("mode_confidence", 0.0)),
                int(result["estimated_rul_hours"]),
                result["recommendation"],
                json.dumps(result.get("factors", [])),
                result.get("model_name", "PulseMaint Model"),
                notes or "",
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM predictions WHERE id = ?", (pid,)).fetchone()
        return _format_prediction_row(row)
    finally:
        conn.close()


def list_predictions(
    search: str = "",
    risk_level: str = "all",
    limit: int = 200,
    db_path: Path | None = None,
) -> list[dict[str, Any]]:
    query = "SELECT * FROM predictions WHERE 1=1"
    params: list[Any] = []
    if search.strip():
        query += " AND (LOWER(machine_id) LIKE ? OR LOWER(failure_mode) LIKE ?)"
        like = f"%{search.strip().lower()}%"
        params.extend([like, like])
    if risk_level and risk_level != "all":
        query += " AND risk_level = ?"
        params.append(risk_level)
    query += " ORDER BY created_at DESC LIMIT ?"
    params.append(max(1, min(limit, 1000)))

    conn = get_connection(db_path)
    try:
        rows = conn.execute(query, params).fetchall()
        return [_format_prediction_row(r) for r in rows]
    finally:
        conn.close()


def clear_predictions(db_path: Path | None = None) -> int:
    conn = get_connection(db_path)
    try:
        cur = conn.execute("DELETE FROM predictions")
        conn.commit()
        return cur.rowcount
    finally:
        conn.close()


def insert_alert(
    machine_id: str,
    risk_score: float,
    risk_level: str,
    failure_mode: str,
    assignee: str = "Unassigned",
    planned_date: str = "",
    notes: str = "",
    db_path: Path | None = None,
) -> dict[str, Any]:
    aid = str(uuid4())
    now = utc_now_iso()
    conn = get_connection(db_path)
    try:
        conn.execute(
            """
            INSERT INTO alerts (
                id, machine_id, risk_score, risk_level, failure_mode,
                status, assignee, planned_date, notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 'Open', ?, ?, ?, ?, ?)
            """,
            (
                aid,
                machine_id,
                float(risk_score),
                risk_level,
                failure_mode,
                assignee.strip() or "Unassigned",
                planned_date.strip(),
                notes.strip(),
                now,
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM alerts WHERE id = ?", (aid,)).fetchone()
        return dict(row)
    finally:
        conn.close()


def list_alerts(status: str = "all", db_path: Path | None = None) -> list[dict[str, Any]]:
    query = "SELECT * FROM alerts"
    params: list[Any] = []
    if status and status != "all":
        query += " WHERE status = ?"
        params.append(status)
    query += " ORDER BY risk_score DESC, created_at DESC"
    conn = get_connection(db_path)
    try:
        rows = conn.execute(query, params).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def update_alert(alert_id: str, updates: dict[str, Any], db_path: Path | None = None) -> dict[str, Any] | None:
    allowed = {"status", "assignee", "planned_date", "notes"}
    fields = {k: v for k, v in updates.items() if k in allowed and v is not None}
    if not fields:
        conn = get_connection(db_path)
        try:
            row = conn.execute("SELECT * FROM alerts WHERE id = ?", (alert_id,)).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()

    fields["updated_at"] = utc_now_iso()
    assignments = ", ".join(f"{k} = ?" for k in fields.keys())
    values = list(fields.values()) + [alert_id]
    conn = get_connection(db_path)
    try:
        cur = conn.execute(f"UPDATE alerts SET {assignments} WHERE id = ?", values)
        conn.commit()
        if cur.rowcount == 0:
            return None
        row = conn.execute("SELECT * FROM alerts WHERE id = ?", (alert_id,)).fetchone()
        return dict(row)
    finally:
        conn.close()


def delete_alert(alert_id: str, db_path: Path | None = None) -> bool:
    conn = get_connection(db_path)
    try:
        cur = conn.execute("DELETE FROM alerts WHERE id = ?", (alert_id,))
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()
