from __future__ import annotations

from fastapi import APIRouter, Depends, Query, status

from ..database import get_db
from ..schemas import ApplicationCreate, ApplicationTransition
from ..security import current_user, require_roles
from ..services import application_service

router = APIRouter(prefix="/api/applications", tags=["领养申请"])


@router.post("", status_code=status.HTTP_201_CREATED)
def create_application(
    payload: ApplicationCreate,
    user=Depends(current_user),
    db=Depends(get_db),
):
    return application_service.create_application(
        db,
        user_id=user["user_id"],
        animal_id=payload.animal_id,
        reason=payload.reason,
    )


@router.get("/mine")
def list_my_applications(user=Depends(current_user), db=Depends(get_db)):
    return application_service.list_my_applications(db, user["user_id"])


@router.get("")
def list_applications(
    status_filter: str | None = Query(default=None, alias="status"),
    staff=Depends(require_roles("org", "admin")),
    db=Depends(get_db),
):
    return application_service.list_applications(db, status_filter)


@router.post("/{application_id}/transition")
def transition_application(
    application_id: int,
    payload: ApplicationTransition,
    staff=Depends(require_roles("org", "admin")),
    db=Depends(get_db),
):
    return application_service.transition_application(
        db,
        application_id=application_id,
        action="reject" if payload.action == "reject" else "approve",
        reason=payload.reason,
    )


@router.post("/{application_id}/withdraw")
def withdraw_application(
    application_id: int,
    user=Depends(current_user),
    db=Depends(get_db),
):
    return application_service.withdraw_application(
        db,
        application_id=application_id,
        user_id=user["user_id"],
    )


@router.post("/{application_id}/resubmit")
def resubmit_application(
    application_id: int,
    user=Depends(current_user),
    db=Depends(get_db),
):
    return application_service.resubmit_application(
        db,
        application_id=application_id,
        user_id=user["user_id"],
    )
