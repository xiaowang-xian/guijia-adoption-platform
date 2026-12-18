from __future__ import annotations

import secrets
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..config import settings
from ..database import get_db
from ..security import create_token, current_user

router = APIRouter(prefix="/api/auth", tags=["本地鉴权"])


class DevLoginRequest(BaseModel):
    user_id: str = Field(min_length=1, max_length=64)
    nickname: str | None = Field(default=None, max_length=32)
    role: Literal["citizen", "org", "admin"] | None = None
    avatar: int = 0


class RegisterRequest(BaseModel):
    nickname: str = Field(min_length=2, max_length=12)
    role: Literal["citizen", "org"] = "citizen"
    org_name: str | None = Field(default=None, max_length=100)
    org_city: str = Field(default="西安", max_length=64)
    avatar: int = Field(default=0, ge=0, le=3)


def _token_payload(user) -> dict:
    user_data = dict(user)
    return {
        "access_token": create_token(user_data["user_id"], user_data["role"]),
        "token_type": "bearer",
        "user": user_data,
    }


@router.post("/dev-token")
def dev_token(payload: DevLoginRequest, db=Depends(get_db)):
    if not settings.allow_dev_login:
        raise HTTPException(status_code=404, detail="开发登录未启用")

    user = db.execute(
        "SELECT user_id, role, nickname, avatar FROM app_user WHERE user_id = ?",
        (payload.user_id,),
    ).fetchone()

    if user is None:
        role = payload.role or "citizen"
        nickname = payload.nickname or payload.user_id
        db.execute(
            "INSERT INTO app_user(user_id, role, nickname, avatar) VALUES(?, ?, ?, ?)",
            (payload.user_id, role, nickname, payload.avatar),
        )
        if payload.role == "org":
            cursor = db.execute(
                "INSERT INTO organization(user_id, name, city, status) VALUES(?, ?, ?, 'pending')",
                (payload.user_id, payload.org_name if hasattr(payload, "org_name") else nickname, "西安"),
            )
            db.execute(
                "INSERT INTO review_record(target_type, target_id, status) VALUES('org', ?, 'pending')",
                (cursor.lastrowid,),
            )
        db.commit()
        user = db.execute(
            "SELECT user_id, role, nickname, avatar FROM app_user WHERE user_id = ?",
            (payload.user_id,),
        ).fetchone()

    return _token_payload(user)


@router.post("/register")
def register(payload: RegisterRequest, db=Depends(get_db)):
    if not settings.allow_dev_login:
        raise HTTPException(status_code=404, detail="本地注册接口未启用")

    user_id = "u_" + secrets.token_hex(8)
    db.execute(
        "INSERT INTO app_user(user_id, role, nickname, avatar) VALUES(?, 'citizen', ?, ?)",
        (user_id, payload.nickname, payload.avatar),
    )

    if payload.role == "org":
        org_name = (payload.org_name or "").strip() or f"{payload.nickname}的救助站"
        cursor = db.execute(
            "INSERT INTO organization(user_id, name, city, status) VALUES(?, ?, ?, 'pending')",
            (user_id, org_name, payload.org_city),
        )
        db.execute(
            "INSERT INTO review_record(target_type, target_id, status) VALUES('org', ?, 'pending')",
            (cursor.lastrowid,),
        )

    db.commit()
    user = db.execute(
        "SELECT user_id, role, nickname, avatar FROM app_user WHERE user_id = ?",
        (user_id,),
    ).fetchone()
    return _token_payload(user)


@router.get("/me")
def me(user=Depends(current_user)):
    return user
