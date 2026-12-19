"use client";
import { EmptyState, ErrorState, Icon, SkeletonRows } from "@redbelt/ui";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, humanAction } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { AuditEntry, Page } from "@/lib/types";

/** Query string without cursor, e.g. "branchId=…&entity=branch". Changing it restarts the list. */
export function AuditList({ query, showBranch = true }: { query: string; showBranch?: boolean }) {
  const { branchName } = useSession();
  const [rows, setRows] = useState<AuditEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(
    async (after: string | null) => {
      const mine = ++seq.current;
      setLoading(true);
      setError(null);
      try {
        const qs = [query, "limit=50", after ? `cursor=${after}` : ""].filter(Boolean).join("&");
        const r = await api<Page<AuditEntry>>(`/audit-log?${qs}`);
        if (mine !== seq.current) return;
        setRows((prev) => (after ? [...prev, ...r.data.data] : r.data.data));
        setCursor(r.data.nextCursor);
      } catch (e) {
        if (mine === seq.current) setError(errorMessage(e));
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    },
    [query],
  );

  useEffect(() => {
    setRows([]);
    setOpen(null);
    void load(null);
  }, [load]);

  const cols = showBranch ? 6 : 5;
  if (error && rows.length === 0) return <ErrorState message={error} onRetry={() => void load(null)} />;
  if (!loading && rows.length === 0)
    return (
      <EmptyState icon="file-text" title="No activity found">
        Changes appear here as soon as they are made.
      </EmptyState>
    );

  return (
    <>
      <div className="table-wrap" tabIndex={0}>
        <table className="table">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>Action</th>
              <th className="hide-mobile">Record</th>
              {showBranch ? <th className="hide-mobile">Branch</th> : null}
              <th>
                <span className="sr-only">Details</span>
              </th>
            </tr>
          </thead>
          <tbody aria-busy={loading}>
            {rows.map((r) => {
              const hasDetail = Boolean(r.before || r.after || r.reason);
              const expanded = open === r.id;
              return (
                <Fragment key={r.id}>
                  <tr>
                    <td className="nowrap">{formatDateTime(r.at)}</td>
                    <td>
                      {r.actor ? (
                        <div>
                          {r.actor.fullName}
                          <div className="cell-sub">{r.actor.email}</div>
                        </div>
                      ) : (
                        <span className="subtle">System</span>
                      )}
                    </td>
                    <td>
                      {humanAction(r.action)}
                      {r.reason ? <div className="cell-sub">Reason: {r.reason}</div> : null}
                    </td>
                    <td className="hide-mobile">
                      {r.entity}
                      {r.entityId ? <div className="code">{r.entityId.slice(0, 8)}</div> : null}
                    </td>
                    {showBranch ? (
                      <td className="hide-mobile">
                        {r.branchId ? branchName(r.branchId) : <span className="subtle">Organisation</span>}
                      </td>
                    ) : null}
                    <td className="row-actions">
                      {hasDetail ? (
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          aria-expanded={expanded}
                          onClick={() => setOpen(expanded ? null : r.id)}
                        >
                          {expanded ? "Hide" : "Details"}
                          <Icon name={expanded ? "chevron-down" : "chevron-right"} />
                        </button>
                      ) : null}
                    </td>
                  </tr>
                  {expanded ? (
                    <tr>
                      <td colSpan={cols}>
                        <Diff before={r.before} after={r.after} />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
            {loading ? <SkeletonRows columns={cols} rows={rows.length ? 2 : 5} /> : null}
          </tbody>
        </table>
      </div>
      {error && rows.length ? <ErrorState message={error} onRetry={() => void load(cursor)} /> : null}
      {cursor && !loading ? (
        <div className="load-more">
          <button type="button" className="btn btn--secondary" onClick={() => void load(cursor)}>
            Load older entries
          </button>
        </div>
      ) : null}
    </>
  );
}

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "string") return v;
  return JSON.stringify(v);
}

function Diff({
  before,
  after,
}: {
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}) {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])].filter(
    (k) => JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k]),
  );
  if (keys.length === 0) return <p className="subtle">No field changes recorded.</p>;
  return (
    <table className="diff">
      <thead>
        <tr>
          <th>Field</th>
          <th>Before</th>
          <th>After</th>
        </tr>
      </thead>
      <tbody>
        {keys.map((k) => (
          <tr key={k}>
            <th scope="row">{k}</th>
            <td>{before ? show(before[k]) : "—"}</td>
            <td>{after ? show(after[k]) : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
