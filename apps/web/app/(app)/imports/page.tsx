"use client";
import { Badge, EmptyState, ErrorState, Field, Icon } from "@redbelt/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormDrawer, useSubmit } from "@/components/form-drawer";
import { api } from "@/lib/api";
import { formatDateTime, IMPORT_STATUS } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { ImportBatch } from "@/lib/types";
import { useApi } from "@/lib/use-api";

/** Bring students and guardians in from a spreadsheet: check, preview, approve, undo (MIG). */
export default function ImportsPage() {
  const { canOrgWide } = useSession();
  const q = useApi<{ data: ImportBatch[] }>("/imports");
  const [uploading, setUploading] = useState(false);
  const rows = q.data?.data ?? [];
  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Import data</h1>
          <p className="page-desc">
            Bring students and their guardians in from a spreadsheet. Every row is checked first; nothing is
            added until someone approves it, and an import can be undone until records are added to it.
          </p>
        </div>
        {canOrgWide("import.run") ? (
          <div className="page-actions">
            <a className="btn btn--secondary" href="/api/v1/imports/template" download>
              <Icon name="download" /> Download template
            </a>
            <button type="button" className="btn btn--primary" onClick={() => setUploading(true)}>
              <Icon name="upload" /> Upload file
            </button>
          </div>
        ) : null}
      </div>
      <section className="card">
        {q.error ? (
          <ErrorState message={q.error} onRetry={q.reload} />
        ) : rows.length === 0 && !q.loading ? (
          <EmptyState icon="upload" title="No imports yet">
            Download the template, fill it in (or save your own sheet as CSV), then upload it.
          </EmptyState>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table" aria-label="Imports">
              <thead>
                <tr>
                  <th>File</th>
                  <th className="num">Rows</th>
                  <th className="num">Ready</th>
                  <th className="num">Problems</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <Link href={`/imports/${b.id}`}>{b.fileName}</Link>
                      <div className="cell-sub">{formatDateTime(b.createdAt)}</div>
                    </td>
                    <td className="num">{b.totalRows}</td>
                    <td className="num">{b.validRows}</td>
                    <td className="num">{b.errorRows + b.duplicateRows}</td>
                    <td>
                      <Badge tone={IMPORT_STATUS[b.status]?.tone}>{IMPORT_STATUS[b.status]?.label}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {uploading ? <UploadDialog onClose={() => setUploading(false)} /> : null}
    </div>
  );
}

function UploadDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const f = useSubmit();
  return (
    <FormDrawer
      title="Upload a file"
      action="Check file"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        if (!file) return f.setErrors({ file: "Choose a CSV file." });
        if (!/\.csv$/i.test(file.name))
          return f.setErrors({ file: "Use a CSV file. In Excel: File, Save As, CSV UTF-8." });
        void f.run(async () => {
          const text = await file.text();
          const r = await api<ImportBatch>(
            `/imports?kind=students&fileName=${encodeURIComponent(file.name)}`,
            { method: "POST", text: { body: text, type: "text/csv" } },
          );
          router.push(`/imports/${r.data.id}`);
        });
      }}
    >
      <Field
        label="CSV file"
        error={f.errors.file}
        help="One student per row. Columns: first name, last name and branch are required; the template shows the rest."
      >
        {(p) => (
          <input
            {...p}
            className="input"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        )}
      </Field>
      <p className="subtle">
        Checking adds nothing. You will see every row and its problems before anything is imported.
      </p>
    </FormDrawer>
  );
}
