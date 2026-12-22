"""
PulseMaint — Pydantic Request & Response Schemas

Enforces strict input validation for sensor telemetry, batch operations,
assets, and maintenance alerts.
"""

from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field


class SensorReadingInput(BaseModel):
    machine_id: str = Field(..., min_length=1, max_length=60)
    temperature: float = Field(..., ge=0.0, le=250.0)
    vibration: float = Field(..., ge=0.0, le=80.0)
    pressure: float = Field(..., ge=0.0, le=50.0)
    voltage: float = Field(..., ge=0.0, le=600.0)
    rpm: float = Field(..., ge=0.0, le=12000.0)
    save_record: bool = True
    notes: str = Field(default="", max_length=300)


class AssetCreateInput(BaseModel):
    machine_id: str = Field(..., min_length=2, max_length=60)
    name: str = Field(..., min_length=2, max_length=80)
    machine_type: str = Field(..., min_length=2, max_length=60)
    zone: str = Field(..., min_length=2, max_length=60)
    temperature: float = Field(default=60.0, ge=0.0, le=250.0)
    vibration: float = Field(default=2.2, ge=0.0, le=80.0)
    pressure: float = Field(default=5.3, ge=0.0, le=50.0)
    voltage: float = Field(default=230.0, ge=0.0, le=600.0)
    rpm: float = Field(default=1480.0, ge=0.0, le=12000.0)
    operating_hours: float = Field(default=1200.0, ge=0.0)


class AlertCreateInput(BaseModel):
    machine_id: str = Field(..., min_length=1, max_length=60)
    risk_score: float = Field(..., ge=0.0, le=100.0)
    risk_level: Literal["Low", "Moderate", "High", "Critical"] = "Moderate"
    failure_mode: str = Field(default="Preventive Inspection", max_length=80)
    assignee: str = Field(default="Unassigned", max_length=80)
    planned_date: str = Field(default="", max_length=20)
    notes: str = Field(default="", max_length=400)


class AlertUpdateInput(BaseModel):
    status: Optional[Literal["Open", "Acknowledged", "In progress", "Resolved"]] = None
    assignee: Optional[str] = Field(default=None, max_length=80)
    planned_date: Optional[str] = Field(default=None, max_length=20)
    notes: Optional[str] = Field(default=None, max_length=400)


class BatchRow(BaseModel):
    machine_id: str
    temperature: float
    vibration: float
    pressure: float
    voltage: float
    rpm: float


class BatchPredictInput(BaseModel):
    rows: list[BatchRow]
    save_records: bool = False
