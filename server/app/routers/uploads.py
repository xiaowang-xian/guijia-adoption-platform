from __future__ import annotations

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from ..config import settings
from ..security import require_roles

router = APIRouter(prefix="/api/uploads", tags=["文件上传"])

IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
VIDEO_TYPES = {
    "video/mp4": ".mp4",
    "video/webm": ".webm",
    "video/quicktime": ".mov",
}


@router.post("")
async def upload_media(
    file: UploadFile = File(...),
    staff=Depends(require_roles("org", "admin")),
):
    content_type = (file.content_type or "").lower()
    if content_type in IMAGE_TYPES:
        kind = "image"
        max_bytes = settings.max_image_bytes
        ext = IMAGE_TYPES[content_type]
    elif content_type in VIDEO_TYPES:
        kind = "video"
        max_bytes = settings.max_video_bytes
        ext = VIDEO_TYPES[content_type]
    else:
        raise HTTPException(status_code=400, detail="仅支持 JPG/PNG/WebP/GIF 图片或 MP4/WebM/MOV 视频")

    # 按年月分目录，避免单目录文件过多。
    month_dir = settings.upload_dir / datetime.now().strftime("%Y%m")
    month_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}{ext}"
    target = month_dir / filename

    size = 0
    try:
        with target.open("wb") as out:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > max_bytes:
                    raise HTTPException(
                        status_code=413,
                        detail=f"{'图片' if kind == 'image' else '视频'}不能超过 {max_bytes // 1024 // 1024}MB",
                    )
                out.write(chunk)
    except HTTPException:
        target.unlink(missing_ok=True)
        raise
    finally:
        await file.close()

    relative = target.relative_to(settings.upload_dir).as_posix()
    return {
        "ok": True,
        "kind": kind,
        "url": f"/uploads/{relative}",
        "size": size,
        "filename": filename,
    }
