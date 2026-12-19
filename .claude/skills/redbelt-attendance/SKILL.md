---
name: redbelt-attendance
description: Attendance registers, corrections and limited offline (PWA) attendance for the Red Belt ERP. Use when working on class sessions, registers, attendance statuses, bulk marking, corrections, the coach dashboard, the service worker, IndexedDB queueing, or sync/conflict handling.
---

# Red Belt attendance

## Rules

- Statuses: `present | absent | late | excused` (lookup-extensible only by approval).
- One record per `(class_session_id, student_id)` — unique constraint. Student must hold an enrolment valid
  on the session date at the session's branch, or be on an approved trial (CRM).
- Who: receptionists (branch scope) and coaches (assigned classes only). Window for coaches to edit: OD-006.
- Corrections never overwrite silently: store `attendance_corrections` (old status, new status, reason
  required, user, timestamp); current value updated in the same transaction.
- Session lifecycle: `scheduled → held | cancelled`; marking attendance sets `held`.

## Offline (PWA) — attendance only

- Cache: today's + next 7 days' schedule and class lists for the signed-in coach/receptionist.
- Each offline mark gets `client_uuid` (UUIDv7), `device_id`, `recorded_at_device`, `user_id`.
- Queue in IndexedDB; show per-register sync state (`saved on device`, `syncing`, `synced`, `needs review`).
- Sync endpoint `POST /attendance/sync` is idempotent on `client_uuid`; server re-validates permissions,
  enrolment and session state. Conflict (record already changed by someone else after the device's base
  version) → stored as `needs_review`, never auto-overwritten.
- Offline mode MUST NOT cache or allow financial actions, refunds, payroll or approvals. Session expiry
  while offline: queue kept, sync requires re-login.
