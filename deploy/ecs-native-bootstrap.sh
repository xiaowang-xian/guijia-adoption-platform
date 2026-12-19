#!/usr/bin/env bash
set -euo pipefail

APP_NAME="guijia"
APP_DIR="/opt/${APP_NAME}"
APP_HOME="${APP_DIR}/app"
DATA_DIR="${APP_DIR}/data"
VENV_DIR="${APP_DIR}/venv"
ENV_FILE="${APP_DIR}/${APP_NAME}.env"
SERVICE_FILE="/etc/systemd/system/${APP_NAME}.service"
RELEASE_ARCHIVE="${1:-/root/guijia-release.tar.gz}"
PIP_INDEX_URL="${PIP_INDEX_URL:-https://mirrors.aliyun.com/pypi/simple/}"

if [ "$(id -u)" -ne 0 ]; then
  echo "请使用 root 用户运行：bash deploy/ecs-native-bootstrap.sh"
  exit 1
fi

echo "==> 安装 Python 运行环境"
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y python3 python3-venv python3-pip curl tar

echo "==> 创建运行用户和目录"
if ! id "${APP_NAME}" >/dev/null 2>&1; then
  useradd --system --home-dir "${APP_DIR}" --shell /usr/sbin/nologin "${APP_NAME}"
fi
mkdir -p "${APP_HOME}" "${DATA_DIR}"

if [ -f "${RELEASE_ARCHIVE}" ]; then
  echo "==> 解压发布包：${RELEASE_ARCHIVE}"
  tar -xzf "${RELEASE_ARCHIVE}" -C "${APP_HOME}"
else
  echo "未找到发布包：${RELEASE_ARCHIVE}"
  exit 1
fi

echo "==> 创建 Python 虚拟环境并安装依赖"
python3 -m venv "${VENV_DIR}"
"${VENV_DIR}/bin/pip" install --upgrade pip -i "${PIP_INDEX_URL}"
"${VENV_DIR}/bin/pip" install -r "${APP_HOME}/server/requirements.txt" -i "${PIP_INDEX_URL}"

if [ ! -f "${ENV_FILE}" ]; then
  echo "==> 生成环境变量文件"
  AUTH_SECRET_VALUE="$(openssl rand -hex 32)"
  cat > "${ENV_FILE}" <<EOF
PROJECT_ROOT=${APP_HOME}
DATABASE_PATH=${DATA_DIR}/adoption.db
WEB_DIST_DIR=${APP_HOME}/web-dist
ALLOW_DEV_LOGIN=true
CORS_ORIGINS=*
AUTH_SECRET=${AUTH_SECRET_VALUE}
PYTHONUNBUFFERED=1
EOF
  chmod 600 "${ENV_FILE}"
else
  echo "==> 保留已有环境变量文件：${ENV_FILE}"
fi

chown -R "${APP_NAME}:${APP_NAME}" "${APP_DIR}"

echo "==> 安装 systemd 服务"
cat > "${SERVICE_FILE}" <<EOF
[Unit]
Description=Guijia Adoption Platform
After=network.target

[Service]
Type=simple
User=${APP_NAME}
Group=${APP_NAME}
WorkingDirectory=${APP_HOME}/server
EnvironmentFile=${ENV_FILE}
ExecStartPre=${VENV_DIR}/bin/python -m app.db_init
ExecStart=${VENV_DIR}/bin/uvicorn app.main:app --host 0.0.0.0 --port 80
Restart=always
RestartSec=3
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable "${APP_NAME}" >/dev/null
systemctl restart "${APP_NAME}"

echo "==> 等待健康检查"
for i in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1/api/health" >/dev/null 2>&1; then
    echo "健康检查通过：http://127.0.0.1/api/health"
    systemctl --no-pager --full status "${APP_NAME}" | sed -n '1,12p'
    exit 0
  fi
  sleep 2
done

echo "服务未通过健康检查，最近日志如下："
journalctl -u "${APP_NAME}" --no-pager -n 100
exit 1
