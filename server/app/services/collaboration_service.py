from __future__ import annotations

import json
import sqlite3
from datetime import datetime
from typing import Any

from fastapi import HTTPException, status

AGREEMENT_STATUSES = {"signing", "adopted", "followup", "archived"}
RECORD_TYPE_NAMES = {
    "interview": "面谈记录",
    "home_check": "家访记录",
    "signing": "签约记录",
    "followup": "回访记录",
    "general": "跟进备注",
}


def _notify(db: sqlite3.Connection, user_id: str, event: str, biz_id: int) -> None:
    if not user_id:
        return
    db.execute(
        "INSERT INTO notification(user_id, event, biz_id, read) VALUES(?, ?, ?, 0)",
        (user_id, event, biz_id),
    )


def get_application(db: sqlite3.Connection, application_id: int) -> sqlite3.Row:
    row = db.execute(
        """
        SELECT a.*, an.name AS animal_name, an.species AS animal_species,
               an.breed AS animal_breed, an.age AS animal_age, an.city AS animal_city,
               an.org_id AS org_id, o.name AS org_name,
               u.nickname AS applicant_name
        FROM adoption_application a
        LEFT JOIN animal an ON an.id = a.animal_id
        LEFT JOIN organization o ON o.id = an.org_id
        LEFT JOIN app_user u ON u.user_id = a.user_id
        WHERE a.id = ?
        """,
        (application_id,),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="申请不存在")
    return row


def authorize(db: sqlite3.Connection, application_id: int, user: dict[str, Any]):
    application = get_application(db, application_id)
    is_staff = user.get("role") in {"org", "admin"}
    if not is_staff and application["user_id"] != user["user_id"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权查看该申请")
    return application, is_staff


def _profile_snapshot(application: sqlite3.Row) -> dict[str, Any]:
    raw = application["profile_snapshot"] if "profile_snapshot" in application.keys() else None
    if not raw:
        return {}
    try:
        data = json.loads(raw)
        return data if isinstance(data, dict) else {}
    except (json.JSONDecodeError, TypeError):
        return {}


def build_agreement_content(application: sqlite3.Row) -> str:
    profile = _profile_snapshot(application)
    today = datetime.now().strftime("%Y-%m-%d")
    animal_name = application["animal_name"] or f"动物 #{application['animal_id']}"
    org_name = application["org_name"] or "救助机构"
    applicant = application["applicant_name"] or application["user_id"]
    city = application["animal_city"] or profile.get("city") or "—"
    housing = {"own": "自有住房", "rent": "租赁住房", "family": "与家人同住"}.get(
        profile.get("housing_type"), profile.get("housing_type") or "—"
    )
    sealed = "是" if profile.get("sealed_window") else "待确认"
    landlord = "是" if profile.get("landlord_ok") else "待确认"

    return f"""流浪动物领养协议（演示版）

协议编号：GJ-APP-{application['id']:04d}
签署日期：{today}
甲方（救助机构）：{org_name}
乙方（领养人）：{applicant}
领养动物：{animal_name}（{application['animal_species'] or '—'} / {application['animal_breed'] or '—'} / {application['animal_age'] or '年龄待登记'}）
动物所在地：{city}

一、领养目的
乙方自愿领养上述动物，承诺将其作为家庭伴侣动物饲养，不以繁殖、售卖、食用、转送或遗弃为目的。

二、居住与照护条件
1. 乙方居住类型为{housing}，城市为{city}；养猫家庭应完成窗户、阳台封闭，当前登记状态：{sealed}。
2. 如为租赁住房，乙方已取得房东或同住人同意，当前登记状态：{landlord}。
3. 乙方承诺提供稳定食物、清洁饮水、适龄免疫、驱虫、必要医疗和每日陪伴，月预算参考为{profile.get('monthly_budget') or '—'}元。

三、甲方权利与回访
1. 甲方有权在面谈、家访、签约及领养后回访阶段核实乙方饲养条件。
2. 如发现虐待、遗弃、擅自转卖、居住条件严重恶化或拒绝合理回访，甲方有权要求限期整改、收回动物，并依法追究责任。

四、动物健康与状态
甲方已向乙方说明动物已知健康、绝育、免疫和行为情况。动物交接后的饲养风险由乙方承担；甲方隐瞒重大疾病的，按双方另行确认的医疗约定处理。

五、协议生效
本协议经甲方与乙方在平台确认签署后生效。电子确认记录、申请档案快照、家访和回访记录与本协议具有业务留痕效力。本协议为毕业设计演示文本，不替代正式纸质合同或法律意见。
"""


def ensure_agreement(db: sqlite3.Connection, application_id: int) -> sqlite3.Row | None:
    application = get_application(db, application_id)
    existing = db.execute(
        "SELECT * FROM adoption_agreement WHERE application_id = ?",
        (application_id,),
    ).fetchone()
    if existing is not None:
        return existing
    if application["status"] not in AGREEMENT_STATUSES:
        return None

    content = build_agreement_content(application)
    cursor = db.execute(
        """
        INSERT INTO adoption_agreement(application_id, content, status)
        VALUES (?, ?, 'pending')
        """,
        (application_id, content),
    )
    db.commit()
    return db.execute(
        "SELECT * FROM adoption_agreement WHERE id = ?",
        (cursor.lastrowid,),
    ).fetchone()


def _serialize_agreement(row: sqlite3.Row | None) -> dict[str, Any] | None:
    return dict(row) if row else None


def list_records(db: sqlite3.Connection, application_id: int) -> list[dict[str, Any]]:
    rows = db.execute(
        "SELECT * FROM application_record WHERE application_id = ? ORDER BY id ASC",
        (application_id,),
    ).fetchall()
    result = []
    for row in rows:
        item = dict(row)
        item["type_name"] = RECORD_TYPE_NAMES.get(item.get("type"), "跟进记录")
        result.append(item)
    return result


def list_messages(db: sqlite3.Connection, application_id: int) -> list[dict[str, Any]]:
    rows = db.execute(
        "SELECT * FROM application_message WHERE application_id = ? ORDER BY id ASC",
        (application_id,),
    ).fetchall()
    return [dict(row) for row in rows]


def followup_tasks(db: sqlite3.Connection, user: dict[str, Any]) -> list[dict[str, Any]]:
    if user.get("role") not in {"org", "admin"}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="仅机构或管理员可查看回访待办")

    rows = db.execute(
        """
        SELECT a.id, a.user_id, a.animal_id, a.status, a.created_at,
               a.adopted_at, a.last_followup_at, a.next_followup_at,
               an.name AS animal_name, an.photo AS animal_photo,
               u.nickname AS applicant_name,
               lf.result AS latest_result,
               lf.content AS latest_content,
               COALESCE(
                   a.next_followup_at,
                   datetime(lf.created_at, '+30 days'),
                   datetime(a.adopted_at, '+7 days'),
                   datetime(a.created_at, '+30 days')
               ) AS due_at,
               CASE
                   WHEN COALESCE(
                       a.next_followup_at,
                       datetime(lf.created_at, '+30 days'),
                       datetime(a.adopted_at, '+7 days'),
                       datetime(a.created_at, '+30 days')
                   ) <= CURRENT_TIMESTAMP THEN 'overdue'
                   WHEN COALESCE(
                       a.next_followup_at,
                       datetime(lf.created_at, '+30 days'),
                       datetime(a.adopted_at, '+7 days'),
                       datetime(a.created_at, '+30 days')
                   ) <= datetime(CURRENT_TIMESTAMP, '+3 days') THEN 'due_soon'
                   ELSE 'scheduled'
               END AS urgency
        FROM adoption_application a
        LEFT JOIN animal an ON an.id = a.animal_id
        LEFT JOIN app_user u ON u.user_id = a.user_id
        LEFT JOIN application_record lf ON lf.id = (
            SELECT r.id
            FROM application_record r
            WHERE r.application_id = a.id AND r.type = 'followup'
            ORDER BY r.id DESC
            LIMIT 1
        )
        WHERE a.status IN ('adopted', 'followup')
        ORDER BY (urgency = 'scheduled'), due_at ASC, a.id DESC
        """
    ).fetchall()
    return [dict(row) for row in rows]


def collaboration_detail(
    db: sqlite3.Connection,
    application_id: int,
    user: dict[str, Any],
) -> dict[str, Any]:
    application, is_staff = authorize(db, application_id, user)
    agreement = ensure_agreement(db, application_id)
    return {
        "application_id": application_id,
        "status": application["status"],
        "viewer_role": "staff" if is_staff else "citizen",
        "agreement": _serialize_agreement(agreement),
        "records": list_records(db, application_id),
        "messages": list_messages(db, application_id),
    }


def add_record(
    db: sqlite3.Connection,
    application_id: int,
    user: dict[str, Any],
    *,
    record_type: str,
    result: str | None,
    content: str,
) -> dict[str, Any]:
    application, _ = authorize(db, application_id, user)
    if user.get("role") not in {"org", "admin"}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="仅机构或管理员可添加跟进记录")

    cursor = db.execute(
        """
        INSERT INTO application_record(application_id, type, result, content, staff_id, staff_name)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            application_id,
            record_type,
            (result or "").strip(),
            content.strip(),
            user["user_id"],
            user.get("nickname") or "机构老师",
        ),
    )
    if record_type == "followup" and application["status"] in {"adopted", "followup"}:
        db.execute(
            """
            UPDATE adoption_application
            SET last_followup_at = CURRENT_TIMESTAMP,
                next_followup_at = datetime(CURRENT_TIMESTAMP, '+30 days')
            WHERE id = ?
            """,
            (application_id,),
        )

    _notify(db, application["user_id"], "application_record", application_id)
    db.commit()
    row = db.execute("SELECT * FROM application_record WHERE id = ?", (cursor.lastrowid,)).fetchone()
    item = dict(row)
    item["type_name"] = RECORD_TYPE_NAMES.get(item.get("type"), "跟进记录")
    return item


def _message_counterpart(db: sqlite3.Connection, application: sqlite3.Row, sender: dict[str, Any]) -> str:
    if sender.get("role") in {"org", "admin"}:
        return application["user_id"]
    org_user = db.execute(
        """
        SELECT o.user_id
        FROM organization o
        JOIN animal an ON an.org_id = o.id
        WHERE an.id = ? AND o.user_id <> ''
        LIMIT 1
        """,
        (application["animal_id"],),
    ).fetchone()
    return org_user["user_id"] if org_user else ""


def add_message(
    db: sqlite3.Connection,
    application_id: int,
    user: dict[str, Any],
    content: str,
) -> dict[str, Any]:
    application, _ = authorize(db, application_id, user)
    cursor = db.execute(
        """
        INSERT INTO application_message(application_id, sender_id, sender_role, sender_name, content)
        VALUES (?, ?, ?, ?, ?)
        """,
        (
            application_id,
            user["user_id"],
            user.get("role", "citizen"),
            user.get("nickname") or user["user_id"],
            content.strip(),
        ),
    )
    counterpart = _message_counterpart(db, application, user)
    if counterpart and counterpart != user["user_id"]:
        _notify(db, counterpart, "application_message", application_id)
    db.commit()
    row = db.execute("SELECT * FROM application_message WHERE id = ?", (cursor.lastrowid,)).fetchone()
    return dict(row)


def sign_agreement(
    db: sqlite3.Connection,
    application_id: int,
    user: dict[str, Any],
    signature: str | None,
) -> dict[str, Any]:
    application, is_staff = authorize(db, application_id, user)
    agreement = ensure_agreement(db, application_id)
    if agreement is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="申请进入签约阶段后才会生成领养协议",
        )

    sign_name = (signature or user.get("nickname") or user["user_id"]).strip()[:64]
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    updates: list[str] = []
    params: list[Any] = []

    if is_staff:
        if not agreement["org_signed_at"]:
            updates.extend(["org_signature = ?", "org_signed_at = ?"])
            params.extend([sign_name, now])
    else:
        if not agreement["citizen_signed_at"]:
            updates.extend(["citizen_signature = ?", "citizen_signed_at = ?"])
            params.extend([sign_name, now])

    if updates:
        citizen_signed = bool(agreement["citizen_signed_at"]) or (not is_staff)
        org_signed = bool(agreement["org_signed_at"]) or is_staff
        new_status = "signed" if citizen_signed and org_signed else "pending"
        updates.append("status = ?")
        params.append(new_status)
        updates.append("updated_at = ?")
        params.append(now)
        params.append(agreement["id"])
        db.execute(
            f"UPDATE adoption_agreement SET {', '.join(updates)} WHERE id = ?",
            tuple(params),
        )
        notify_user = application["user_id"] if is_staff else _message_counterpart(db, application, user)
        if notify_user:
            _notify(db, notify_user, "agreement_signed", application_id)
        db.commit()

    row = db.execute("SELECT * FROM adoption_agreement WHERE id = ?", (agreement["id"],)).fetchone()
    return dict(row)
