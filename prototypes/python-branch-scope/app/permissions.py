"""Permission catalogue and default role templates.

Business logic checks *permissions*, never role names or branch identities.
Roles are data: the templates below are only seeded once and can be edited,
extended or replaced by administrators at runtime.

Scope model
-----------
A role is granted to a user through a ``RoleAssignment`` which is either:

* organisation-scoped (``branch_id IS NULL``) - permissions apply to every
  branch, including branches created in the future; or
* branch-scoped (``branch_id`` set) - permissions apply to that branch only.

Permissions in ``ORG_ONLY_PERMISSIONS`` are only honoured when granted at
organisation scope (e.g. creating a branch cannot be a branch-level right).
"""

from __future__ import annotations

# --- catalogue -------------------------------------------------------------

PERMISSIONS: dict[str, str] = {
    # Branch administration
    "branch.read": "View branch details",
    "branch.create": "Create new branches",
    "branch.update": "Edit branch details",
    "branch.activate": "Activate or deactivate branches",
    "branch.assign_staff": "Assign employees, coaches and branch managers",
    # People
    "employee.read": "View employees",
    "employee.write": "Create and edit employees",
    "student.read": "View full student records",
    "student.read_assigned": "View limited student info for own classes (coach)",
    "student.write": "Create and edit students",
    "enrolment.read": "View enrolments",
    "enrolment.write": "Create and change enrolments",
    # Programmes and classes
    "programme.read": "View activities and programmes",
    "programme.write": "Configure activities and programmes",
    "class.read": "View all classes",
    "class.read_assigned": "View only classes the user coaches",
    "class.write": "Configure class schedules and sessions",
    "attendance.read": "View attendance",
    "attendance.write": "Record attendance for any class",
    "attendance.write_assigned": "Record attendance for own classes (coach)",
    # Finance
    "fee.read": "View fee structures",
    "fee.manage": "Configure fee structures",
    "finance.read": "View invoices, payments and expenses",
    "invoice.write": "Issue and void invoices",
    "payment.write": "Record payments",
    "expense.write": "Record expenses",
    "payroll.read": "View payroll and allocations",
    "payroll.write": "Run payroll",
    # Facilities and inventory
    "facility.read": "View facilities and bookings",
    "facility.write": "Manage facilities",
    "booking.write": "Create and cancel facility bookings",
    "inventory.read": "View inventory and stock",
    "inventory.write": "Record stock movements and transfers",
    "inventory.catalogue": "Manage the organisation item catalogue",
    # Reporting and administration
    "report.read": "View branch reports",
    "report.compare": "Compare and consolidate across branches",
    "security.manage": "Manage users, roles and role assignments",
    "audit.read": "View the audit log",
}

ORG_ONLY_PERMISSIONS: frozenset[str] = frozenset(
    {
        "branch.create",
        "inventory.catalogue",
        "security.manage",
    }
)

READ_ONLY_PERMISSIONS: frozenset[str] = frozenset(
    p for p in PERMISSIONS if p.endswith((".read", ".read_assigned")) or p == "report.compare"
)

ALL = frozenset(PERMISSIONS)

# --- default role templates (seed data only) -------------------------------
# ``scope`` is a hint for administrators and the UI: "organisation" roles are
# normally assigned without a branch, "branch" roles with one. The engine does
# not depend on it.

DEFAULT_ROLES: dict[str, dict] = {
    "owner": {
        "name": "Owner / Director",
        "scope": "organisation",
        "permissions": sorted(ALL),
    },
    "general_manager": {
        "name": "General Manager",
        "scope": "organisation",
        "permissions": sorted(ALL - {"security.manage"}),
    },
    "branch_manager": {
        "name": "Branch Manager",
        "scope": "branch",
        "permissions": sorted(
            {
                "branch.read", "branch.update", "branch.assign_staff",
                "employee.read", "student.read", "student.write",
                "enrolment.read", "enrolment.write",
                "programme.read", "programme.write",
                "class.read", "class.write", "attendance.read", "attendance.write",
                "fee.read", "fee.manage", "finance.read", "invoice.write",
                "payment.write", "expense.write", "payroll.read",
                "facility.read", "facility.write", "booking.write",
                "inventory.read", "inventory.write", "report.read",
            }
        ),
    },
    "receptionist": {
        "name": "Receptionist",
        "scope": "branch",
        "permissions": sorted(
            {
                "branch.read", "student.read", "student.write",
                "enrolment.read", "enrolment.write", "programme.read",
                "class.read", "attendance.read", "attendance.write",
                "fee.read", "finance.read", "invoice.write", "payment.write",
                "facility.read", "booking.write", "inventory.read",
                "inventory.write",
            }
        ),
    },
    "coach": {
        "name": "Coach",
        "scope": "branch",
        "permissions": sorted(
            {
                "branch.read", "programme.read", "class.read_assigned",
                "student.read_assigned", "attendance.write_assigned",
                "facility.read",
            }
        ),
    },
    "accountant": {
        "name": "Accountant",
        "scope": "branch",
        "permissions": sorted(
            {
                "branch.read", "student.read", "enrolment.read", "employee.read",
                "fee.read", "fee.manage", "finance.read", "invoice.write",
                "payment.write", "expense.write", "payroll.read", "payroll.write",
                "inventory.read", "report.read", "report.compare",
            }
        ),
    },
    "auditor": {
        "name": "Auditor",
        "scope": "branch",
        "permissions": sorted(
            (READ_ONLY_PERMISSIONS - {"class.read_assigned", "student.read_assigned"})
            | {"audit.read"}
        ),
    },
}


def validate_permissions(perms: list[str] | set[str]) -> list[str]:
    unknown = sorted(set(perms) - ALL)
    if unknown:
        raise ValueError(f"Unknown permissions: {', '.join(unknown)}")
    return sorted(set(perms))
