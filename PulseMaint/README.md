# PulseMaint — Intelligent Predictive Maintenance System

**PulseMaint** is a complete, end-to-end AI Predictive Maintenance web application built with **Python (FastAPI + scikit-learn + SQLite)** and a modular **HTML/CSS/JavaScript** frontend.

It analyzes the 5 core industrial telemetry channels — **temperature (°C)**, **vibration (mm/s)**, **pressure (bar)**, **voltage (V)**, and **rotational speed (RPM)** — to predict equipment failures *before* unexpected downtime occurs.

---

## Key Capabilities

1. **Fleet Health Overview (`#overview`)**
   - Live Fleet Health Index, prediction counts, open alerts, and critical asset tracking.
   - Multi-sensor historical telemetry chart (switch machines & channels: Temp, Vib, Pressure, Voltage, RPM).
   - Risk distribution donut chart and prioritized maintenance queue.
2. **AI Failure Prediction Workbench (`#predict`)**
   - Real scikit-learn inference (not mock JS formulas!).
   - Returns **failure probability**, **risk tier** (`Low`, `Moderate`, `High`, `Critical`), **predicted failure mode**, **estimated Remaining Useful Life (RUL hours)**, **per-sensor contribution explainability**, and **recommended action**.
   - Preset scenarios, synchronized sliders + inputs, **What-If comparison delta**, and direct work-order scheduling.
3. **Batch CSV Pipeline (`#batch`)**
   - Upload any `.csv` file (or load the built-in sample containing healthy, critical, duplicate, and invalid rows).
   - Server-side validation reports exact row-level errors, duplicates, and pass rate.
   - Vectorized ML batch scoring + CSV export.
4. **Maintenance Alerts & Work Orders (`#alerts`)**
   - Persistent SQLite queue with status workflow (`Open → Acknowledged → In progress → Resolved`), technician assignment, planned date picker, and deletion.
5. **Prediction History Ledger (`#history`)**
   - Searchable, risk-filterable audit history with trend chart and CSV export.
6. **Asset Registry (`#assets`)**
   - Add, update, inspect, or remove monitored industrial equipment stored in SQLite.
7. **Model Evaluation & Live Threshold Lab (`#model`)**
   - Compares **Logistic Regression**, **Random Forest**, and **Gradient Boosting** on **1,440 held-out test rows from 6 unseen machines** (leak-free `GroupShuffleSplit` by `machine_id`).
   - Multi-model **ROC curves**, **feature importances**, and a **live threshold slider** that truly recalculates the confusion matrix, Accuracy, Precision, Recall, F1, and Specificity from saved test probabilities.

---

## Folder Structure (VS Code Ready)

```text
PulseMaint/
├── .vscode/                 # F5 launch configs, Python settings, recommended extensions
├── data/
│   ├── generate_dataset.py  # Physics-informed synthetic sensor data generator (5,760 rows, 24 machines)
│   ├── sample_upload.csv    # Ready-to-test CSV with clean, duplicate & invalid rows
│   └── raw/
│       └── sensor_history.csv
├── ml/
│   ├── features.py          # Shared domain feature engineering (thermal/vib excess, stress index)
│   ├── train.py             # Group-split training, comparison & artifact export
│   ├── predict.py           # Inference engine, failure mode classifier, RUL & live threshold eval
│   └── artifacts/           # Saved models (.joblib), metrics, ROC curves & test probabilities
├── backend/
│   ├── config.py            # Paths, sensor limits, app constants
│   ├── schemas.py           # Pydantic validation schemas
│   ├── database.py          # SQLite schema, initial fleet seeding & CRUD layer
│   └── main.py              # FastAPI REST API + static SPA server
├── frontend/
│   ├── index.html           # Semantic multi-view SPA shell
│   ├── css/
│   │   ├── tokens.css       # Design tokens (palette, typography, radii)
│   │   ├── layout.css       # Responsive sidebar shell & grids
│   │   └── components.css   # Cards, KPIs, badges, forms, tables, toasts
│   └── js/
│       ├── api.js           # REST API fetch wrapper
│       ├── charts.js        # Lightweight SVG chart builders
│       ├── utils.js         # Formatting, escaping, CSV export, toast notifications
│       ├── app.js           # Router & global status controller
│       └── views/           # One module per page (overview, predict, batch, alerts, history, assets, model)
├── tests/
│   ├── test_ml.py           # ML pipeline unit tests
│   └── test_api.py          # FastAPI integration tests
├── scripts/
│   ├── setup.sh             # Full one-command setup (macOS/Linux)
│   ├── run.sh               # Start server (macOS/Linux)
│   └── run.bat              # Start server (Windows)
├── docs/
│   └── ARCHITECTURE.md      # Deep-dive end-to-end architecture walkthrough
├── requirements.txt
└── README.md
```

---

## Quick Start in VS Code

1. Open the **`PulseMaint`** folder in VS Code (`File → Open Folder…`).
2. Open the integrated terminal and install dependencies (if using a fresh environment):
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate   # Windows: .venv\Scripts\activate
   pip install -r requirements.txt
   ```
3. *(Already pre-generated, or re-run anytime)* Generate the dataset and train the models:
   ```bash
   python data/generate_dataset.py
   python ml/train.py
   ```
4. Start the server (or simply press **F5** → *PulseMaint: Run FastAPI Server*):
   ```bash
   uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
   ```
5. Open **`http://127.0.0.1:8000`** in your browser.
   - Interactive Swagger API Docs: **`http://127.0.0.1:8000/docs`**

---

## Running Tests

```bash
pytest -v
```
