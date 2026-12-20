from app.database import backfill_article_summaries
from tests.conftest import auth_headers, make_animal, make_profile, make_user


def advance_to_signing(client, app_id: int, org_headers: dict[str, str]) -> None:
    for _ in range(4):
        response = client.post(
            f"/api/applications/{app_id}/transition",
            json={"action": "approve"},
            headers=org_headers,
        )
        assert response.status_code == 200, response.text
    assert response.json()["status"] == "signing"


def test_agreement_records_messages_and_permissions(client, db):
    make_user(db, "citizen-1", "citizen", "市民甲")
    make_user(db, "citizen-2", "citizen", "市民乙")
    make_user(db, "org-1", "org", "救助站")
    make_animal(db, 1, "测试猫", "猫")
    make_profile(db, "citizen-1")

    citizen_headers = auth_headers("citizen-1", "citizen")
    other_headers = auth_headers("citizen-2", "citizen")
    org_headers = auth_headers("org-1", "org")

    created = client.post(
        "/api/applications",
        json={"animal_id": 1, "reason": "我会封窗并按时体检"},
        headers=citizen_headers,
    )
    assert created.status_code == 201, created.text
    app_id = created.json()["id"]

    advance_to_signing(client, app_id, org_headers)

    detail = client.get(f"/api/applications/{app_id}/collaboration", headers=citizen_headers)
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["agreement"] is not None
    assert "流浪动物领养协议" in body["agreement"]["content"]
    assert body["agreement"]["status"] == "pending"

    citizen_sign = client.post(
        f"/api/applications/{app_id}/agreement/sign",
        json={"signature": "市民甲"},
        headers=citizen_headers,
    )
    assert citizen_sign.status_code == 200, citizen_sign.text
    assert citizen_sign.json()["citizen_signature"] == "市民甲"
    assert citizen_sign.json()["status"] == "pending"

    record = client.post(
        f"/api/applications/{app_id}/records",
        json={"type": "home_check", "result": "通过", "content": "窗户已封闭，同住人同意。"},
        headers=org_headers,
    )
    assert record.status_code == 201, record.text
    assert record.json()["type_name"] == "家访记录"

    message = client.post(
        f"/api/applications/{app_id}/messages",
        json={"content": "请问本周可以接猫吗？"},
        headers=citizen_headers,
    )
    assert message.status_code == 201, message.text
    assert message.json()["sender_role"] == "citizen"

    org_sign = client.post(
        f"/api/applications/{app_id}/agreement/sign",
        json={"signature": "救助站"},
        headers=org_headers,
    )
    assert org_sign.status_code == 200, org_sign.text
    assert org_sign.json()["status"] == "signed"
    assert org_sign.json()["org_signed_at"]

    final = client.get(f"/api/applications/{app_id}/collaboration", headers=org_headers)
    assert final.status_code == 200
    final_body = final.json()
    assert len(final_body["records"]) == 1
    assert len(final_body["messages"]) == 1
    assert final_body["agreement"]["status"] == "signed"

    forbidden = client.get(f"/api/applications/{app_id}/collaboration", headers=other_headers)
    assert forbidden.status_code == 403

    citizen_record = client.post(
        f"/api/applications/{app_id}/records",
        json={"type": "followup", "content": "市民不能伪造机构记录"},
        headers=citizen_headers,
    )
    assert citizen_record.status_code == 403


def test_followup_tasks_and_reschedule_after_record(client, db):
    make_user(db, "citizen-1", "citizen", "市民甲")
    make_user(db, "org-1", "org", "救助站")
    make_animal(db, 3, "回访猫", "猫")
    make_profile(db, "citizen-1")

    citizen_headers = auth_headers("citizen-1", "citizen")
    org_headers = auth_headers("org-1", "org")

    created = client.post(
        "/api/applications",
        json={"animal_id": 3, "reason": "愿意接受回访"},
        headers=citizen_headers,
    )
    app_id = created.json()["id"]
    advance_to_signing(client, app_id, org_headers)

    adopted = client.post(
        f"/api/applications/{app_id}/transition",
        json={"action": "approve"},
        headers=org_headers,
    )
    assert adopted.status_code == 200, adopted.text
    assert adopted.json()["status"] == "adopted"
    assert adopted.json()["adopted_at"]
    assert adopted.json()["next_followup_at"]

    tasks = client.get("/api/applications/followups/tasks", headers=org_headers)
    assert tasks.status_code == 200, tasks.text
    task = next(item for item in tasks.json() if item["id"] == app_id)
    assert task["animal_name"] == "回访猫"
    assert task["urgency"] in {"scheduled", "due_soon", "overdue"}
    assert task["due_at"]

    record = client.post(
        f"/api/applications/{app_id}/records",
        json={"type": "followup", "result": "适应良好", "content": "猫咪已适应家庭环境，饮食排便正常。"},
        headers=org_headers,
    )
    assert record.status_code == 201, record.text

    tasks_after = client.get("/api/applications/followups/tasks", headers=org_headers)
    task_after = next(item for item in tasks_after.json() if item["id"] == app_id)
    assert task_after["last_followup_at"]
    assert task_after["latest_result"] == "适应良好"
    assert task_after["next_followup_at"] > task_after["last_followup_at"]

    forbidden = client.get("/api/applications/followups/tasks", headers=citizen_headers)
    assert forbidden.status_code == 403


def test_agreement_not_created_before_signing(client, db):
    make_user(db, "citizen-1", "citizen")
    make_animal(db, 2, "早期申请猫", "猫")
    make_profile(db, "citizen-1")
    headers = auth_headers("citizen-1", "citizen")

    created = client.post(
        "/api/applications",
        json={"animal_id": 2, "reason": "希望申请"},
        headers=headers,
    )
    app_id = created.json()["id"]

    detail = client.get(f"/api/applications/{app_id}/collaboration", headers=headers)
    assert detail.status_code == 200
    assert detail.json()["agreement"] is None

    sign = client.post(
        f"/api/applications/{app_id}/agreement/sign",
        json={},
        headers=headers,
    )
    assert sign.status_code == 409


def test_backfill_article_summary_from_body(db):
    db.execute(
        "INSERT INTO article(category, title, content, body, summary) VALUES (?, ?, ?, ?, ?)",
        ("指南", "测试文章", "旧正文", "这是一段用于回填摘要的新正文内容，包含足够多的文字。", ""),
    )
    db.commit()
    backfill_article_summaries(db)
    row = db.execute("SELECT summary FROM article WHERE title = '测试文章'").fetchone()
    assert row["summary"].startswith("这是一段用于回填摘要")
    assert len(row["summary"]) <= 120
