FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PROJECT_ROOT=/app/project \
    DATABASE_PATH=/data/adoption.db

WORKDIR /app/server

COPY server/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY server ./
COPY schema.sql seed_real.sql alter.sql /app/project/
COPY public /app/project/public

RUN mkdir -p /data

EXPOSE 8000

CMD ["sh", "-c", "python -m app.db_init && uvicorn app.main:app --host 0.0.0.0 --port 8000"]
