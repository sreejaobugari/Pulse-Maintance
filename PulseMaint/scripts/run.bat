@echo off
cd /d "%~dp0\.."

if not exist ".venv\Scripts\activate.bat" (
  echo Creating virtual environment...
  python -m venv .venv
  call .venv\Scripts\activate.bat
  pip install -r requirements.txt
) else (
  call .venv\Scripts\activate.bat
)

if not exist "ml\artifacts\best_model.joblib" (
  echo Generating dataset and training ML models...
  python data\generate_dataset.py
  python ml\train.py
)

echo Starting PulseMaint at http://127.0.0.1:8000 ...
uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
