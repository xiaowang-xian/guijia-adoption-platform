from __future__ import annotations

from tests.conftest import auth_headers, make_animal, make_user


def test_profile_upsert_and_match(client, db):
    make_user(db, "citizen-match", "citizen")
    make_animal(db, 21, "匹配猫", "猫")

    payload = {
        "city": "西安",
        "housing_type": "own",
        "sealed_window": True,
        "landlord_ok": True,
        "hours_per_day": 6,
        "monthly_budget": 600,
        "exp_years": 3,
        "family_agree": True,
        "no_allergy": True,
        "has_infant": False,
        "cross_city_ok": False,
        "preferred_species": "猫",
        "pref_tags": ["亲人", "安静"],
    }
    saved = client.put(
        "/api/profile",
        json=payload,
        headers=auth_headers("citizen-match", "citizen"),
    )
    assert saved.status_code == 200
    assert saved.json()["housing_type"] == "own"

    result = client.get(
        "/api/match",
        headers=auth_headers("citizen-match", "citizen"),
    )
    assert result.status_code == 200
    body = result.json()
    assert body["cold"] is False
    assert body["items"][0]["animal"]["name"] == "匹配猫"
    assert len(body["items"][0]["dims"]) == 7


def test_lead_review_claim_flow_and_stats(client, db):
    make_user(db, "citizen-lead", "citizen")
    make_user(db, "org-lead", "org")
    make_user(db, "admin-lead", "admin")
    db.execute(
        """
        INSERT INTO organization(id, user_id, name, city, status)
        VALUES (1, 'org-lead', '测试救助站', '西安', 'approved')
        """
    )
    db.commit()

    created = client.post(
        "/api/leads",
        json={
            "category": "受伤救助",
            "urgency": "紧急",
            "city": "西安",
            "address": "雁塔区测试路 1 号",
            "descr": "发现受伤流浪猫",
        },
        headers=auth_headers("citizen-lead", "citizen"),
    )
    assert created.status_code == 201
    lead_id = created.json()["id"]

    reviews = client.get(
        "/api/reviews",
        headers=auth_headers("admin-lead", "admin"),
    )
    assert reviews.status_code == 200
    review = next(item for item in reviews.json() if item["target_id"] == lead_id)

    decided = client.post(
        f"/api/reviews/{review['id']}/decision",
        json={"approved": True},
        headers=auth_headers("admin-lead", "admin"),
    )
    assert decided.status_code == 200

    leads = client.get("/api/leads")
    assert any(item["id"] == lead_id and item["status"] == "approved" for item in leads.json())

    claimed = client.post(
        f"/api/leads/{lead_id}/claim",
        headers=auth_headers("org-lead", "org"),
    )
    assert claimed.status_code == 200
    assert claimed.json()["status"] == "claimed"

    duplicate = client.post(
        f"/api/leads/{lead_id}/claim",
        headers=auth_headers("org-lead", "org"),
    )
    assert duplicate.status_code == 409

    stats = client.get(
        "/api/stats/overview",
        headers=auth_headers("admin-lead", "admin"),
    )
    assert stats.status_code == 200
    assert stats.json()["leads"] >= 1
    assert "byStatus" in stats.json()


def test_org_register_creates_pending_review(client, db):
    response = client.post(
        "/api/auth/register",
        json={
            "nickname": "新救助站",
            "role": "org",
            "org_name": "西安新救助站",
            "org_city": "西安",
        },
    )
    assert response.status_code == 200
    user = response.json()["user"]
    assert user["role"] == "citizen"

    org = db.execute(
        "SELECT status FROM organization WHERE user_id = ?",
        (user["user_id"],),
    ).fetchone()
    review = db.execute(
        "SELECT target_type FROM review_record WHERE target_id = (SELECT id FROM organization WHERE user_id = ?)",
        (user["user_id"],),
    ).fetchone()
    assert org["status"] == "pending"
    assert review["target_type"] == "org"
