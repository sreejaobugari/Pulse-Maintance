"""PulseMaint — Central configuration and path constants."""

from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
RAW_DATASET_PATH = DATA_DIR / "raw" / "sensor_history.csv"
SAMPLE_CSV_PATH = DATA_DIR / "sample_upload.csv"
FRONTEND_DIR = ROOT_DIR / "frontend"
DB_PATH = Path(__file__).resolve().parent / "pulsemaint.db"

APP_TITLE = "PulseMaint API"
APP_VERSION = "1.0.0"
APP_DESCRIPTION = (
    "End-to-end Intelligent Predictive Maintenance API powered by scikit-learn "
    "and SQLite persistence."
)

REQUIRED_CSV_COLUMNS = [
    "machine_id",
    "temperature",
    "vibration",
    "pressure",
    "voltage",
    "rpm",
]

SENSOR_LIMITS = {
    "temperature": (0.0, 250.0),
    "vibration": (0.0, 80.0),
    "pressure": (0.0, 50.0),
    "voltage": (0.0, 600.0),
    "rpm": (0.0, 12000.0),
}
