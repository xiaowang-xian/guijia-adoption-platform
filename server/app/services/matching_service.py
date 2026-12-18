from __future__ import annotations

import json
import sqlite3
from typing import Any

WEIGHTS = {
    "housing": 0.20,
    "companionship": 0.20,
    "economy": 0.15,
    "experience": 0.15,
    "family": 0.10,
    "distance": 0.10,
    "preference": 0.10,
}

DIM_LABELS = {
    "housing": "居住条件",
    "companionship": "陪伴时间",
    "economy": "经济能力",
    "experience": "养宠经验",
    "family": "家庭支持",
    "distance": "地理距离",
    "preference": "偏好契合",
}

CARE_NEED = {"低": 2, "中": 4, "高": 6}


def parse_json_list(value: Any) -> list[str]:
    try:
        parsed = json.loads(value or "[]")
    except (TypeError, json.JSONDecodeError):
        return []
    return [str(item) for item in parsed] if isinstance(parsed, list) else []


def _jaccard(left: list[str], right: list[str]) -> float:
    left_set = set(left or [])
    right_set = set(right or [])
    union = left_set | right_set
    if not union:
        return 0.0
    return len(left_set & right_set) / len(union)


def _housing(profile: dict[str, Any], need_window: bool) -> float:
    window_ready = bool(profile.get("sealed_window")) or not need_window
    if profile.get("housing_type") == "own":
        return 100 if window_ready else 80
    if profile.get("landlord_ok"):
        return 85 if window_ready else 65
    return 30


def _companionship(profile: dict[str, Any], animal: dict[str, Any]) -> float:
    need = CARE_NEED.get(animal.get("care_level"), 4)
    return min(100.0, float(profile.get("hours_per_day") or 0) / need * 100)


def _economy(profile: dict[str, Any], animal: dict[str, Any]) -> float:
    cost = float(animal.get("monthly_cost") or 0)
    if cost <= 0:
        return 100.0
    return min(100.0, float(profile.get("monthly_budget") or 0) / cost * 100)


def _experience(profile: dict[str, Any], animal: dict[str, Any]) -> float:
    years = int(profile.get("exp_years") or 0)
    care = animal.get("care_level")
    if years >= 3:
        return {"低": 100, "中": 90, "高": 75}.get(care, 80)
    if years >= 1:
        return {"低": 90, "中": 75, "高": 55}.get(care, 70)
    return {"低": 70, "中": 40, "高": 20}.get(care, 40)


def _family(profile: dict[str, Any]) -> float:
    if not profile.get("family_agree"):
        return 20.0
    return 100.0 if profile.get("no_allergy") else 40.0


def _distance(profile: dict[str, Any], animal: dict[str, Any], distance_km: float) -> float:
    same_city = profile.get("city") == animal.get("city")
    if not same_city:
        return 30.0 if profile.get("cross_city_ok") else 0.0
    if distance_km <= 5:
        return 100.0
    if distance_km <= 20:
        return 80.0
    return 60.0


def _preference(profile: dict[str, Any], animal_tags: list[str]) -> float:
    user_tags = profile.get("pref_tags") or []
    if not user_tags:
        return 60.0
    return _jaccard(user_tags, animal_tags) * 100


def hard_filter(
    profile: dict[str, Any],
    animal: dict[str, Any],
    org: dict[str, Any] | None,
    has_pending_application: bool,
) -> bool:
    org = org or {}
    if animal.get("status") != "available":
        return False
    if org.get("limit_same_city") and profile.get("city") != animal.get("city"):
        return False
    if profile.get("preferred_species") and animal.get("species") != profile.get("preferred_species"):
        return False
    if org.get("need_sealed_window") and not profile.get("sealed_window"):
        return False
    if org.get("no_infant") and profile.get("has_infant"):
        return False
    if org.get("need_experience") and int(profile.get("exp_years") or 0) < 1:
        return False
    return not has_pending_application


def match_one(
    profile: dict[str, Any],
    animal: dict[str, Any],
    org: dict[str, Any] | None,
    distance_km: float,
    has_pending_application: bool,
) -> dict[str, Any] | None:
    if not hard_filter(profile, animal, org, has_pending_application):
        return None

    animal_tags = parse_json_list(animal.get("tags"))
    need_window = bool(org and org.get("need_sealed_window")) or animal.get("species") == "猫"
    scores = {
        "housing": _housing(profile, need_window),
        "companionship": _companionship(profile, animal),
        "economy": _economy(profile, animal),
        "experience": _experience(profile, animal),
        "family": _family(profile),
        "distance": _distance(profile, animal, distance_km),
        "preference": _preference(profile, animal_tags),
    }
    total = round(sum(WEIGHTS[key] * scores[key] for key in WEIGHTS), 2)
    grade = "high" if total >= 80 else "recommend" if total >= 60 else "none"
    return {
        "animal_id": animal["id"],
        "total": total,
        "grade": grade,
        "dims": [
            {
                "key": key,
                "label": DIM_LABELS[key],
                "score": round(scores[key], 1),
                "weight": WEIGHTS[key],
            }
            for key in WEIGHTS
        ],
    }


def recommend(db: sqlite3.Connection, user_id: str) -> dict[str, Any]:
    profile_row = db.execute(
        "SELECT * FROM adopter_profile WHERE user_id = ?",
        (user_id,),
    ).fetchone()
    if profile_row is None:
        return {"cold": True, "items": []}

    profile = dict(profile_row)
    for key in (
        "sealed_window",
        "landlord_ok",
        "family_agree",
        "no_allergy",
        "has_infant",
        "cross_city_ok",
    ):
        profile[key] = bool(profile.get(key))
    profile["pref_tags"] = parse_json_list(profile.get("pref_tags"))

    animals = db.execute("SELECT * FROM animal ORDER BY id").fetchall()
    orgs = {
        row["id"]: dict(row)
        for row in db.execute("SELECT * FROM organization").fetchall()
    }
    active_rows = db.execute(
        """
        SELECT animal_id FROM adoption_application
        WHERE user_id = ?
          AND status NOT IN ('rejected', 'withdrawn', 'archived')
        """,
        (user_id,),
    ).fetchall()
    pending_ids = {row["animal_id"] for row in active_rows}

    items: list[dict[str, Any]] = []
    for animal_row in animals:
        animal = dict(animal_row)
        org = orgs.get(animal.get("org_id")) or {}
        same_city = profile.get("city") == animal.get("city")
        result = match_one(
            profile,
            animal,
            org,
            8 if same_city else 50,
            animal["id"] in pending_ids,
        )
        if result is None:
            continue
        animal["tags"] = parse_json_list(animal.get("tags"))
        result["animal"] = animal
        items.append(result)

    items.sort(key=lambda item: item["total"], reverse=True)
    return {"cold": False, "items": items}
