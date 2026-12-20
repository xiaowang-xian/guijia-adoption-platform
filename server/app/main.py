from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .config import settings
from .database import ensure_schema
from .routers import animals, applications, auth, collaboration, community, content, profiles, uploads


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    ensure_schema()
    yield


app = FastAPI(title=settings.app_name, version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(profiles.router)
app.include_router(animals.router)
app.include_router(applications.router)
app.include_router(collaboration.router)
app.include_router(community.router)
app.include_router(content.router)
app.include_router(uploads.router)

settings.upload_dir.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=settings.upload_dir), name="uploads")

if settings.static_dir.exists():
    app.mount("/static", StaticFiles(directory=settings.static_dir), name="static")


@app.get("/api/health", tags=["系统"])
def health():
    return {"status": "ok", "service": "adoption-api", "version": "0.1.0"}


# 同源托管前端构建产物；必须放在所有 /api 路由之后挂载。
if settings.web_dist_dir.exists():
    app.mount("/", StaticFiles(directory=settings.web_dist_dir, html=True), name="web")
