# syntax=docker/dockerfile:1

FROM node:20-alpine AS web
WORKDIR /web

COPY package*.json ./
RUN npm install

COPY . .
# 空的 VITE_API_BASE 表示前端与 FastAPI 同源，使用 /api 和 /static。
ENV VITE_API_BASE=
RUN npm run build:web

FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PROJECT_ROOT=/app \
    DATABASE_PATH=/data/adoption.db \
    WEB_DIST_DIR=/app/web-dist \
    PORT=10000

WORKDIR /app/server

COPY server/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY server ./
COPY schema.sql alter.sql seed_real.sql /app/
COPY public /app/public
COPY --from=web /web/web-dist /app/web-dist

RUN mkdir -p /data

EXPOSE 10000

CMD ["sh", "-c", "python -m app.db_init && uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
