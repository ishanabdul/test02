"use client";
import { Alert, Badge, ErrorState, Icon, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ReasonDialog } from "@/components/form-drawer";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, IMPORT_STATUS } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { ImportDetail } from "@/lib/types";
import { useApi } from "@/lib/use-api";

const ROW_STATUS = {
  valid: { label: "Ready", tone: "success" },
  duplicate: { label: "Possible duplicate", tone: "warning" },
  error: { label: "Problem", tone: "danger" },
} as const;

/** One import: what was found in each row, then approve, discard or undo. */
export default function ImportPage() {
  const { id } = useParams<{ id: string }>();
  const { canOrgWide, me } = useSession();
  const toast = useToast();
  const q = useApi<ImportDetail>(`/imports/${id}`);
  const [show, setShow] = useState<"all" | "problems">("all");
  const [withDuplicates, setWithDuplicates] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);
  if (q.error) return <ErrorState message={q.error} onRetry={q.reload} />;
  const b = q.data;
  if (!b) return <div className="page subtle">Loading…</div>;
  const ready = b.validRows + (withDuplicates ? b.duplicateRows : 0);
  const rows = b.rows.filter((r) => show === "all" || r.status !== "valid" || r.messages.length > 0);
  const act = async (path: string, body: object, msg: string) => {
    setBusy(true);
    setFailure(null);
    try {
      await api(`/imports/${b.id}/${path}`, { method: "POST", body, version: b.version });
      toast(msg);
      q.reload();
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const ownUpload = b.fourEyes && me?.user.id === b.uploadedBy;

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <p className="page-meta">
            <Link href="/imports">Import data</Link>
          </p>
          <h1 className="page-title">{b.fileName}</h1>
          <p className="page-desc">
            Uploaded {formatDateTime(b.createdAt)} ·{" "}
            <Badge tone={IMPORT_STATUS[b.status]?.tone}>{IMPORT_STATUS[b.status]?.label}</Badge>
          </p>
        </div>
        <div className="page-actions" style={{ flexWrap: "wrap" }}>
          {b.errorRows + b.duplicateRows > 0 ? (
            <a className="btn btn--secondary" href={`/api/v1/imports/${b.id}/rejects`} download>
              <Icon name="download" /> Download problem rows
            </a>
          ) : null}
          {b.status === "validated" && canOrgWide("import.run") ? (
            <button
              type="button"
              className="btn btn--secondary"
              disabled={busy}
              onClick={() => void act("discard", {}, "Import discarded")}
            >
              Discard
            </button>
          ) : null}
          {b.status === "committed" && canOrgWide("import.approve") ? (
            <button type="button" className="btn btn--secondary" onClick={() => setUndoing(true)}>
              <Icon name="undo-2" /> Undo import
            </button>
          ) : null}
        </div>
      </div>

      {failure ? <Alert tone="danger">{failure}</Alert> : null}
      {b.status === "rolled_back" ? (
        <Alert tone="warning" title="This import was undone">
          {b.rollbackReason} The imported students were withdrawn; nothing was deleted.
        </Alert>
      ) : null}

      <section className="card" aria-label="Summary">
        <div className="card__body">
          <div className="row" style={{ flexWrap: "wrap", gap: 24 }}>
            {[
              ["Rows", b.totalRows],
              ["Ready", b.validRows],
              ["Possible duplicates", b.duplicateRows],
              ["Problems", b.errorRows],
              ...(b.createdCount !== null ? [["Students added", b.createdCount] as const] : []),
            ].map(([label, n]) => (
              <div key={label}>
                <div className="cell-sub">{label}</div>
                <strong className="num">{n}</strong>
              </div>
            ))}
          </div>
          {b.createdByBranch.length ? (
            <p className="subtle" style={{ marginBlockStart: 12 }}>
              Added per branch: {b.createdByBranch.map((c) => `${c.branchName} ${c.students}`).join(", ")}
            </p>
          ) : null}
        </div>
        {b.status === "validated" && canOrgWide("import.approve") ? (
          <div className="card__body stack" style={{ borderBlockStart: "1px solid var(--border)" }}>
            {b.duplicateRows > 0 ? (
              <label className="row" style={{ gap: 8 }}>
                <input
                  type="checkbox"
                  checked={withDuplicates}
                  onChange={(e) => setWithDuplicates(e.target.checked)}
                />
                Also import the {b.duplicateRows} possible duplicates (only if you checked they are different
                people)
              </label>
            ) : null}
            {ownUpload ? (
              <Alert tone="info">Someone other than the person who uploaded this file must approve it.</Alert>
            ) : (
              <div>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={busy || ready === 0}
                  onClick={() =>
                    void act("commit", { includeDuplicates: withDuplicates }, "Students imported")
                  }
                >
                  Import {ready} {ready === 1 ? "student" : "students"}
                </button>
              </div>
            )}
          </div>
        ) : null}
      </section>

      <section className="card" aria-labelledby="sec-rows">
        <div className="card__head">
          <h2 className="card__title" id="sec-rows">
            Rows
          </h2>
          <span className="spacer" />
          <div className="segmented" role="group" aria-label="Show rows">
            <button type="button" aria-pressed={show === "all"} onClick={() => setShow("all")}>
              All
            </button>
            <button type="button" aria-pressed={show === "problems"} onClick={() => setShow("problems")}>
              Needs a look
            </button>
          </div>
        </div>
        <div className="table-wrap" tabIndex={0}>
          <table className="table" aria-label="Import rows">
            <thead>
              <tr>
                <th className="num">Row</th>
                <th>Student</th>
                <th>Result</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const name = r.data
                  ? `${r.data.firstName} ${r.data.lastName}`
                  : Object.values(r.raw).slice(0, 2).join(" ") || "(blank)";
                return (
                  <tr key={r.id}>
                    <td className="num">{r.rowNumber}</td>
                    <td>
                      {r.studentId ? <Link href={`/students/${r.studentId}`}>{name}</Link> : name}
                      {r.data ? <div className="cell-sub">{r.data.branchName}</div> : null}
                    </td>
                    <td>
                      <Badge tone={ROW_STATUS[r.status].tone}>{ROW_STATUS[r.status].label}</Badge>
                    </td>
                    <td>
                      {r.messages.length === 0
                        ? "—"
                        : r.messages.map((m, i) => (
                            <div key={i} className={m.level === "error" ? "" : "cell-sub"}>
                              {m.text}
                            </div>
                          ))}
                      {r.guardianReused ? (
                        <div className="cell-sub">Linked to an existing guardian</div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {undoing ? (
        <ReasonDialog
          title="Undo import"
          intro="The imported students are withdrawn and their guardian links ended. Nothing is deleted. This is refused once anything (an enrolment, invoice, attendance) was added to them."
          action="Undo import"
          danger
          onClose={() => setUndoing(false)}
          send={(reason) =>
            api(`/imports/${b.id}/rollback`, { method: "POST", body: { reason }, version: b.version })
          }
          onDone={() => {
            setUndoing(false);
            toast("Import undone");
            q.reload();
          }}
        />
      ) : null}
    </div>
  );
}
