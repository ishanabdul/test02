"""Authentication and branch-scoped authorisation.

Every service receives an :class:`AccessContext`. It answers two questions:

* ``ctx.require(perm, branch_id)`` - may this user do *perm* at that branch?
* ``ctx.scope(stmt, Model.branch_id, perm)`` - restrict a SQL query to the
  branches where the user holds *perm*.

The scope is applied inside the SQL statement, so data from other branches is
never loaded, counted, or returned - the frontend never does the filtering.
"""

from __future__ import annotations

import hashlib
import secrets
from dataclasses import dataclass, field
from typing import Annotated

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import false, select
from sqlalchemy.orm import Session

from . import models
from .db import get_db
from .permissions import ORG_ONLY_PERMISSIONS


class _AllBranches:
    """Sentinel: permission held organisation-wide (covers future branches)."""

    def __repr__(self) -> str:
        return "ALL_BRANCHES"


ALL_BRANCHES = _AllBranches()
BranchScope = _AllBranches | frozenset[int]


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def issue_token(db: Session, user: models.User, label: str | None = None) -> str:
    token = secrets.token_urlsafe(32)
    db.add(models.ApiToken(user_id=user.id, token_hash=hash_token(token), label=label))
    db.flush()
    return token


@dataclass
class AccessContext:
    user: models.User
    org_permissions: frozenset[str] = frozenset()
    branch_permissions: dict[int, frozenset[str]] = field(default_factory=dict)

    # -- construction -----------------------------------------------------
    @classmethod
    def for_user(cls, user: models.User) -> AccessContext:
        org: set[str] = set()
        per_branch: dict[int, set[str]] = {}
        for a in user.assignments:
            perms = set(a.role.permissions or [])
            if a.branch_id is None:
                org |= perms
            else:
                per_branch.setdefault(a.branch_id, set()).update(perms - ORG_ONLY_PERMISSIONS)
        return cls(
            user=user,
            org_permissions=frozenset(org),
            branch_permissions={b: frozenset(p) for b, p in per_branch.items()},
        )

    # -- queries ----------------------------------------------------------
    @property
    def employee_id(self) -> int | None:
        return self.user.employee_id

    def has(self, perm: str, branch_id: int | None = None) -> bool:
        if perm in self.org_permissions:
            return True
        if perm in ORG_ONLY_PERMISSIONS:
            return False
        if branch_id is None:
            return False
        return perm in self.branch_permissions.get(branch_id, frozenset())

    def has_anywhere(self, perm: str) -> bool:
        return perm in self.org_permissions or any(perm in p for p in self.branch_permissions.values())

    def branches_with(self, *perms: str) -> BranchScope:
        """Branches where the user holds ANY of ``perms``."""
        if any(p in self.org_permissions for p in perms):
            return ALL_BRANCHES
        return frozenset(b for b, p in self.branch_permissions.items() if any(x in p for x in perms))

    def require(self, perm: str, branch_id: int | None = None) -> None:
        if not self.has(perm, branch_id):
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Missing permission '{perm}' for this scope")

    def require_any(self, perms: tuple[str, ...], branch_id: int) -> str:
        for p in perms:
            if self.has(p, branch_id):
                return p
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"Missing permission ({' | '.join(perms)}) for this branch")

    def scope(self, stmt, branch_column, *perms: str):
        """Add ``WHERE branch_column IN (<allowed branches>)`` to a statement."""
        allowed = self.branches_with(*perms)
        if allowed is ALL_BRANCHES:
            return stmt
        if not allowed:
            return stmt.where(false())
        return stmt.where(branch_column.in_(sorted(allowed)))

    def check_branch_ids(self, branch_ids: list[int] | None, *perms: str) -> list[int] | None:
        """Validate an explicit branch filter. Returns None for 'all permitted'."""
        if not branch_ids:
            return None
        allowed = self.branches_with(*perms)
        if allowed is not ALL_BRANCHES:
            denied = sorted(set(branch_ids) - allowed)
            if denied:
                raise HTTPException(status.HTTP_403_FORBIDDEN, f"No access to branch(es) {denied}")
        return sorted(set(branch_ids))


def get_access(
    db: Annotated[Session, Depends(get_db)],
    authorization: Annotated[str | None, Header()] = None,
) -> AccessContext:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing bearer token")
    token = authorization.split(" ", 1)[1].strip()
    row = db.scalar(
        select(models.ApiToken).where(
            models.ApiToken.token_hash == hash_token(token), models.ApiToken.revoked_at.is_(None)
        )
    )
    user = db.get(models.User, row.user_id) if row else None
    if not user or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token")
    return AccessContext.for_user(user)


Access = Annotated[AccessContext, Depends(get_access)]
DB = Annotated[Session, Depends(get_db)]
