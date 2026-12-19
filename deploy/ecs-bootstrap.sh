#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/guijia-adoption-platform}"
REPO_URL="${REPO_URL:-https://github.com/xiaowang-xian/guijia-adoption-platform.git}"
APP_PORT="${APP_PORT:-8000}"

if [ "$(id -u)" -ne 0 ]; then
  echo "请使用 root 用户运行：sudo bash deploy/ecs-bootstrap.sh"
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "==> 安装 Docker Engine 与 Compose 插件"
  apt-get update
  apt-get install -y ca-certificates curl git openssl
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  ARCH="$(dpkg --print-architecture)"
  CODENAME="$(. /etc/os-release && echo "$VERSION_CODENAME")"
  echo "deb [arch=${ARCH} signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

SWAP_MB="$(free -m | awk '/^Swap:/ {print $2}')"
if [ "${SWAP_MB}" -lt 2048 ]; then
  echo "==> 增加 2GB swap，降低 2C2G 机器构建前端时 OOM 概率"
  if [ ! -f /swapfile ]; then
    fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
    chmod 600 /swapfile
    mkswap /swapfile
    swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
fi

if [ -d "${APP_DIR}/.git" ]; then
  echo "==> 更新代码：${APP_DIR}"
  git -C "${APP_DIR}" pull --ff-only
else
  echo "==> 克隆代码到 ${APP_DIR}"
  git clone "${REPO_URL}" "${APP_DIR}"
fi

cd "${APP_DIR}"
mkdir -p data

if [ ! -f .env ]; then
  echo "==> 生成 .env"
  {
    echo "AUTH_SECRET=$(openssl rand -hex 32)"
    echo "APP_PORT=${APP_PORT}"
    echo "ALLOW_DEV_LOGIN=true"
    echo "CORS_ORIGINS=*"
  } > .env
  chmod 600 .env
fi

echo "==> 构建并启动容器"
docker compose up -d --build

echo "==> 容器状态"
docker compose ps

echo "==> 等待健康检查"
for i in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" >/dev/null 2>&1; then
    echo "健康检查通过：http://127.0.0.1:${APP_PORT}/api/health"
    exit 0
  fi
  sleep 3
done

echo "服务尚未通过健康检查，请查看日志：docker compose logs --tail=100"
exit 1
