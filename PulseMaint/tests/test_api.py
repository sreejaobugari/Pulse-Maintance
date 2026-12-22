"""Integration tests for PulseMaint FastAPI endpoints."""

from fastapi.testclient import TestClient

from backend.main import app


def test_health_and_model_metrics():
    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["model_ready"] is True

        metrics = client.get("/api/model/metrics")
        assert metrics.status_code == 200
        body = metrics.json()
        assert "roc_curves" in body
        assert body["dataset"]["test_rows"] > 500


def test_threshold_endpoint_recalculates_confusion_matrix():
    with TestClient(app) as client:
        r_low = client.get("/api/model/threshold?threshold=0.2")
        r_high = client.get("/api/model/threshold?threshold=0.8")
        assert r_low.status_code == 200
        assert r_high.status_code == 200
        assert r_low.json()["recall"] >= r_high.json()["recall"]


def test_predict_and_batch_sample_flow():
    with TestClient(app) as client:
        pred = client.post(
            "/api/predict",
            json={
                "machine_id": "TEST-999",
                "temperature": 98.5,
                "vibration": 9.8,
                "pressure": 7.4,
                "voltage": 248.0,
                "rpm": 1720.0,
                "save_record": False,
            },
        )
        assert pred.status_code == 200
        data = pred.json()
        assert data["risk_level"] in ("High", "Critical")
        assert data["saved"] is False

        cleaned = client.post("/api/batch/load-sample")
        assert cleaned.status_code == 200
        c_data = cleaned.json()
        assert c_data["quality"]["valid_count"] > 0
        assert c_data["quality"]["duplicate_count"] >= 1
        assert c_data["quality"]["invalid_count"] >= 1

        scored = client.post(
            "/api/batch/predict",
            json={"rows": c_data["cleaned_rows"], "save_records": False},
        )
        assert scored.status_code == 200
        assert scored.json()["summary"]["total"] == c_data["quality"]["valid_count"]


def test_overview_and_telemetry():
    with TestClient(app) as client:
        ov = client.get("/api/overview")
        assert ov.status_code == 200
        assets = ov.json()["assets"]
        assert len(assets) >= 6

        tel = client.get(f"/api/telemetry/{assets[0]['machine_id']}?points=24")
        assert tel.status_code == 200
        assert len(tel.json()["series"]) == 24
