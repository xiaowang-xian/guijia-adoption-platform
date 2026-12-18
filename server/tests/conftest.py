from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

SERVER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER_DIR))

from app.config import settings  # noqa: E402
from app.database import connect, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.security import create_token  # noqa: E402


@pytest.fixture
def db(tmp_path):
    settings.db_path = tmp_path / "test_adoption.db"
    init_db(seed_demo=False, seed_real_data=False)
    conn = connect()
    try:
        yield conn
    finally:
        conn.close()


@pytest.fixture
def client(db):
    with TestClient(app) as test_client:
        yield test_client


def make_user(conn, user_id: str, role: str, nickname: str = "测试用户") -> None:
    conn.execute(
        "INSERT INTO app_user(user_id, role, nickname) VALUES (?, ?, ?)",
        (user_id, role, nickname),
    )
    conn.commit()


def make_animal(
    conn,
    animal_id: int,
    name: str,
    species: str,
    status: str = "available",
    *,
    photo: str = "animals/test.jpg",
) -> None:
    conn.execute(
        """
        INSERT INTO animal(
          id, org_id, name, species, breed, age, gender, city, care_level,
          monthly_cost, tags, status, health, descr, photo, neutered, vaccinated
        ) VALUES (?, 1, ?, ?, '测试品种', '1岁', '母', '西安', '中', 500,
          '["亲人"]', ?, '已免疫', '测试描述', ?, 1, 1)
        """,
        (animal_id, name, species, status, photo),
    )
    conn.commit()


def make_profile(conn, user_id: str) -> None:
    conn.execute(
        """
        INSERT INTO adopter_profile(
          user_id, city, housing_type, sealed_window, landlord_ok,
          hours_per_day, monthly_budget, exp_years, family_agree,
          no_allergy, has_infant, cross_city_ok, preferred_species, pref_tags
        ) VALUES (?, '西安', 'own', 1, 1, 3, 800, 2, 1, 1, 0, 1, '猫', '[]')
        """,
        (user_id,),
    )
    conn.commit()


def auth_headers(user_id: str, role: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_token(user_id, role)}"}
