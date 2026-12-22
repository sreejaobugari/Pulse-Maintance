#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

echo "=== PulseMaint End-to-End Setup ==="
if [ ! -d ".venv" ]; then
  python3 -m venv .venv
fi

source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt

python data/generate_dataset.py
python ml/train.py

echo ""
echo "Setup complete! Run ./scripts/run.sh to start PulseMaint on http://127.0.0.1:8000"
