from .conftest import auth_headers, make_animal, make_profile, make_user


def test_application_requires_profile_then_blocks_duplicate(client, db):
    make_user(db, "citizen-1", "citizen")
    make_animal(db, 1, "黄嘻嘻", "狗")
    headers = auth_headers("citizen-1", "citizen")

    blocked = client.post(
        "/api/applications",
        json={"animal_id": 1, "reason": "想领养"},
        headers=headers,
    )
    assert blocked.status_code == 400
    assert db.execute("SELECT COUNT(*) AS c FROM adoption_application").fetchone()["c"] == 0

    make_profile(db, "citizen-1")
    first = client.post(
        "/api/applications",
        json={"animal_id": 1, "reason": "想领养"},
        headers=headers,
    )
    assert first.status_code == 201
    application_id = first.json()["id"]
    assert first.json()["status"] == "submitted"

    duplicate = client.post(
        "/api/applications",
        json={"animal_id": 1, "reason": "再次申请"},
        headers=headers,
    )
    assert duplicate.status_code == 409
    assert db.execute(
        "SELECT profile_snapshot FROM adoption_application WHERE id = ?",
        (application_id,),
    ).fetchone()["profile_snapshot"]


def test_staff_can_advance_but_citizen_cannot_transition(client, db):
    make_user(db, "citizen-1", "citizen")
    make_user(db, "admin-1", "admin")
    make_profile(db, "citizen-1")
    make_animal(db, 1, "黄嘻嘻", "狗")

    created = client.post(
        "/api/applications",
        json={"animal_id": 1},
        headers=auth_headers("citizen-1", "citizen"),
    )
    application_id = created.json()["id"]

    forbidden = client.post(
        f"/api/applications/{application_id}/transition",
        json={"action": "approve"},
        headers=auth_headers("citizen-1", "citizen"),
    )
    assert forbidden.status_code == 403

    approved = client.post(
        f"/api/applications/{application_id}/transition",
        json={"action": "approve"},
        headers=auth_headers("admin-1", "admin"),
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "first_passed"


def test_reject_requires_reason_and_releases_animal(client, db):
    make_user(db, "citizen-2", "citizen")
    make_user(db, "org-1", "org")
    make_profile(db, "citizen-2")
    make_animal(db, 2, "超超", "狗")

    created = client.post(
        "/api/applications",
        json={"animal_id": 2},
        headers=auth_headers("citizen-2", "citizen"),
    )
    application_id = created.json()["id"]
    headers = auth_headers("org-1", "org")

    missing_reason = client.post(
        f"/api/applications/{application_id}/transition",
        json={"action": "reject"},
        headers=headers,
    )
    assert missing_reason.status_code == 400

    rejected = client.post(
        f"/api/applications/{application_id}/transition",
        json={"action": "reject", "reason": "居住条件暂不满足"},
        headers=headers,
    )
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "rejected"
    animal = db.execute("SELECT status FROM animal WHERE id = 2").fetchone()
    assert animal["status"] == "available"
