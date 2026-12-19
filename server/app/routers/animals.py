from __future__ import annotations

import json
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from ..database import get_db
from ..security import require_roles
from ..services import animal_service

router = APIRouter(prefix="/api/animals", tags=["动物档案"])


class AnimalPublishPayload(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    species: str = Field(default="猫", max_length=32)
    breed: str | None = Field(default="", max_length=80)
    age: str | None = Field(default="", max_length=32)
    gender: str | None = Field(default="", max_length=16)
    city: str = Field(default="西安", max_length=64)
    care_level: Literal["低", "中", "高"] = "中"
    monthly_cost: float = Field(default=0, ge=0)
    tags: list[str] = Field(default_factory=list)
    health: str | None = Field(default="", max_length=300)
    descr: str | None = Field(default="", max_length=2000)
    size: str | None = Field(default="中型", max_length=32)
    neutered: bool = False
    vaccinated: bool = False
    photo: str = Field(default="", max_length=500)
    photos: list[str] = Field(default_factory=list, max_length=9)
    video_url: str = Field(default="", max_length=500)


def normalize_media_url(value: str | None) -> str:
    url = (value or "").strip()
    if not url:
        return ""
    if url.startswith(("/uploads/", "/static/")):
        return url
    if url.startswith(("http://", "https://")):
        return url
    raise HTTPException(status_code=400, detail="媒体地址无效，请重新上传")


@router.get("")
def list_animals(
    species: str | None = None,
    city: str | None = None,
    gender: str | None = None,
    care: str | None = None,
    neutered: int | None = Query(default=None, ge=0, le=1),
    vaccinated: int | None = Query(default=None, ge=0, le=1),
    size: str | None = None,
    window: str | None = Query(default=None, pattern="^(need|free)$"),
    q: str | None = None,
    status_filter: str | None = Query(default="available", alias="status"),
    db=Depends(get_db),
):
    return animal_service.list_animals(
        db,
        species=species,
        city=city,
        gender=gender,
        care=care,
        neutered=neutered,
        vaccinated=vaccinated,
        size=size,
        window=window,
        q=q,
        status=status_filter,
    )


@router.post("", status_code=201)
def publish_animal(
    payload: AnimalPublishPayload,
    staff=Depends(require_roles("org", "admin")),
    db=Depends(get_db),
):
    org = db.execute(
        "SELECT id, city FROM organization WHERE user_id = ? AND status = 'approved' LIMIT 1",
        (staff["user_id"],),
    ).fetchone()
    if org is None and staff["role"] == "admin":
        org = db.execute(
            "SELECT id, city FROM organization WHERE status = 'approved' ORDER BY id LIMIT 1"
        ).fetchone()
    org_id = org["id"] if org else 1
    city = payload.city or (org["city"] if org else "西安")

    photos = [normalize_media_url(url) for url in payload.photos if str(url or "").strip()]
    photo = normalize_media_url(payload.photo) or (photos[0] if photos else "")
    video_url = normalize_media_url(payload.video_url)
    if not photo:
        raise HTTPException(status_code=400, detail="请至少上传一张动物照片，便于管理员审核")

    health_parts = [
        payload.health or "",
        "已绝育" if payload.neutered else "待绝育",
        "已免疫" if payload.vaccinated else "待免疫",
    ]
    cursor = db.execute(
        """
        INSERT INTO animal(
          org_id, name, species, breed, age, gender, city, care_level,
          monthly_cost, tags, status, health, descr, size, neutered, vaccinated,
          photo, photos, video_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            org_id,
            payload.name.strip(),
            payload.species,
            payload.breed,
            payload.age,
            payload.gender,
            city,
            payload.care_level,
            payload.monthly_cost,
            json.dumps(payload.tags, ensure_ascii=False),
            "；".join(part for part in health_parts if part),
            payload.descr,
            payload.size,
            int(payload.neutered),
            int(payload.vaccinated),
            photo,
            json.dumps(photos, ensure_ascii=False),
            video_url,
        ),
    )
    animal_id = cursor.lastrowid
    db.execute(
        "INSERT INTO review_record(target_type, target_id, status) VALUES('animal', ?, 'pending')",
        (animal_id,),
    )
    db.commit()
    return {"ok": True, "id": animal_id, "status": "pending"}


@router.get("/{animal_id}")
def get_animal(animal_id: int, db=Depends(get_db)):
    animal = animal_service.get_animal(db, animal_id)
    if animal is None:
        raise HTTPException(status_code=404, detail="动物档案不存在或未公开")
    return animal
