from __future__ import annotations

import json
import re
import sqlite3
from collections.abc import Iterator

from .config import BASE_DIR, SERVER_DIR, settings


def connect() -> sqlite3.Connection:
    settings.db_path.parent.mkdir(parents=True, exist_ok=True)
    # FastAPI 可能在线程池中创建依赖连接，再在 async 路由的事件循环中使用。
    # 每个请求独占一个连接，不会跨请求共享；关闭同线程校验可避免这种框架调度导致的误报。
    conn = sqlite3.connect(settings.db_path, check_same_thread=False, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 30000")
    return conn


def get_db() -> Iterator[sqlite3.Connection]:
    conn = connect()
    try:
        yield conn
    finally:
        conn.close()


def _existing_columns(conn: sqlite3.Connection, table: str) -> set[str]:
    rows = conn.execute(f"PRAGMA table_info({table})").fetchall()
    return {row["name"] for row in rows}


def _apply_alter_script(conn: sqlite3.Connection, sql_path) -> None:
    if not sql_path.exists():
        return
    sql = sql_path.read_text(encoding="utf-8")
    pattern = re.compile(
        r"ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+(\w+)",
        re.IGNORECASE,
    )
    for statement in sql.split(";"):
        match = pattern.search(statement)
        if not match:
            continue
        table, column = match.group(1), match.group(2)
        if column not in _existing_columns(conn, table):
            conn.execute(statement)


DEFAULT_HOME_CONTENT = {
    "kicker": "ADOPT · DON'T SHOP — VOL.07",
    "title_line1": "给流浪的它，\n一个",
    "title_accent": "家",
    "title_line2": "。",
    "subtitle": "真实救助档案 · 七维加权智能匹配 · 先审后发全程可追溯。我们用设计与算法，让每一次领养都透明、高效、有温度。",
    "primary_cta": "浏览待领养",
    "secondary_cta": "智能匹配",
    "notice": "",
    "featured_animal_id": None,
}


def seed_site_content(conn: sqlite3.Connection) -> None:
    conn.execute(
        "INSERT OR IGNORE INTO site_content(key, value) VALUES('home', ?)",
        (json.dumps(DEFAULT_HOME_CONTENT, ensure_ascii=False),),
    )


def backfill_article_summaries(conn: sqlite3.Connection) -> None:
    conn.execute(
        """
        UPDATE article
        SET summary = substr(
            replace(replace(trim(coalesce(NULLIF(body, ''), content)), char(13), ' '), char(10), ' '),
            1,
            120
        )
        WHERE trim(coalesce(summary, '')) = ''
          AND trim(coalesce(body, content, '')) <> ''
        """
    )


def ensure_schema() -> None:
    conn = connect()
    try:
        conn.executescript((BASE_DIR / "schema.sql").read_text(encoding="utf-8"))
        _apply_alter_script(conn, BASE_DIR / "alter.sql")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_app_followup_due "
            "ON adoption_application(status, next_followup_at)"
        )
        seed_site_content(conn)
        backfill_article_summaries(conn)
        conn.commit()
    finally:
        conn.close()


def init_db(seed_demo: bool = True, seed_real_data: bool = True) -> None:
    ensure_schema()
    conn = connect()
    try:
        animal_count = conn.execute("SELECT COUNT(*) AS c FROM animal").fetchone()["c"]
        seed_real = BASE_DIR / "seed_real.sql"
        if seed_real_data and animal_count == 0 and seed_real.exists():
            conn.executescript(seed_real.read_text(encoding="utf-8"))

        if seed_demo:
            demo_sql = SERVER_DIR / "sql" / "local_demo.sql"
            if demo_sql.exists():
                conn.executescript(demo_sql.read_text(encoding="utf-8"))
        conn.commit()
    finally:
        conn.close()
