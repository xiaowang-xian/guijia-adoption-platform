from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..database import DEFAULT_HOME_CONTENT, get_db
from ..security import require_roles

router = APIRouter(prefix="/api", tags=["首页内容管理"])


class HomeContentPayload(BaseModel):
    kicker: str = Field(default="", max_length=120)
    title_line1: str = Field(default="", max_length=80)
    title_accent: str = Field(default="", max_length=40)
    title_line2: str = Field(default="", max_length=80)
    subtitle: str = Field(default="", max_length=500)
    primary_cta: str = Field(default="浏览待领养", max_length=30)
    secondary_cta: str = Field(default="智能匹配", max_length=30)
    notice: str = Field(default="", max_length=300)
    featured_animal_id: int | None = None


class ArticlePayload(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    category: str = Field(default="平台公告", max_length=40)
    summary: str = Field(default="", max_length=500)
    body: str = Field(default="", max_length=20000)
    cover: str = Field(default="", max_length=500)
    read_min: int = Field(default=5, ge=1, le=120)
    top: bool = False
    status: str = Field(default="published", pattern="^(published|draft)$")


def _load_home(db) -> dict:
    row = db.execute("SELECT value FROM site_content WHERE key='home'").fetchone()
    content = dict(DEFAULT_HOME_CONTENT)
    if row:
        try:
            stored = json.loads(row["value"])
            if isinstance(stored, dict):
                content.update(stored)
        except json.JSONDecodeError:
            pass
    return content


@router.get("/site-content")
def get_site_content(db=Depends(get_db)):
    return _load_home(db)


@router.put("/admin/site-content")
def update_site_content(
    payload: HomeContentPayload,
    admin=Depends(require_roles("admin")),
    db=Depends(get_db),
):
    if payload.featured_animal_id is not None:
        animal = db.execute(
            "SELECT id FROM animal WHERE id=? AND status='available'",
            (payload.featured_animal_id,),
        ).fetchone()
        if animal is None:
            raise HTTPException(status_code=400, detail="精选动物不存在或尚未上架")

    value = json.dumps(payload.model_dump(), ensure_ascii=False)
    db.execute(
        """
        INSERT INTO site_content(key, value, updated_at)
        VALUES('home', ?, CURRENT_TIMESTAMP)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP
        """,
        (value,),
    )
    db.commit()
    return {"ok": True, "content": payload.model_dump()}


@router.get("/admin/articles")
def admin_list_articles(
    admin=Depends(require_roles("admin")),
    db=Depends(get_db),
):
    rows = db.execute(
        "SELECT * FROM article ORDER BY top DESC, id DESC LIMIT 200"
    ).fetchall()
    return [dict(row) for row in rows]


@router.post("/admin/articles", status_code=201)
def create_article(
    payload: ArticlePayload,
    admin=Depends(require_roles("admin")),
    db=Depends(get_db),
):
    body = payload.body or payload.summary
    cursor = db.execute(
        """
        INSERT INTO article(category, title, content, summary, body, cover, read_min, top, status)
        VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            payload.category,
            payload.title,
            body,
            payload.summary,
            body,
            payload.cover,
            payload.read_min,
            int(payload.top),
            payload.status,
        ),
    )
    db.commit()
    row = db.execute("SELECT * FROM article WHERE id=?", (cursor.lastrowid,)).fetchone()
    return dict(row)


@router.put("/admin/articles/{article_id}")
def update_article(
    article_id: int,
    payload: ArticlePayload,
    admin=Depends(require_roles("admin")),
    db=Depends(get_db),
):
    exists = db.execute("SELECT id FROM article WHERE id=?", (article_id,)).fetchone()
    if exists is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    body = payload.body or payload.summary
    db.execute(
        """
        UPDATE article
        SET category=?, title=?, content=?, summary=?, body=?, cover=?,
            read_min=?, top=?, status=?
        WHERE id=?
        """,
        (
            payload.category,
            payload.title,
            body,
            payload.summary,
            body,
            payload.cover,
            payload.read_min,
            int(payload.top),
            payload.status,
            article_id,
        ),
    )
    db.commit()
    row = db.execute("SELECT * FROM article WHERE id=?", (article_id,)).fetchone()
    return dict(row)


@router.delete("/admin/articles/{article_id}")
def delete_article(
    article_id: int,
    admin=Depends(require_roles("admin")),
    db=Depends(get_db),
):
    cursor = db.execute("DELETE FROM article WHERE id=?", (article_id,))
    if cursor.rowcount == 0:
        raise HTTPException(status_code=404, detail="文章不存在")
    db.commit()
    return {"ok": True}
