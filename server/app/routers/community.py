from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..database import get_db
from ..security import current_user, require_roles
from ..services import animal_service

router = APIRouter(prefix="/api", tags=["资讯线索通知与审核"])


class LeadCreate(BaseModel):
    category: str = Field(default="救助咨询", max_length=32)
    urgency: Literal["普通", "紧急", "危急"] = "普通"
    city: str = Field(default="西安", max_length=64)
    address: str = Field(min_length=1, max_length=200)
    descr: str = Field(default="", max_length=1000)


class ReviewDecision(BaseModel):
    approved: bool
    reason: str | None = Field(default=None, max_length=500)


def _notify(db, user_id: str, event: str, biz_id: int) -> None:
    db.execute(
        "INSERT INTO notification(user_id, event, biz_id, read) VALUES(?, ?, ?, 0)",
        (user_id, event, biz_id),
    )


@router.get("/organizations")
def list_organizations(db=Depends(get_db)):
    rows = db.execute("SELECT * FROM organization ORDER BY id").fetchall()
    return [dict(row) for row in rows]


@router.get("/articles")
def list_articles(db=Depends(get_db)):
    rows = db.execute(
        """
        SELECT * FROM article
        WHERE status = 'published'
        ORDER BY top DESC, id
        """
    ).fetchall()
    return [dict(row) for row in rows]


@router.get("/articles/{article_id}")
def get_article(article_id: int, db=Depends(get_db)):
    row = db.execute(
        "SELECT * FROM article WHERE id = ? AND status = 'published'",
        (article_id,),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="文章不存在或未发布")
    db.execute("UPDATE article SET views = views + 1 WHERE id = ?", (article_id,))
    db.commit()
    return dict(row)


@router.get("/leads")
def list_leads(db=Depends(get_db)):
    rows = db.execute(
        """
        SELECT * FROM rescue_lead
        WHERE status IN ('approved', 'claimed', 'processing', 'resolved')
        ORDER BY CASE urgency WHEN '危急' THEN 0 WHEN '紧急' THEN 1 ELSE 2 END, id DESC
        """
    ).fetchall()
    return [dict(row) for row in rows]


@router.post("/leads", status_code=201)
def create_lead(
    payload: LeadCreate,
    user=Depends(current_user),
    db=Depends(get_db),
):
    cursor = db.execute(
        """
        INSERT INTO rescue_lead(user_id, category, urgency, city, address, descr, status)
        VALUES (?, ?, ?, ?, ?, ?, 'pending')
        """,
        (
            user["user_id"],
            payload.category,
            payload.urgency,
            payload.city,
            payload.address,
            payload.descr,
        ),
    )
    lead_id = cursor.lastrowid
    db.execute(
        "INSERT INTO review_record(target_type, target_id, status) VALUES('lead', ?, 'pending')",
        (lead_id,),
    )
    db.commit()
    row = db.execute("SELECT * FROM rescue_lead WHERE id = ?", (lead_id,)).fetchone()
    return dict(row)


@router.post("/leads/{lead_id}/claim")
def claim_lead(
    lead_id: int,
    staff=Depends(require_roles("org", "admin")),
    db=Depends(get_db),
):
    org = db.execute(
        "SELECT id FROM organization WHERE user_id = ? AND status = 'approved' LIMIT 1",
        (staff["user_id"],),
    ).fetchone()
    if org is None:
        org = db.execute(
            "SELECT id FROM organization WHERE status = 'approved' ORDER BY id LIMIT 1"
        ).fetchone()
    org_id = org["id"] if org else 1

    cursor = db.execute(
        """
        UPDATE rescue_lead
        SET status = 'claimed', org_id = ?
        WHERE id = ? AND status = 'approved'
        """,
        (org_id, lead_id),
    )
    if cursor.rowcount == 0:
        exists = db.execute("SELECT id FROM rescue_lead WHERE id = ?", (lead_id,)).fetchone()
        if exists is None:
            raise HTTPException(status_code=404, detail="线索不存在")
        raise HTTPException(status_code=409, detail="线索已被认领或当前不可认领")

    lead = db.execute("SELECT user_id FROM rescue_lead WHERE id = ?", (lead_id,)).fetchone()
    if lead and lead["user_id"]:
        _notify(db, lead["user_id"], "lead_claimed", lead_id)
    db.commit()
    return {"ok": True, "id": lead_id, "status": "claimed", "org_id": org_id}


@router.get("/notifications")
def list_notifications(user=Depends(current_user), db=Depends(get_db)):
    rows = db.execute(
        """
        SELECT * FROM notification WHERE user_id = ?
        ORDER BY id DESC LIMIT 20
        """,
        (user["user_id"],),
    ).fetchall()
    return [dict(row) for row in rows]


@router.post("/notifications/{notification_id}/read")
def read_notification(
    notification_id: int,
    user=Depends(current_user),
    db=Depends(get_db),
):
    db.execute(
        "UPDATE notification SET read = 1 WHERE id = ? AND user_id = ?",
        (notification_id, user["user_id"]),
    )
    db.commit()
    return {"ok": True}


@router.post("/notifications/read-all")
def read_all_notifications(user=Depends(current_user), db=Depends(get_db)):
    db.execute(
        "UPDATE notification SET read = 1 WHERE user_id = ? AND read = 0",
        (user["user_id"],),
    )
    db.commit()
    return {"ok": True}


@router.get("/reviews")
def list_reviews(
    admin=Depends(require_roles("admin")),
    db=Depends(get_db),
):
    rows = db.execute(
        "SELECT * FROM review_record WHERE status = 'pending' ORDER BY id"
    ).fetchall()
    result = []
    for row in rows:
        item = dict(row)
        target_type = row["target_type"]
        target_id = row["target_id"]
        if target_type == "animal":
            target_row = db.execute(
                "SELECT * FROM animal WHERE id = ?", (target_id,)
            ).fetchone()
            item["target"] = animal_service.serialize_animal(target_row) if target_row else None
        elif target_type == "lead":
            target_row = db.execute(
                "SELECT * FROM rescue_lead WHERE id = ?", (target_id,)
            ).fetchone()
            item["target"] = dict(target_row) if target_row else None
        elif target_type == "org":
            target_row = db.execute(
                "SELECT * FROM organization WHERE id = ?", (target_id,)
            ).fetchone()
            item["target"] = dict(target_row) if target_row else None
        else:
            item["target"] = None
        result.append(item)
    return result


@router.post("/reviews/{review_id}/decision")
def decide_review(
    review_id: int,
    payload: ReviewDecision,
    admin=Depends(require_roles("admin")),
    db=Depends(get_db),
):
    review = db.execute(
        "SELECT * FROM review_record WHERE id = ?",
        (review_id,),
    ).fetchone()
    if review is None:
        raise HTTPException(status_code=404, detail="审核记录不存在")
    if review["status"] != "pending":
        raise HTTPException(status_code=409, detail="该记录已审核")
    if not payload.approved and not (payload.reason or "").strip():
        raise HTTPException(status_code=400, detail="驳回必须填写原因")

    status_value = "approved" if payload.approved else "rejected"
    db.execute(
        "UPDATE review_record SET status = ?, reason = ? WHERE id = ?",
        (status_value, (payload.reason or "").strip(), review_id),
    )

    target_type = review["target_type"]
    target_id = review["target_id"]
    if target_type == "animal":
        next_status = "available" if payload.approved else "off"
        db.execute("UPDATE animal SET status = ? WHERE id = ?", (next_status, target_id))
    elif target_type == "lead":
        next_status = "approved" if payload.approved else "closed"
        db.execute("UPDATE rescue_lead SET status = ? WHERE id = ?", (next_status, target_id))
    elif target_type == "org":
        next_status = "approved" if payload.approved else "rejected"
        db.execute(
            "UPDATE organization SET status = ? WHERE id = ?",
            (next_status, target_id),
        )
        if payload.approved:
            org = db.execute(
                "SELECT user_id FROM organization WHERE id = ?",
                (target_id,),
            ).fetchone()
            if org and org["user_id"]:
                db.execute(
                    "UPDATE app_user SET role = 'org' WHERE user_id = ?",
                    (org["user_id"],),
                )
    db.commit()
    return {"ok": True, "id": review_id, "status": status_value}


@router.get("/public/overview")
def public_overview(db=Depends(get_db)):
    return {
        key: db.execute(sql).fetchone()["c"]
        for key, sql in {
            "animals": "SELECT COUNT(*) AS c FROM animal",
            "available": "SELECT COUNT(*) AS c FROM animal WHERE status = 'available'",
            "leads": "SELECT COUNT(*) AS c FROM rescue_lead",
            "apps": "SELECT COUNT(*) AS c FROM adoption_application",
            "adopted": """
                SELECT COUNT(*) AS c FROM adoption_application
                WHERE status IN ('adopted', 'followup', 'archived')
            """,
            "articles": "SELECT COUNT(*) AS c FROM article",
        }.items()
    }


@router.get("/stats/overview")
def stats_overview(
    staff=Depends(require_roles("org", "admin")),
    db=Depends(get_db),
):
    def group(sql: str) -> list[dict]:
        return [dict(row) for row in db.execute(sql).fetchall()]

    counts = {
        key: db.execute(sql).fetchone()["c"]
        for key, sql in {
            "animals": "SELECT COUNT(*) AS c FROM animal",
            "available": "SELECT COUNT(*) AS c FROM animal WHERE status = 'available'",
            "leads": "SELECT COUNT(*) AS c FROM rescue_lead",
            "apps": "SELECT COUNT(*) AS c FROM adoption_application",
            "adopted": """
                SELECT COUNT(*) AS c FROM adoption_application
                WHERE status IN ('adopted', 'followup', 'archived')
            """,
            "articles": "SELECT COUNT(*) AS c FROM article",
            "pending": "SELECT COUNT(*) AS c FROM review_record WHERE status = 'pending'",
        }.items()
    }
    return {
        **counts,
        "byStatus": group(
            "SELECT status, COUNT(*) AS c FROM adoption_application GROUP BY status"
        ),
        "bySpecies": group(
            "SELECT species, COUNT(*) AS c FROM animal GROUP BY species"
        ),
        "byCare": group(
            "SELECT care_level, COUNT(*) AS c FROM animal GROUP BY care_level"
        ),
    }
