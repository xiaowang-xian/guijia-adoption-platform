from __future__ import annotations

import json
import sqlite3
from typing import Any

CARE_MAP = {"low": "低", "medium": "中", "high": "高"}


def parse_tags(value: Any) -> list[str]:
    try:
        parsed = json.loads(value or "[]")
    except (TypeError, json.JSONDecodeError):
        return []
    return [str(item) for item in parsed] if isinstance(parsed, list) else []


def need_window(animal: dict[str, Any]) -> bool:
    text = f"{animal.get('species') or ''}{animal.get('health') or ''}{animal.get('descr') or ''}"
    return animal.get("species") == "猫" or any(word in text for word in ("封窗", "坠楼"))


def animal_size(animal: dict[str, Any]) -> str:
    if animal.get("size"):
        return str(animal["size"])
    if animal.get("species") == "猫":
        return "小型"
    text = f"{animal.get('breed') or ''}{animal.get('descr') or ''}"
    large_words = ("肩高超限", "大型", "拉布拉多", "金毛", "阿拉斯加", "哈士奇", "牧羊犬")
    small_words = ("梗犬", "泰迪", "柯基", "比熊", "博美", "吉娃娃", "小型")
    if any(word in text for word in large_words):
        return "中大型"
    if any(word in text for word in small_words):
        return "小型"
    return "中型"


def media_url(path: Any) -> str | None:
    value = str(path or "").strip()
    if not value:
        return None
    if value.startswith(("http://", "https://", "data:", "/uploads/", "/static/")):
        return value
    return f"/static/{value}"


def parse_media_list(value: Any) -> list[str]:
    try:
        parsed = json.loads(value or "[]")
    except (TypeError, json.JSONDecodeError):
        parsed = []
    if not isinstance(parsed, list):
        return []
    urls = []
    for item in parsed:
        url = media_url(item)
        if url:
            urls.append(url)
    return urls


def serialize_animal(row: sqlite3.Row) -> dict[str, Any]:
    animal = dict(row)
    animal["tags"] = parse_tags(animal.get("tags"))
    photos = parse_media_list(animal.get("photos"))
    cover = media_url(animal.get("photo"))
    if not cover and photos:
        cover = photos[0]
    if cover and not animal.get("photo"):
        animal["photo"] = cover
    animal["photo_url"] = cover
    animal["photos"] = photos or ([cover] if cover else [])
    animal["video_url"] = media_url(animal.get("video_url")) or ""
    return animal


def list_animals(
    db: sqlite3.Connection,
    *,
    species: str | None = None,
    city: str | None = None,
    gender: str | None = None,
    care: str | None = None,
    neutered: int | None = None,
    vaccinated: int | None = None,
    size: str | None = None,
    window: str | None = None,
    q: str | None = None,
    status: str | None = "available",
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []

    if status and status != "all":
        clauses.append("status = ?")
        params.append(status)
    if species:
        clauses.append("species = ?")
        params.append(species)
    if city:
        clauses.append("city = ?")
        params.append(city)
    if gender:
        clauses.append("gender = ?")
        params.append(gender)
    if care:
        clauses.append("care_level = ?")
        params.append(CARE_MAP.get(care.lower(), care))
    if neutered is not None:
        clauses.append("neutered = ?")
        params.append(neutered)
    if vaccinated is not None:
        clauses.append("vaccinated = ?")
        params.append(vaccinated)
    if q:
        keyword = f"%{q.strip()}%"
        clauses.append("(name LIKE ? OR breed LIKE ? OR descr LIKE ? OR tags LIKE ?)")
        params.extend([keyword, keyword, keyword, keyword])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = db.execute(
        f"SELECT * FROM animal {where_sql} ORDER BY id",
        params,
    ).fetchall()

    items = [serialize_animal(row) for row in rows]
    if size:
        items = [item for item in items if animal_size(item) == size]
    if window == "need":
        items = [item for item in items if need_window(item)]
    elif window == "free":
        items = [item for item in items if not need_window(item)]
    return items


def get_animal(db: sqlite3.Connection, animal_id: int) -> dict[str, Any] | None:
    row = db.execute("SELECT * FROM animal WHERE id = ?", (animal_id,)).fetchone()
    if row is None or row["status"] == "pending":
        return None
    return serialize_animal(row)
