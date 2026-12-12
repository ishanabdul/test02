"use client";
import {
  ALL_PERMISSIONS,
  ORG_ONLY_PERMISSIONS,
  PERMISSIONS,
  PRIVILEGED_PERMISSIONS,
  type Permission,
} from "@redbelt/shared";
import {
  Alert,
  Badge,
  EmptyState,
  ErrorState,
  Field,
  Icon,
  Modal,
  SkeletonRows,
  useToast,
} from "@redbelt/ui";
import { useState } from "react";
import { api, ApiError, errorMessage } from "@/lib/api";
import { plural } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Role } from "@/lib/types";
import { useApi } from "@/lib/use-api";

/** Display groups for the permission checklist, by the permission's first segment. */
const GROUPS: { label: string; prefixes: string[] }[] = [
  { label: "Branches", prefixes: ["branch"] },
  { label: "People and HR", prefixes: ["employee", "hr", "student", "enrolment", "crm"] },
  { label: "Academy", prefixes: ["programme", "class", "attendance", "booking", "facility"] },
  { label: "Finance", prefixes: ["finance", "fee", "invoice", "payment", "refund", "expense"] },
  { label: "Payroll", prefixes: ["payroll"] },
  { label: "Inventory", prefixes: ["inventory"] },
  { label: "Reports, imports and administration", prefixes: ["report", "import", "audit", "security"] },
];

function grouped(): { label: string; perms: Permission[] }[] {
  const used = new Set<Permission>();
  const out = GROUPS.map((g) => {
    const perms = ALL_PERMISSIONS.filter((p) => g.prefixes.includes(p.split(".")[0] ?? ""));
    perms.forEach((p) => used.add(p));
    return { label: g.label, perms };
  });
  const rest = ALL_PERMISSIONS.filter((p) => !used.has(p));
  if (rest.length) out.push({ label: "Other", perms: rest });
  return out.filter((g) => g.perms.length);
}

export default function RolesPage() {
  const { canOrgWide } = useSession();
  const canRead = canOrgWide("security.users.manage");
  const canManage = canOrgWide("security.roles.manage");
  const list = useApi<{ data: Role[] }>(canRead ? "/roles" : null);
  const toast = useToast();
  const [editing, setEditing] = useState<Role | "new" | null>(null);
  const [form, setForm] = useState({
    key: "",
    name: "",
    description: "",
    permissions: new Set<string>(),
    isActive: true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!canRead)
    return (
      <div className="page">
        <h1 className="page-title">Roles</h1>
        <section className="card">
          <div className="card__body subtle">
            Viewing roles needs organisation-wide user administration rights.
          </div>
        </section>
      </div>
    );

  const viewOnly = editing !== null && editing !== "new" && (editing.isSystem || !canManage);

  function openRole(r: Role | "new") {
    setForm(
      r === "new"
        ? { key: "", name: "", description: "", permissions: new Set(), isActive: true }
        : {
            key: r.key,
            name: r.name,
            description: r.description,
            permissions: new Set(r.permissions),
            isActive: r.isActive,
          },
    );
    setErrors({});
    setFailure(null);
    setEditing(r);
  }

  function toggle(p: string, on: boolean) {
    setForm((f) => {
      const next = new Set(f.permissions);
      if (on) next.add(p);
      else next.delete(p);
      return { ...f, permissions: next };
    });
  }

  async function save() {
    if (viewOnly || editing === null) return;
    const errs: Record<string, string> = {};
    if (editing === "new" && !/^[a-z][a-z0-9_]{1,62}$/.test(form.key))
      errs.key = "Use 2–63 lowercase letters, digits or underscores, starting with a letter.";
    if (form.name.trim().length < 2) errs.name = "Enter a role name.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setFailure(null);
    const permissions = ALL_PERMISSIONS.filter((p) => form.permissions.has(p));
    try {
      if (editing === "new") {
        await api("/roles", {
          method: "POST",
          body: { key: form.key, name: form.name.trim(), description: form.description.trim(), permissions },
        });
        toast(`${form.name.trim()} created`);
      } else {
        await api(`/roles/${editing.id}`, {
          method: "PATCH",
          body: {
            name: form.name.trim(),
            description: form.description.trim(),
            permissions,
            isActive: form.isActive,
          },
          version: editing.version,
        });
        toast(`${form.name.trim()} saved`);
      }
      setEditing(null);
      list.reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_FAILED") setErrors(e.fieldErrors());
      else if (e instanceof ApiError && e.code === "ROLE_KEY_TAKEN")
        setErrors({ key: "This key is already used by another role." });
      else setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const rows = list.data?.data ?? [];
  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Roles</h1>
          <p className="page-desc">
            A role is a set of permissions. It is granted to a user for one branch or for all branches.
          </p>
        </div>
        {canManage ? (
          <div className="page-actions">
            <button type="button" className="btn btn--primary" onClick={() => openRole("new")}>
              <Icon name="plus" /> New role
            </button>
          </div>
        ) : null}
      </div>
      <section className="card">
        {list.error ? (
          <ErrorState message={list.error} onRetry={list.reload} />
        ) : !list.loading && rows.length === 0 ? (
          <EmptyState icon="shield-check" title="No roles" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Role</th>
                  <th className="hide-mobile">Description</th>
                  <th className="num">Permissions</th>
                  <th>Type</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody aria-busy={list.loading}>
                {list.loading ? (
                  <SkeletonRows columns={5} rows={5} />
                ) : (
                  rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        {r.name}
                        <div className="cell-sub mono">{r.key}</div>
                      </td>
                      <td className="hide-mobile">{r.description || <span className="subtle">—</span>}</td>
                      <td className="num">{r.permissions.length}</td>
                      <td>
                        {r.isSystem ? (
                          <Badge tone="plain">Built-in</Badge>
                        ) : (
                          <Badge tone="info">Custom</Badge>
                        )}{" "}
                        {r.isActive ? null : <Badge>Inactive</Badge>}
                      </td>
                      <td className="row-actions">
                        <button type="button" className="btn btn--ghost btn--sm" onClick={() => openRole(r)}>
                          {r.isSystem || !canManage ? "View" : "Edit"}
                          <span className="sr-only"> {r.name}</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        variant="drawer"
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "New role" : viewOnly ? form.name : `Edit ${form.name}`}
        busy={busy}
        onSubmit={save}
        footer={
          viewOnly ? (
            <button type="button" className="btn btn--secondary" onClick={() => setEditing(null)}>
              Close
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setEditing(null)}
                disabled={busy}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn--primary" disabled={busy}>
                {busy ? "Saving…" : editing === "new" ? "Create role" : "Save changes"}
              </button>
            </>
          )
        }
      >
        {failure ? (
          <div style={{ marginBlockEnd: 16 }}>
            <Alert tone="danger">{failure}</Alert>
          </div>
        ) : null}
        <div className="stack">
          {editing !== null && editing !== "new" && editing.isSystem ? (
            <Alert tone="info">
              Built-in roles cannot be changed. Create a custom role to adjust permissions.
            </Alert>
          ) : null}
          {editing === "new" ? (
            <Field
              label="Key"
              help="Internal identifier, e.g. front_desk_lead. It cannot be changed later."
              error={errors.key}
            >
              {(p) => (
                <input
                  {...p}
                  className="input mono"
                  value={form.key}
                  onChange={(e) => setForm({ ...form, key: e.target.value })}
                  maxLength={63}
                  autoComplete="off"
                />
              )}
            </Field>
          ) : null}
          <Field label="Name" error={errors.name}>
            {(p) => (
              <input
                {...p}
                className="input"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                maxLength={80}
                disabled={viewOnly}
              />
            )}
          </Field>
          <Field label="Description" optional error={errors.description}>
            {(p) => (
              <textarea
                {...p}
                className="textarea"
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                maxLength={500}
                disabled={viewOnly}
              />
            )}
          </Field>
          {editing !== null && editing !== "new" && !viewOnly ? (
            <label className="check">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              />{" "}
              Active (inactive roles cannot be newly assigned)
            </label>
          ) : null}
          <div>
            <div className="label">Permissions · {plural(form.permissions.size, "selected", "selected")}</div>
            {errors.permissions ? (
              <div className="error-text">
                <Icon name="circle-alert" /> {errors.permissions}
              </div>
            ) : null}
            <p className="help">
              <Badge tone="brand">All branches only</Badge> works only when the role is granted for all
              branches. <Badge tone="warning">Sensitive</Badge> gives access to sensitive data or approvals
              and uses a shorter idle timeout.
            </p>
            {grouped().map((g) => (
              <fieldset key={g.label} className="perm-group">
                <legend>{g.label}</legend>
                {g.perms.map((p) => (
                  <label key={p} className="check">
                    <input
                      type="checkbox"
                      checked={form.permissions.has(p)}
                      onChange={(e) => toggle(p, e.target.checked)}
                      disabled={viewOnly}
                    />
                    <span>
                      {PERMISSIONS[p]}{" "}
                      {ORG_ONLY_PERMISSIONS.has(p) ? <Badge tone="brand">All branches only</Badge> : null}{" "}
                      {PRIVILEGED_PERMISSIONS.has(p) ? <Badge tone="warning">Sensitive</Badge> : null}
                      <span className="cell-sub mono" style={{ display: "block" }}>
                        {p}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
