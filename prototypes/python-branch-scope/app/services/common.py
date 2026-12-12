from __future__ import annotations

from typing import TypeVar

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models
from ..security import AccessContext

T = TypeVar("T")


def not_found(what: str = "Resource") -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, f"{what} not found")


def get_scoped(db: Session, ctx: AccessContext, model: type[T], obj_id: int, *perms: str) -> T:
    """Load a branch-owned row by id *through* the access scope.

    Rows outside the caller's branches are reported as 404, not 403, so their
    existence is not disclosed.
    """
    stmt = ctx.scope(select(model).where(model.id == obj_id), model.branch_id, *perms)
    obj = db.scalar(stmt)
    if obj is None:
        raise not_found(model.__name__)
    return obj


def get_branch(db: Session, branch_id: int) -> models.Branch:
    branch = db.get(models.Branch, branch_id)
    if branch is None:
        raise not_found("Branch")
    return branch


def require_active_branch(db: Session, branch_id: int) -> models.Branch:
    """New operational activity is only allowed at active branches.

    Reading, reporting and correcting history at inactive branches stays possible.
    """
    branch = get_branch(db, branch_id)
    if not branch.is_active:
        raise HTTPException(status.HTTP_409_CONFLICT, f"Branch '{branch.code}' is inactive")
    return branch


def audit(
    db: Session,
    ctx: AccessContext | None,
    action: str,
    entity: str,
    entity_id: int | None,
    branch_id: int | None = None,
    **detail,
) -> None:
    db.add(
        models.AuditLog(
            user_id=ctx.user.id if ctx else None,
            branch_id=branch_id,
            action=action,
            entity=entity,
            entity_id=entity_id,
            detail={k: (str(v) if not isinstance(v, (int, float, str, bool, type(None), list, dict)) else v)
                    for k, v in detail.items()},
        )
    )


def next_number(db: Session, branch: models.Branch, kind: str, prefix: str) -> str:
    seq = db.get(models.BranchSequence, (branch.id, kind), with_for_update=True)
    if seq is None:
        seq = models.BranchSequence(branch_id=branch.id, kind=kind, next_value=1)
        db.add(seq)
        db.flush()
    value = seq.next_value
    seq.next_value = value + 1
    return f"{prefix}-{branch.code}-{value:06d}"


def coach_class_ids(db: Session, ctx: AccessContext):
    """Subquery of class ids the current user coaches."""
    emp = ctx.employee_id if ctx.employee_id is not None else -1
    return select(models.ClassCoach.class_id).where(models.ClassCoach.employee_id == emp)
