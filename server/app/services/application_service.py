from __future__ import annotations

import json
import sqlite3
from typing import Any

from fastapi import HTTPException, status

from . import collaboration_service

FLOW = {
    "submitted": "first_passed",
    "first_passed": "interview",
    "interview": "home_check",
    "home_check": "signing",
    "signing": "adopted",
    "adopted": "followup",
    "followup": "archived",
}

TERMINAL_STATUSES = {"rejected", "withdrawn", "archived", "adopted", "followup"}
WITHDRAWABLE_STATUSES = {"submitted", "first_passed", "interview", "home_check"}


def _photo_url(photo: str | None) -> str | None:
    return f"/static/{photo}" if photo else None


def _serialize(row: sqlite3.Row) -> dict[str, Any]:
    item = dict(row)
    photo = item.pop("animal_photo", None)
    item["animal_photo_url"] = _photo_url(photo)
    return item


def _notify(db: sqlite3.Connection, user_id: str, event: str, biz_id: int) -> None:
    db.execute(
        "INSERT INTO notification(user_id, event, biz_id, read) VALUES(?, ?, ?, 0)",
        (user_id, event, biz_id),
    )


def _get_application(db: sqlite3.Connection, application_id: int) -> sqlite3.Row:
    row = db.execute(
        """
        SELECT a.*, an.name AS animal_name, an.photo AS animal_photo
        FROM adoption_application a
        LEFT JOIN animal an ON an.id = a.animal_id
        WHERE a.id = ?
        """,
        (application_id,),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="申请不存在")
    return row


def create_application(
    db: sqlite3.Connection,
    *,
    user_id: str,
    animal_id: int,
    reason: str,
) -> dict[str, Any]:
    animal = db.execute(
        "SELECT id, status FROM animal WHERE id = ?",
        (animal_id,),
    ).fetchone()
    if animal is None or animal["status"] != "available":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="该动物当前不可申请")

    duplicate = db.execute(
        """
        SELECT id FROM adoption_application
        WHERE user_id = ? AND animal_id = ?
          AND status NOT IN ('rejected', 'withdrawn', 'archived')
        LIMIT 1
        """,
        (user_id, animal_id),
    ).fetchone()
    if duplicate is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="该动物已有在途申请，请勿重复提交")

    profile = db.execute(
        "SELECT * FROM adopter_profile WHERE user_id = ?",
        (user_id,),
    ).fetchone()
    if profile is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="请先完善领养人档案")

    profile_data = dict(profile)
    try:
        profile_data["pref_tags"] = json.loads(profile_data.get("pref_tags") or "[]")
    except json.JSONDecodeError:
        profile_data["pref_tags"] = []
    snapshot = json.dumps(profile_data, ensure_ascii=False)

    cursor = db.execute(
        """
        INSERT INTO adoption_application(user_id, animal_id, reason, profile_snapshot)
        VALUES (?, ?, ?, ?)
        """,
        (user_id, animal_id, reason.strip(), snapshot),
    )
    application_id = cursor.lastrowid
    _notify(db, user_id, "application_submitted", application_id)
    db.commit()
    return _serialize(_get_application(db, application_id))


def _attach_relations(db: sqlite3.Connection, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not items:
        return items

    animal_ids = {item["animal_id"] for item in items}
    user_ids = {item["user_id"] for item in items}
    animal_marks = ",".join("?" for _ in animal_ids)
    user_marks = ",".join("?" for _ in user_ids)

    animals = {
        row["id"]: dict(row)
        for row in db.execute(
            f"SELECT * FROM animal WHERE id IN ({animal_marks})",
            tuple(animal_ids),
        ).fetchall()
    } if animal_ids else {}
    users = {
        row["user_id"]: dict(row)
        for row in db.execute(
            f"SELECT user_id, nickname, avatar, role FROM app_user WHERE user_id IN ({user_marks})",
            tuple(user_ids),
        ).fetchall()
    } if user_ids else {}
    profiles = {
        row["user_id"]: dict(row)
        for row in db.execute(
            f"SELECT * FROM adopter_profile WHERE user_id IN ({user_marks})",
            tuple(user_ids),
        ).fetchall()
    } if user_ids else {}

    for item in items:
        animal = animals.get(item["animal_id"])
        if animal:
            item["animal"] = animal
            item["animal_name"] = animal.get("name")
            item["animal_photo_url"] = _photo_url(animal.get("photo"))
        else:
            item["animal"] = {"id": item["animal_id"]}
        item["applicant"] = users.get(item["user_id"]) or {
            "user_id": item["user_id"],
            "nickname": item["user_id"],
            "avatar": 0,
        }
        item["profile"] = profiles.get(item["user_id"])
    return items


def list_my_applications(db: sqlite3.Connection, user_id: str) -> list[dict[str, Any]]:
    rows = db.execute(
        """
        SELECT a.*, an.name AS animal_name, an.photo AS animal_photo
        FROM adoption_application a
        LEFT JOIN animal an ON an.id = a.animal_id
        WHERE a.user_id = ?
        ORDER BY a.id DESC
        """,
        (user_id,),
    ).fetchall()
    return _attach_relations(db, [_serialize(row) for row in rows])


def list_applications(db: sqlite3.Connection, status_filter: str | None = None) -> list[dict[str, Any]]:
    sql = """
        SELECT a.*, an.name AS animal_name, an.photo AS animal_photo
        FROM adoption_application a
        LEFT JOIN animal an ON an.id = a.animal_id
    """
    params: list[Any] = []
    if status_filter:
        sql += " WHERE a.status = ?"
        params.append(status_filter)
    sql += " ORDER BY a.id DESC"
    rows = db.execute(sql, params).fetchall()
    return _attach_relations(db, [_serialize(row) for row in rows])


def transition_application(
    db: sqlite3.Connection,
    *,
    application_id: int,
    action: str,
    reason: str | None,
) -> dict[str, Any]:
    application = _get_application(db, application_id)
    current_status = application["status"]

    if action == "reject":
        reject_reason = (reason or "").strip()
        if not reject_reason:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="驳回必须填写原因")
        if current_status in TERMINAL_STATUSES:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="当前申请状态不可驳回")

        db.execute(
            "UPDATE adoption_application SET status = 'rejected', reject_reason = ? WHERE id = ?",
            (reject_reason, application_id),
        )
        db.execute(
            "UPDATE animal SET status = 'available' WHERE id = ?",
            (application["animal_id"],),
        )
        event = "application_rejected"
    else:
        next_status = FLOW.get(current_status)
        if next_status is None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="当前状态不可流转")

        db.execute(
            "UPDATE adoption_application SET status = ? WHERE id = ?",
            (next_status, application_id),
        )
        if next_status == "signing":
            db.execute(
                "UPDATE animal SET status = 'reserved' WHERE id = ?",
                (application["animal_id"],),
            )
            collaboration_service.ensure_agreement(db, application_id)
        elif next_status == "adopted":
            db.execute(
                """
                UPDATE adoption_application
                SET adopted_at = CURRENT_TIMESTAMP,
                    next_followup_at = datetime(CURRENT_TIMESTAMP, '+7 days')
                WHERE id = ?
                """,
                (application_id,),
            )
            db.execute(
                "UPDATE animal SET status = 'adopted' WHERE id = ?",
                (application["animal_id"],),
            )
        elif next_status == "followup":
            db.execute(
                """
                UPDATE adoption_application
                SET next_followup_at = datetime(CURRENT_TIMESTAMP, '+30 days')
                WHERE id = ?
                """,
                (application_id,),
            )
        event = f"application_{next_status}"

    _notify(db, application["user_id"], event, application_id)
    db.commit()
    return _serialize(_get_application(db, application_id))


def withdraw_application(
    db: sqlite3.Connection,
    *,
    application_id: int,
    user_id: str,
) -> dict[str, Any]:
    application = _get_application(db, application_id)
    if application["user_id"] != user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只能撤回本人的申请")
    if application["status"] not in WITHDRAWABLE_STATUSES:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="当前状态不可撤回")

    db.execute(
        "UPDATE adoption_application SET status = 'withdrawn' WHERE id = ?",
        (application_id,),
    )
    db.commit()
    return _serialize(_get_application(db, application_id))


def resubmit_application(
    db: sqlite3.Connection,
    *,
    application_id: int,
    user_id: str,
) -> dict[str, Any]:
    application = _get_application(db, application_id)
    if application["user_id"] != user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="只能重新提交本人的申请")
    if application["status"] not in {"rejected", "withdrawn"}:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="当前状态不可重新提交")
    if int(application["resubmit_count"] or 0) >= 3:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="重新提交次数已达上限")

    db.execute(
        """
        UPDATE adoption_application
        SET status = 'submitted', reject_reason = '',
            resubmit_count = resubmit_count + 1
        WHERE id = ?
        """,
        (application_id,),
    )
    _notify(db, user_id, "application_submitted", application_id)
    db.commit()
    return _serialize(_get_application(db, application_id))
