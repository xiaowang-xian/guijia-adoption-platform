from __future__ import annotations

from fastapi import APIRouter, Depends

from ..database import get_db
from ..schemas import (
    AgreementSignRequest,
    ApplicationMessageCreate,
    ApplicationRecordCreate,
)
from ..security import current_user
from ..services import collaboration_service

router = APIRouter(prefix="/api/applications", tags=["申请协同记录"])


@router.get("/followups/tasks")
def get_followup_tasks(
    db: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(current_user),
):
    return collaboration_service.followup_tasks(db, user)


@router.get("/{application_id}/collaboration")
def get_collaboration(
    application_id: int,
    user=Depends(current_user),
    db=Depends(get_db),
):
    return collaboration_service.collaboration_detail(db, application_id, user)


@router.post("/{application_id}/records", status_code=201)
def add_record(
    application_id: int,
    payload: ApplicationRecordCreate,
    user=Depends(current_user),
    db=Depends(get_db),
):
    return collaboration_service.add_record(
        db,
        application_id,
        user,
        record_type=payload.type,
        result=payload.result,
        content=payload.content,
    )


@router.post("/{application_id}/messages", status_code=201)
def add_message(
    application_id: int,
    payload: ApplicationMessageCreate,
    user=Depends(current_user),
    db=Depends(get_db),
):
    return collaboration_service.add_message(db, application_id, user, payload.content)


@router.post("/{application_id}/agreement/sign")
def sign_agreement(
    application_id: int,
    payload: AgreementSignRequest,
    user=Depends(current_user),
    db=Depends(get_db),
):
    return collaboration_service.sign_agreement(
        db,
        application_id,
        user,
        payload.signature,
    )
