#!/usr/bin/env bash
set -euo pipefail

DATA_DIR="/opt/guijia/data"
BACKUP_DIR="/opt/guijia/backups/daily"
DB_PATH="${DATA_DIR}/adoption.db"
UPLOAD_DIR="${DATA_DIR}/uploads"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
TS="$(date +%Y%m%d-%H%M%S)"
DB_SNAP="${BACKUP_DIR}/adoption-${TS}.db"
ARCHIVE="${BACKUP_DIR}/guijia-${TS}.tar.gz"

mkdir -p "${BACKUP_DIR}"

# 使用 SQLite Online Backup API，避免直接复制 WAL 写入中的数据库。
/opt/guijia/venv/bin/python - "$DB_PATH" "$DB_SNAP" <<'PY'
import sqlite3
import sys

source_path, target_path = sys.argv[1], sys.argv[2]
source = sqlite3.connect(source_path)
target = sqlite3.connect(target_path)
try:
    source.backup(target)
finally:
    target.close()
    source.close()
PY

TAR_ARGS=(-czf "${ARCHIVE}" -C "${BACKUP_DIR}" "adoption-${TS}.db")
if [ -d "${UPLOAD_DIR}" ]; then
  TAR_ARGS+=(-C "${DATA_DIR}" "uploads")
fi
tar "${TAR_ARGS[@]}"
rm -f "${DB_SNAP}"

find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'guijia-*.tar.gz' -mtime "+${RETENTION_DAYS}" -delete

echo "[$(date '+%F %T')] backup ok: ${ARCHIVE}"
