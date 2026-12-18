from __future__ import annotations

import json

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..database import get_db
from ..security import current_user
from ..services.matching_service import recommend

router = APIRouter(prefix="/api", tags=["领养档案与匹配"])


class ProfilePayload(BaseModel):
    city: str = Field(default="西安", max_length=64)
    housing_type: str = Field(default="own", pattern="^(own|rent)$")
    sealed_window: bool = False
    landlord_ok: bool = False
    hours_per_day: float = Field(default=0, ge=0, le=24)
    monthly_budget: float = Field(default=0, ge=0)
    exp_years: int = Field(default=0, ge=0, le=80)
    family_agree: bool = False
    no_allergy: bool = False
    has_infant: bool = False
    cross_city_ok: bool = False
    preferred_species: str = Field(default="", max_length=32)
    pref_tags: list[str] = Field(default_factory=list)


@router.get("/profile")
def get_profile(user=Depends(current_user), db=Depends(get_db)):
    row = db.execute(
        "SELECT * FROM adopter_profile WHERE user_id = ?",
        (user["user_id"],),
    ).fetchone()
    return dict(row) if row else None


@router.put("/profile")
def upsert_profile(
    payload: ProfilePayload,
    user=Depends(current_user),
    db=Depends(get_db),
):
    db.execute(
        """
        INSERT INTO adopter_profile(
          user_id, city, housing_type, sealed_window, landlord_ok,
          hours_per_day, monthly_budget, exp_years, family_agree,
          no_allergy, has_infant, cross_city_ok, preferred_species, pref_tags
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          city=excluded.city,
          housing_type=excluded.housing_type,
          sealed_window=excluded.sealed_window,
          landlord_ok=excluded.landlord_ok,
          hours_per_day=excluded.hours_per_day,
          monthly_budget=excluded.monthly_budget,
          exp_years=excluded.exp_years,
          family_agree=excluded.family_agree,
          no_allergy=excluded.no_allergy,
          has_infant=excluded.has_infant,
          cross_city_ok=excluded.cross_city_ok,
          preferred_species=excluded.preferred_species,
          pref_tags=excluded.pref_tags
        """,
        (
            user["user_id"],
            payload.city,
            payload.housing_type,
            int(payload.sealed_window),
            int(payload.landlord_ok),
            payload.hours_per_day,
            payload.monthly_budget,
            payload.exp_years,
            int(payload.family_agree),
            int(payload.no_allergy),
            int(payload.has_infant),
            int(payload.cross_city_ok),
            payload.preferred_species,
            json.dumps(payload.pref_tags, ensure_ascii=False),
        ),
    )
    db.commit()
    row = db.execute(
        "SELECT * FROM adopter_profile WHERE user_id = ?",
        (user["user_id"],),
    ).fetchone()
    return dict(row)


@router.get("/match")
def get_match(user=Depends(current_user), db=Depends(get_db)):
    return recommend(db, user["user_id"])
