from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class AnimalOut(BaseModel):
    id: int
    org_id: int | None = None
    name: str
    species: str | None = None
    breed: str | None = None
    age: str | None = None
    gender: str | None = None
    city: str | None = None
    care_level: str | None = None
    monthly_cost: float | None = None
    tags: list[str] = Field(default_factory=list)
    status: str | None = None
    health: str | None = None
    descr: str | None = None
    size: str | None = None
    neutered: int | None = None
    vaccinated: int | None = None
    photo: str | None = None
    photo_url: str | None = None
    photos: list[str] = Field(default_factory=list)
    video_url: str | None = None
    source_url: str | None = None
    sponsor: str | None = None


class ApplicationCreate(BaseModel):
    animal_id: int
    reason: str = Field(default="希望领养", min_length=1, max_length=500)


class ApplicationTransition(BaseModel):
    action: Literal["approve", "reject"]
    reason: str | None = Field(default=None, max_length=500)


class ApplicationRecordCreate(BaseModel):
    type: Literal["interview", "home_check", "signing", "followup", "general"] = "followup"
    result: str | None = Field(default=None, max_length=200)
    content: str = Field(min_length=1, max_length=1000)


class ApplicationMessageCreate(BaseModel):
    content: str = Field(min_length=1, max_length=1000)


class AgreementSignRequest(BaseModel):
    signature: str | None = Field(default=None, max_length=64)


class ApplicationOut(BaseModel):
    id: int
    user_id: str
    animal_id: int
    reason: str | None = None
    status: str
    reject_reason: str | None = None
    resubmit_count: int | None = 0
    created_at: str | None = None
    animal_name: str | None = None
    animal_photo_url: str | None = None


class DevLoginRequest(BaseModel):
    user_id: str = Field(min_length=1, max_length=64)
