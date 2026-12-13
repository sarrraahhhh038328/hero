#!/usr/bin/env bash
# HERo демо: одна команда — venv, зависимости, сервер и бот вместе.
set -euo pipefail
cd "$(dirname "$0")"

PY="${PYTHON:-python3}"
if [ ! -x .venv/bin/python ]; then
  echo "Создаю виртуальное окружение .venv…"
  "$PY" -m venv .venv
fi

# Ставим зависимости только когда requirements.txt изменился
STAMP=.venv/.req.sha
SUM="$(sha256sum requirements.txt | cut -d' ' -f1)"
if [ ! -f "$STAMP" ] || [ "$(cat "$STAMP")" != "$SUM" ]; then
  echo "Устанавливаю зависимости…"
  .venv/bin/pip install -q --disable-pip-version-check -r requirements.txt
  echo "$SUM" > "$STAMP"
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Создан .env из .env.example (BOT_TOKEN пустой — режим DRY_RUN)."
fi

echo "Питч: http://localhost:${PORT:-8000}   Симуляция: http://localhost:${PORT:-8000}/sim   (остановить — Ctrl+C)"
exec .venv/bin/python app.py
