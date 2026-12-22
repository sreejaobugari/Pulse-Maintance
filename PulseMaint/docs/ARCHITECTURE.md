# PulseMaint — End-to-End System Architecture

## 1. Data-to-Decision Flow

```text
data/generate_dataset.py
        │  (24 machines × 240 readings = 5,760 rows)
        ▼
data/raw/sensor_history.csv
        │
        ▼
ml/features.py  ──►  12 engineered features (5 raw + 7 stress/deviation terms)
        │
        ▼
ml/train.py  ──►  GroupShuffleSplit by machine_id (18 train / 6 unseen test)
        │         ├─ LogisticRegression (StandardScaler pipeline)
        │         ├─ RandomForestClassifier (balanced class weights)
        │         ├─ GradientBoostingClassifier
        │         └─ Multi-class RandomForest failure-mode classifier
        ▼
ml/artifacts/
        ├─ best_model.joblib
        ├─ mode_model.joblib
        ├─ model_metrics.json
        ├─ roc_curves.json
        └─ test_predictions.json  (powers live threshold slider!)
        │
        ▼
backend/main.py (FastAPI)  ◄──►  backend/database.py (SQLite: assets, predictions, alerts)
        │
        ▼
frontend/ (Modular ES modules, pure CSS design tokens, custom SVG charts)
```

## 2. Feature Engineering (`ml/features.py`)

In addition to the 5 raw sensor channels (`temperature`, `vibration`, `pressure`, `voltage`, `rpm`), PulseMaint derives 7 physically meaningful features:

| Feature | Formula | Purpose |
| :--- | :--- | :--- |
| `temp_excess` | `max(0, temp - 60)` | Captures overheating above nominal baseline |
| `vib_excess` | `max(0, vib - 2.2)` | Captures bearing looseness & wear amplitude |
| `pressure_dev` | `abs(pressure - 5.3)` | Captures both cavitation drops and surge spikes |
| `voltage_dev` | `abs(voltage - 230)` | Captures supply sags and over-voltage faults |
| `rpm_dev` | `abs(rpm - 1480)` | Captures slip, overload, and overspeed |
| `thermal_vib_index` | `(temp_excess/30) * (vib_excess/5)` | Interaction term for compounding mechanical wear |
| `mech_stress_score` | Weighted normalized sum | Holistic scalar stress indicator |

## 3. Why Group-Aware Splitting Matters

Industrial time-series rows from the same machine are correlated. A naive random row split leaks a machine's baseline behavior into both training and test sets, artificially inflating accuracy.

`ml/train.py` uses **`GroupShuffleSplit(test_size=0.25)` grouped by `machine_id`**, guaranteeing that evaluation metrics reflect generalization to **6 completely unseen machines**.

## 4. REST API Endpoints

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Backend and model readiness check |
| `GET` | `/api/overview` | Fleet KPIs, scored assets, priority queue, recent scans |
| `GET / POST / DELETE` | `/api/assets` | Asset registry CRUD |
| `GET` | `/api/telemetry/{machine_id}` | Historical sensor time-series |
| `POST` | `/api/predict` | Single-reading ML inference + optional SQLite save & alert |
| `POST` | `/api/batch/clean` | CSV upload validation & deduplication |
| `POST` | `/api/batch/load-sample` | Load built-in sample CSV through cleaning pipeline |
| `POST` | `/api/batch/predict` | Vectorized batch ML scoring |
| `GET / POST / PATCH / DELETE` | `/api/alerts` | Maintenance alert & work-order workflow |
| `GET / DELETE` | `/api/history` | Search/filter/clear prediction audit history |
| `GET` | `/api/model/metrics` | Multi-model metrics, feature importances & ROC curves |
| `GET` | `/api/model/threshold` | Live confusion matrix & metrics at any threshold |
