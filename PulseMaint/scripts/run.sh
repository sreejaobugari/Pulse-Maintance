#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -d ".venv" ]; then
  source .venv/bin/activate
fi

if [ ! -f "ml/artifacts/best_model.joblib" ]; then
  echo "Model artifacts missing — generating dataset and training models..."
  python3 data/generate_dataset.py
  python3 ml/train.py
fi

echo "Starting PulseMaint at http://127.0.0.1:8000 ..."
exec uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
