"""Database model for a dynamically managed multi-branch organisation.

Design rules
------------
* Branches are rows. Nothing in the code depends on how many exist, what they
  are called or what their ids are.
* Every operational record carries a ``branch_id``. Where a record hangs off a
  branch-owned parent, a composite foreign key ``(parent_id, branch_id)``
  guarantees at database level that the child can never belong to a different
  branch than its parent.
* People (students, employees, users) are organisation-level identities. Their
  relationship to branches is expressed through assignment/enrolment rows, so
  one person can be linked to any number of branches.
* Nothing branch-related is ever deleted: foreign keys use ``RESTRICT`` and
  branches are deactivated, never removed.
"""

from __future__ import annotations

import datetime as dt
from decimal import Decimal

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    Time,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base

Money = Numeric(18, 3)


def _now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def branch_fk() -> Mapped[int]:
    return mapped_column(ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)


class Timestamped:
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=_now, server_default=func.now())
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now, server_default=func.now()
    )


# ---------------------------------------------------------------------------
# Branches
# ---------------------------------------------------------------------------


class Branch(Timestamped, Base):
    __tablename__ = "branches"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)  # admin-chosen, used in document numbers
    name: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(30), default="academy")  # academy | head_office | ...
    address: Mapped[str | None] = mapped_column(Text)
    city: Mapped[str | None] = mapped_column(String(100))
    phone: Mapped[str | None] = mapped_column(String(50))
    email: Mapped[str | None] = mapped_column(String(200))
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    currency: Mapped[str] = mapped_column(String(3), default="USD")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    opened_on: Mapped[dt.date | None] = mapped_column(Date)
    deactivated_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    deactivation_reason: Mapped[str | None] = mapped_column(Text)
    settings: Mapped[dict] = mapped_column(JSON, default=dict)


class BranchSequence(Base):
    """Per-branch document numbering (invoices, receipts...)."""

    __tablename__ = "branch_sequences"

    branch_id: Mapped[int] = mapped_column(ForeignKey("branches.id", ondelete="RESTRICT"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(30), primary_key=True)
    next_value: Mapped[int] = mapped_column(Integer, default=1)


# ---------------------------------------------------------------------------
# Security
# ---------------------------------------------------------------------------


class User(Timestamped, Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(200), unique=True)
    full_name: Mapped[str] = mapped_column(String(200))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    employee_id: Mapped[int | None] = mapped_column(ForeignKey("employees.id", ondelete="RESTRICT"), unique=True)

    assignments: Mapped[list[RoleAssignment]] = relationship(back_populates="user", lazy="selectin")


class ApiToken(Base):
    __tablename__ = "api_tokens"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    label: Mapped[str | None] = mapped_column(String(100))
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=_now)
    revoked_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


class Role(Timestamped, Base):
    __tablename__ = "roles"

    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(50), unique=True)
    name: Mapped[str] = mapped_column(String(100))
    scope_hint: Mapped[str] = mapped_column(String(20), default="branch")
    permissions: Mapped[list[str]] = mapped_column(JSON, default=list)
    is_system: Mapped[bool] = mapped_column(Boolean, default=False)


class RoleAssignment(Base):
    """Grants a role to a user, organisation-wide (branch_id NULL) or for one branch."""

    __tablename__ = "role_assignments"
    __table_args__ = (UniqueConstraint("user_id", "role_id", "branch_id", name="uq_role_assignment"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id", ondelete="RESTRICT"))
    branch_id: Mapped[int | None] = mapped_column(ForeignKey("branches.id", ondelete="RESTRICT"), index=True)
    granted_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=_now)

    user: Mapped[User] = relationship(back_populates="assignments")
    role: Mapped[Role] = relationship(lazy="joined")


class AuditLog(Base):
    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    branch_id: Mapped[int | None] = mapped_column(ForeignKey("branches.id", ondelete="RESTRICT"), index=True)
    action: Mapped[str] = mapped_column(String(50))
    entity: Mapped[str] = mapped_column(String(50))
    entity_id: Mapped[int | None] = mapped_column(Integer)
    detail: Mapped[dict] = mapped_column(JSON, default=dict)


# ---------------------------------------------------------------------------
# Employees and coaches
# ---------------------------------------------------------------------------


class Employee(Timestamped, Base):
    __tablename__ = "employees"

    id: Mapped[int] = mapped_column(primary_key=True)
    full_name: Mapped[str] = mapped_column(String(200))
    email: Mapped[str | None] = mapped_column(String(200))
    phone: Mapped[str | None] = mapped_column(String(50))
    job_title: Mapped[str | None] = mapped_column(String(100))
    is_coach: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    monthly_salary: Mapped[Decimal | None] = mapped_column(Money)

    branch_assignments: Mapped[list[EmployeeBranchAssignment]] = relationship(
        back_populates="employee", lazy="selectin"
    )


class EmployeeBranchAssignment(Base):
    """Controlled link between an employee and a branch.

    ``position`` is free text configured by admins (e.g. "Branch Manager",
    "Head Coach"); ``is_manager`` marks branch managers. ``allocation_percent``
    drives default payroll cost allocation across branches.
    """

    __tablename__ = "employee_branch_assignments"
    __table_args__ = (
        CheckConstraint("allocation_percent >= 0 AND allocation_percent <= 100", name="ck_alloc_pct"),
        Index("ix_eba_active", "employee_id", "branch_id", "end_date"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id", ondelete="RESTRICT"), index=True)
    branch_id: Mapped[int] = branch_fk()
    position: Mapped[str] = mapped_column(String(100))
    is_manager: Mapped[bool] = mapped_column(Boolean, default=False)
    allocation_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=0)
    start_date: Mapped[dt.date] = mapped_column(Date, default=dt.date.today)
    end_date: Mapped[dt.date | None] = mapped_column(Date)

    employee: Mapped[Employee] = relationship(back_populates="branch_assignments")


# ---------------------------------------------------------------------------
# Activities, programmes, fees
# ---------------------------------------------------------------------------


class Activity(Timestamped, Base):
    """Organisation-wide catalogue (e.g. a martial art or sport)."""

    __tablename__ = "activities"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True)
    description: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class Programme(Timestamped, Base):
    """An activity as offered at a particular branch (level, age group...)."""

    __tablename__ = "programmes"
    __table_args__ = (UniqueConstraint("id", "branch_id", name="uq_programme_branch"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    branch_id: Mapped[int] = branch_fk()
    activity_id: Mapped[int] = mapped_column(ForeignKey("activities.id", ondelete="RESTRICT"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    level: Mapped[str | None] = mapped_column(String(100))
    min_age: Mapped[int | None] = mapped_column(Integer)
    max_age: Mapped[int | None] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class FeeStructure(Timestamped, Base):
    """Fee definition. ``branch_id`` NULL = organisation default.

    Resolution order for a programme at a branch: branch+programme, branch+activity,
    org+activity. Validity windows keep historical prices intact.
    """

    __tablename__ = "fee_structures"

    id: Mapped[int] = mapped_column(primary_key=True)
    branch_id: Mapped[int | None] = mapped_column(ForeignKey("branches.id", ondelete="RESTRICT"), index=True)
    activity_id: Mapped[int | None] = mapped_column(ForeignKey("activities.id", ondelete="RESTRICT"))
    programme_id: Mapped[int | None] = mapped_column(ForeignKey("programmes.id", ondelete="RESTRICT"))
    name: Mapped[str] = mapped_column(String(200))
    amount: Mapped[Decimal] = mapped_column(Money)
    currency: Mapped[str] = mapped_column(String(3))
    billing_period: Mapped[str] = mapped_column(String(20), default="monthly")
    effective_from: Mapped[dt.date] = mapped_column(Date)
    effective_to: Mapped[dt.date | None] = mapped_column(Date)


# ---------------------------------------------------------------------------
# Facilities
# ---------------------------------------------------------------------------


class Facility(Timestamped, Base):
    __tablename__ = "facilities"
    __table_args__ = (UniqueConstraint("id", "branch_id", name="uq_facility_branch"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    branch_id: Mapped[int] = branch_fk()
    name: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str | None] = mapped_column(String(50))
    capacity: Mapped[int | None] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class FacilityBooking(Timestamped, Base):
    __tablename__ = "facility_bookings"
    __table_args__ = (
        ForeignKeyConstraint(
            ["facility_id", "branch_id"], ["facilities.id", "facilities.branch_id"], ondelete="RESTRICT"
        ),
        CheckConstraint("ends_at > starts_at", name="ck_booking_range"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    branch_id: Mapped[int] = branch_fk()
    facility_id: Mapped[int] = mapped_column(Integer, index=True)
    starts_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True))
    purpose: Mapped[str] = mapped_column(String(200))
    class_session_id: Mapped[int | None] = mapped_column(ForeignKey("class_sessions.id", ondelete="RESTRICT"))
    status: Mapped[str] = mapped_column(String(20), default="confirmed")  # confirmed | cancelled


# ---------------------------------------------------------------------------
# Classes and attendance
# ---------------------------------------------------------------------------


class ClassSchedule(Timestamped, Base):
    """A recurring class at a branch."""

    __tablename__ = "class_schedules"
    __table_args__ = (
        UniqueConstraint("id", "branch_id", name="uq_class_branch"),
        ForeignKeyConstraint(
            ["programme_id", "branch_id"], ["programmes.id", "programmes.branch_id"], ondelete="RESTRICT"
        ),
        ForeignKeyConstraint(
            ["facility_id", "branch_id"], ["facilities.id", "facilities.branch_id"], ondelete="RESTRICT"
        ),
        CheckConstraint("weekday BETWEEN 0 AND 6", name="ck_weekday"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    branch_id: Mapped[int] = branch_fk()
    programme_id: Mapped[int] = mapped_column(Integer, index=True)
    facility_id: Mapped[int | None] = mapped_column(Integer)
    name: Mapped[str] = mapped_column(String(200))
    weekday: Mapped[int] = mapped_column(Integer)  # 0 = Monday
    start_time: Mapped[dt.time] = mapped_column(Time)
    end_time: Mapped[dt.time] = mapped_column(Time)
    capacity: Mapped[int | None] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    coaches: Mapped[list[ClassCoach]] = relationship(lazy="selectin")


class ClassCoach(Base):
    __tablename__ = "class_coaches"
    __table_args__ = (UniqueConstraint("class_id", "employee_id", name="uq_class_coach"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("class_schedules.id", ondelete="CASCADE"), index=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id", ondelete="RESTRICT"), index=True)


class ClassSession(Timestamped, Base):
    __tablename__ = "class_sessions"
    __table_args__ = (
        UniqueConstraint("id", "branch_id", name="uq_session_branch"),
        UniqueConstraint("class_id", "session_date", name="uq_session_date"),
        ForeignKeyConstraint(
            ["class_id", "branch_id"], ["class_schedules.id", "class_schedules.branch_id"], ondelete="RESTRICT"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    branch_id: Mapped[int] = branch_fk()
    class_id: Mapped[int] = mapped_column(Integer, index=True)
    session_date: Mapped[dt.date] = mapped_column(Date, index=True)
    status: Mapped[str] = mapped_column(String(20), default="scheduled")  # scheduled | held | cancelled


# ---------------------------------------------------------------------------
# Students and enrolments
# ---------------------------------------------------------------------------


class Student(Timestamped, Base):
    """Organisation-level person. Branch links live in ``Enrolment``.

    ``registered_branch_id`` records where the student was first registered so
    that branch can see them before any enrolment exists; it does not limit
    which branches the student may enrol at.
    """

    __tablename__ = "students"

    id: Mapped[int] = mapped_column(primary_key=True)
    registered_branch_id: Mapped[int] = mapped_column(ForeignKey("branches.id", ondelete="RESTRICT"), index=True)
    full_name: Mapped[str] = mapped_column(String(200))
    date_of_birth: Mapped[dt.date | None] = mapped_column(Date)
    gender: Mapped[str | None] = mapped_column(String(20))
    guardian_name: Mapped[str | None] = mapped_column(String(200))
    phone: Mapped[str | None] = mapped_column(String(50))
    email: Mapped[str | None] = mapped_column(String(200))
    address: Mapped[str | None] = mapped_column(Text)
    emergency_contact: Mapped[str | None] = mapped_column(String(200))
    medical_notes: Mapped[str | None] = mapped_column(Text)
    rank: Mapped[str | None] = mapped_column(String(50))  # belt / grade
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class Enrolment(Timestamped, Base):
    """One student x one branch x one programme. A student may hold many."""

    __tablename__ = "enrolments"
    __table_args__ = (
        UniqueConstraint("id", "branch_id", name="uq_enrolment_branch"),
        ForeignKeyConstraint(
            ["programme_id", "branch_id"], ["programmes.id", "programmes.branch_id"], ondelete="RESTRICT"
        ),
        Index("ix_enrolment_student_branch", "student_id", "branch_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    branch_id: Mapped[int] = branch_fk()
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="RESTRICT"))
    programme_id: Mapped[int] = mapped_column(Integer, index=True)
    fee_structure_id: Mapped[int | None] = mapped_column(ForeignKey("fee_structures.id", ondelete="RESTRICT"))
    status: Mapped[str] = mapped_column(String(20), default="active")  # active | paused | ended
    start_date: Mapped[dt.date] = mapped_column(Date)
    end_date: Mapped[dt.date | None] = mapped_column(Date)


class Attendance(Base):
    __tablename__ = "attendance"
    __table_args__ = (
        UniqueConstraint("session_id", "student_id", name="uq_attendance"),
        ForeignKeyConstraint(
            ["session_id", "branch_id"], ["class_sessions.id", "class_sessions.branch_id"], ondelete="RESTRICT"
        ),
        ForeignKeyConstraint(
            ["enrolment_id", "branch_id"], ["enrolments.id", "enrolments.branch_id"], ondelete="RESTRICT"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    branch_id: Mapped[int] = branch_fk()
    session_id: Mapped[int] = mapped_column(Integer, index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="RESTRICT"), index=True)
    enrolment_id: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(20))  # present | absent | late | excused
    recorded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    recorded_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=_now)


# ---------------------------------------------------------------------------
# Finance
# ---------------------------------------------------------------------------


class Invoice(Timestamped, Base):
    __tablename__ = "invoices"
    __table_args__ = (
        UniqueConstraint("id", "branch_id", name="uq_invoice_branch"),
        ForeignKeyConstraint(
            ["enrolment_id", "branch_id"], ["enrolments.id", "enrolments.branch_id"], ondelete="RESTRICT"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    branch_id: Mapped[int] = branch_fk()
    number: Mapped[str] = mapped_column(String(50), unique=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("students.id", ondelete="RESTRICT"), index=True)
    enrolment_id: Mapped[int | None] = mapped_column(Integer)
    issue_date: Mapped[dt.date] = mapped_column(Date, index=True)
    due_date: Mapped[dt.date | None] = mapped_column(Date)
    currency: Mapped[str] = mapped_column(String(3))
    total: Mapped[Decimal] = mapped_column(Money)
    status: Mapped[str] = mapped_column(String(20), default="issued")  # issued | paid | partially_paid | void
    lines: Mapped[list[InvoiceLine]] = relationship(lazy="selectin", cascade="all, delete-orphan")


class InvoiceLine(Base):
    __tablename__ = "invoice_lines"

    id: Mapped[int] = mapped_column(primary_key=True)
    invoice_id: Mapped[int] = mapped_column(ForeignKey("invoices.id", ondelete="CASCADE"), index=True)
    description: Mapped[str] = mapped_column(String(300))
    quantity: Mapped[Decimal] = mapped_column(Numeric(12, 3), default=1)
    unit_price: Mapped[Decimal] = mapped_column(Money)
    amount: Mapped[Decimal] = mapped_column(Money)
    fee_structure_id: Mapped[int | None] = mapped_column(ForeignKey("fee_structures.id", ondelete="RESTRICT"))
    activity_id: Mapped[int | None] = mapped_column(ForeignKey("activities.id", ondelete="RESTRICT"))


class Payment(Timestamped, Base):
    __tablename__ = "payments"
    __table_args__ = (
        ForeignKeyConstraint(
            ["invoice_id", "branch_id"], ["invoices.id", "invoices.branch_id"], ondelete="RESTRICT"
        ),
        CheckConstraint("amount > 0", name="ck_payment_positive"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    branch_id: Mapped[int] = branch_fk()
    invoice_id: Mapped[int] = mapped_column(Integer, index=True)
    amount: Mapped[Decimal] = mapped_column(Money)
    currency: Mapped[str] = mapped_column(String(3))
    method: Mapped[str] = mapped_column(String(30))
    paid_on: Mapped[dt.date] = mapped_column(Date, index=True)
    reference: Mapped[str | None] = mapped_column(String(100))


class Expense(Timestamped, Base):
    """Expense booked against a branch (the primary accounting dimension).

    Organisation overheads are booked against a branch of kind ``head_office``
    (or any branch the organisation chooses) - no special-case code.
    """

    __tablename__ = "expenses"

    id: Mapped[int] = mapped_column(primary_key=True)
    branch_id: Mapped[int] = branch_fk()
    category: Mapped[str] = mapped_column(String(100), index=True)
    cost_centre: Mapped[str | None] = mapped_column(String(100))
    activity_id: Mapped[int | None] = mapped_column(ForeignKey("activities.id", ondelete="RESTRICT"))
    description: Mapped[str] = mapped_column(String(300))
    amount: Mapped[Decimal] = mapped_column(Money)
    currency: Mapped[str] = mapped_column(String(3))
    spent_on: Mapped[dt.date] = mapped_column(Date, index=True)


class PayrollEntry(Timestamped, Base):
    __tablename__ = "payroll_entries"
    __table_args__ = (UniqueConstraint("employee_id", "period", name="uq_payroll_period"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id", ondelete="RESTRICT"), index=True)
    period: Mapped[str] = mapped_column(String(7))  # YYYY-MM
    gross: Mapped[Decimal] = mapped_column(Money)
    currency: Mapped[str] = mapped_column(String(3))
    allocations: Mapped[list[PayrollAllocation]] = relationship(lazy="selectin", cascade="all, delete-orphan")


class PayrollAllocation(Base):
    """Splits a payroll cost across the branches the employee works for."""

    __tablename__ = "payroll_allocations"

    id: Mapped[int] = mapped_column(primary_key=True)
    payroll_entry_id: Mapped[int] = mapped_column(ForeignKey("payroll_entries.id", ondelete="CASCADE"), index=True)
    branch_id: Mapped[int] = branch_fk()
    percent: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    amount: Mapped[Decimal] = mapped_column(Money)


# ---------------------------------------------------------------------------
# Inventory
# ---------------------------------------------------------------------------


class InventoryItem(Timestamped, Base):
    """Organisation-wide catalogue; stock is per branch via movements."""

    __tablename__ = "inventory_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    sku: Mapped[str] = mapped_column(String(50), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    unit_cost: Mapped[Decimal] = mapped_column(Money, default=0)
    unit_price: Mapped[Decimal] = mapped_column(Money, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class StockMovement(Base):
    """Append-only ledger. Branch stock = SUM(quantity) for (branch, item)."""

    __tablename__ = "stock_movements"
    __table_args__ = (Index("ix_stock_branch_item", "branch_id", "item_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    branch_id: Mapped[int] = branch_fk()
    item_id: Mapped[int] = mapped_column(ForeignKey("inventory_items.id", ondelete="RESTRICT"))
    quantity: Mapped[Decimal] = mapped_column(Numeric(12, 3))  # +in / -out
    kind: Mapped[str] = mapped_column(String(20))  # receipt | sale | adjustment | transfer_in | transfer_out
    unit_cost: Mapped[Decimal | None] = mapped_column(Money)
    transfer_ref: Mapped[str | None] = mapped_column(String(50), index=True)
    note: Mapped[str | None] = mapped_column(String(300))
    moved_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    recorded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
