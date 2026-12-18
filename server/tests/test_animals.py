from .conftest import make_animal


def test_animal_list_filters_species_and_serializes_photo(client, db):
    make_animal(db, 1, "黄嘻嘻", "狗")
    make_animal(db, 2, "布朗尼", "猫")
    make_animal(db, 3, "芒果核", "猫", status="off")

    response = client.get("/api/animals", params={"species": "猫"})

    assert response.status_code == 200
    data = response.json()
    assert [item["id"] for item in data] == [2]
    assert data[0]["tags"] == ["亲人"]
    assert data[0]["photo_url"] == "/static/animals/test.jpg"


def test_pending_animal_detail_is_not_public(client, db):
    make_animal(db, 1, "待审核动物", "猫", status="pending")

    response = client.get("/api/animals/1")

    assert response.status_code == 404
