from .conftest import auth_headers, make_user


PNG_BYTES = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4"
    "890000000d49444154789c6360000002000100ffff03000006000557bfabd400"
    "00000049454e44ae426082"
)


def test_org_uploads_media_publishes_animal_and_admin_sees_preview(client, db, monkeypatch, tmp_path):
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    make_user(db, "org1", "org", "救助站")
    make_user(db, "admin1", "admin", "管理员")

    upload = client.post(
        "/api/uploads",
        headers=auth_headers("org1", "org"),
        files={"file": ("cat.png", PNG_BYTES, "image/png")},
    )
    assert upload.status_code == 200, upload.text
    photo_url = upload.json()["url"]
    assert photo_url.startswith("/uploads/")

    video = client.post(
        "/api/uploads",
        headers=auth_headers("org1", "org"),
        files={"file": ("cat.mp4", b"fake-mp4", "video/mp4")},
    )
    assert video.status_code == 200, video.text
    video_url = video.json()["url"]

    rejected = client.post(
        "/api/animals",
        headers=auth_headers("org1", "org"),
        json={"name": "无图猫", "species": "猫"},
    )
    assert rejected.status_code == 400

    created = client.post(
        "/api/animals",
        headers=auth_headers("org1", "org"),
        json={
            "name": "上传测试猫",
            "species": "猫",
            "city": "西安",
            "photo": photo_url,
            "photos": [photo_url],
            "video_url": video_url,
            "descr": "有图有视频",
        },
    )
    assert created.status_code == 201, created.text
    animal_id = created.json()["id"]

    reviews = client.get("/api/reviews", headers=auth_headers("admin1", "admin"))
    assert reviews.status_code == 200
    review = next(item for item in reviews.json() if item["target_id"] == animal_id)
    assert review["target"]["name"] == "上传测试猫"
    assert review["target"]["photos"] == [photo_url]
    assert review["target"]["video_url"] == video_url


def test_admin_can_update_home_content_and_publish_article(client, db):
    make_user(db, "admin1", "admin", "管理员")
    make_user(db, "citizen1", "citizen", "市民")

    initial = client.get("/api/site-content")
    assert initial.status_code == 200
    assert initial.json()["title_accent"] == "家"

    forbidden = client.put(
        "/api/admin/site-content",
        headers=auth_headers("citizen1", "citizen"),
        json={"subtitle": "无权修改"},
    )
    assert forbidden.status_code == 403

    updated = client.put(
        "/api/admin/site-content",
        headers=auth_headers("admin1", "admin"),
        json={
            "kicker": "TEST KICKER",
            "title_line1": "测试标题",
            "title_accent": "核心",
            "title_line2": "。",
            "subtitle": "管理员可维护",
            "primary_cta": "看动物",
            "secondary_cta": "去匹配",
            "notice": "本周开放日",
        },
    )
    assert updated.status_code == 200, updated.text

    public = client.get("/api/site-content")
    assert public.json()["notice"] == "本周开放日"

    article = client.post(
        "/api/admin/articles",
        headers=auth_headers("admin1", "admin"),
        json={
            "title": "首页公告测试",
            "category": "平台公告",
            "summary": "管理员发布的摘要",
            "body": "管理员发布的正文",
            "top": True,
        },
    )
    assert article.status_code == 201, article.text

    listed = client.get("/api/articles")
    assert listed.status_code == 200
    assert any(item["title"] == "首页公告测试" and item["summary"] == "管理员发布的摘要" for item in listed.json())
