"use client";
import { Alert, Badge, Icon } from "@redbelt/ui";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, errorMessage, setCsrfToken } from "@/lib/api";
import { formatDateTime, formatDay, todayIso } from "@/lib/format";
import {
  deviceId,
  type MarkState,
  offlineStore,
  type OfflinePack,
  type OfflineSession,
  type QueuedMark,
  uuidv7,
} from "@/lib/offline-store";
import type { AttendanceStatus, Me } from "@/lib/types";

const STATUSES: { value: AttendanceStatus; label: string }[] = [
  { value: "present", label: "Present" },
  { value: "late", label: "Late" },
  { value: "absent", label: "Absent" },
  { value: "excused", label: "Excused" },
];
const STATE_TEXT: Record<MarkState, string> = {
  saved: "Saved on this device",
  syncing: "Sending…",
  synced: "Sent",
  needs_review: "Needs review by a manager",
  rejected: "Not accepted",
};
const REASONS: Record<string, string> = {
  CHANGED_ELSEWHERE: "someone else changed this mark first",
  CORRECTION_REQUIRED: "changes after the day need a correction",
  REGISTER_CLOSED: "the register closed at the end of the day",
  SESSION_CANCELLED: "the session was cancelled",
  REGISTER_NOT_OPEN: "the register was not open yet",
  NOT_ON_REGISTER: "the student is no longer in this class",
  FORBIDDEN: "you may not mark this register",
  NOT_FOUND: "the session is not available to you",
  DUPLICATE_ID: "this mark was already sent by someone else",
};

type Auth = "checking" | "signed-in" | "signed-out" | "offline";

/**
 * Offline registers (ATT-007). Works without a connection once opened online: the service worker
 * keeps this page, and IndexedDB keeps the registers and the marks waiting to be sent.
 */
export default function OfflineRegistersPage() {
  const [online, setOnline] = useState(true);
  const [auth, setAuth] = useState<Auth>("checking");
  const [pack, setPack] = useState<OfflinePack | null>(null);
  const [queue, setQueue] = useState<QueuedMark[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [otherUser, setOtherUser] = useState<{ name: string; count: number } | null>(null);
  const syncing = useRef(false);

  const reload = useCallback(async () => {
    setPack(await offlineStore.getPack());
    setQueue(await offlineStore.queue());
  }, []);

  /** Send waiting marks, then fetch fresh registers. Keeps everything on 401 (sign in again to send). */
  const syncAndRefresh = useCallback(async () => {
    if (syncing.current || !navigator.onLine) return;
    syncing.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const me = await api<Me>("/auth/me", { quiet401: true });
      setCsrfToken(me.data.csrfToken);
      setAuth("signed-in");
      const stored = await offlineStore.getPack();
      if (stored && stored.userId !== me.data.user.id) {
        // Another person signed in on this device: never show or send the previous person's data,
        // and never delete their unsent marks without asking.
        const theirs = (await offlineStore.queue()).filter(
          (m) => m.state === "saved" || m.state === "syncing",
        );
        if (theirs.length) {
          setOtherUser({ name: stored.userName, count: theirs.length });
          return;
        }
        await offlineStore.clear();
      }
      setOtherUser(null);
      const waiting = (await offlineStore.queue()).filter(
        (m) => m.state === "saved" || m.state === "syncing",
      );
      if (waiting.length) {
        for (const m of waiting) await offlineStore.putMark({ ...m, state: "syncing" });
        setQueue(await offlineStore.queue());
        const res = await api<{
          results: { clientUuid: string; result: string; reasonCode: string | null }[];
        }>("/attendance/sync", {
          method: "POST",
          body: {
            deviceId: deviceId(),
            marks: waiting.map(
              ({ clientUuid, sessionId, studentId, status, baseVersion, recordedAtDevice }) => ({
                clientUuid,
                sessionId,
                studentId,
                status,
                baseVersion,
                recordedAtDevice,
              }),
            ),
          },
        });
        for (const r of res.data.results) {
          const m = waiting.find((x) => x.clientUuid === r.clientUuid);
          if (!m) continue;
          const state: MarkState =
            r.result === "applied" || r.result === "unchanged"
              ? "synced"
              : r.result === "needs_review"
                ? "needs_review"
                : "rejected";
          await offlineStore.putMark({ ...m, state, reasonCode: r.reasonCode });
        }
      }
      const fresh = await api<{ generatedAt: string; data: OfflineSession[] }>("/attendance/offline-pack");
      await offlineStore.setPack({
        userId: me.data.user.id,
        userName: me.data.user.fullName,
        downloadedAt: fresh.data.generatedAt,
        sessions: fresh.data.data,
      });
      // The fresh registers now hold what was sent.
      for (const m of await offlineStore.queue())
        if (m.state === "synced") await offlineStore.deleteMark(m.clientUuid);
      await keepPageForOffline();
    } catch (e) {
      if (e instanceof ApiError && e.problem.status === 401) setAuth("signed-out");
      else if (e instanceof ApiError && e.problem.status === 0) setAuth("offline");
      else setMessage(errorMessage(e));
      // Anything left "sending" goes back to waiting.
      for (const m of await offlineStore.queue())
        if (m.state === "syncing") await offlineStore.putMark({ ...m, state: "saved" });
    } finally {
      syncing.current = false;
      setBusy(false);
      await reload();
    }
  }, [reload]);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    void reload().then(() => (navigator.onLine ? syncAndRefresh() : setAuth("offline")));
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, [reload, syncAndRefresh]);

  // Send automatically when the connection comes back.
  useEffect(() => {
    if (online && auth !== "checking") void syncAndRefresh();
    if (!online) setAuth("offline");
  }, [online]);

  const session = pack?.sessions.find((s) => s.sessionId === openId) ?? null;
  const waiting = queue.filter((m) => m.state === "saved" || m.state === "syncing").length;
  const review = queue.filter((m) => m.state === "needs_review" || m.state === "rejected");
  const byDate = useMemo(() => {
    const groups = new Map<string, OfflineSession[]>();
    for (const s of pack?.sessions ?? []) groups.set(s.date, [...(groups.get(s.date) ?? []), s]);
    return [...groups.entries()];
  }, [pack]);

  async function markStudent(s: OfflineSession, studentId: string, status: AttendanceStatus) {
    const pending = queue.find(
      (m) => m.sessionId === s.sessionId && m.studentId === studentId && m.state === "saved",
    );
    const row = s.rows.find((r) => r.studentId === studentId);
    await offlineStore.putMark(
      pending
        ? { ...pending, status, recordedAtDevice: new Date().toISOString() }
        : {
            clientUuid: uuidv7(),
            sessionId: s.sessionId,
            studentId,
            status,
            baseVersion: row?.record?.version ?? null,
            recordedAtDevice: new Date().toISOString(),
            state: "saved",
            reasonCode: null,
          },
    );
    setQueue(await offlineStore.queue());
  }

  return (
    <div className="offline">
      <header className="offline__head">
        <div>
          <p className="overview__date">Red Belt Academy</p>
          <h1 className="page-title">Offline registers</h1>
        </div>
        <span role="status" aria-label="Connection">
          {online ? <Badge tone="success">Online</Badge> : <Badge tone="warning">No connection</Badge>}
        </span>
      </header>

      <div className="stack">
        {auth === "signed-out" ? (
          <Alert tone="warning" title="Sign in to send and download registers">
            {waiting
              ? `${waiting} ${waiting === 1 ? "mark is" : "marks are"} kept on this device until then. `
              : ""}
            <Link href="/login?next=/offline" prefetch={false}>
              Sign in
            </Link>
          </Alert>
        ) : null}
        {message ? <Alert tone="danger">{message}</Alert> : null}
        {!online ? (
          <Alert tone="info" title="Working without a connection">
            Marks are saved on this device and sent when the connection returns. Only attendance works
            offline.
          </Alert>
        ) : null}
        {review.length && !otherUser ? (
          <Alert
            tone="warning"
            title={`${review.length} ${review.length === 1 ? "mark was" : "marks were"} not applied`}
          >
            A manager can review held marks under Attendance to review. Open the register to see which.
          </Alert>
        ) : null}

        {otherUser ? (
          <Alert tone="warning" title={`${otherUser.name} has marks on this device that are not sent`}>
            {otherUser.count} attendance {otherUser.count === 1 ? "mark was" : "marks were"} saved here by{" "}
            {otherUser.name}. Ask them to sign in on this device to send{" "}
            {otherUser.count === 1 ? "it" : "them"}, or delete {otherUser.count === 1 ? "it" : "them"} to use
            offline registers yourself.{" "}
            <button
              type="button"
              className="btn btn--danger btn--sm"
              onClick={async () => {
                await offlineStore.clear();
                setOtherUser(null);
                await syncAndRefresh();
              }}
            >
              Delete their marks
            </button>
          </Alert>
        ) : session ? (
          <Register
            session={session}
            queue={queue}
            onBack={() => setOpenId(null)}
            onMark={(studentId, status) => void markStudent(session, studentId, status)}
            onClear={async (clientUuid) => {
              await offlineStore.deleteMark(clientUuid);
              setQueue(await offlineStore.queue());
            }}
          />
        ) : !pack ? (
          <section className="card card__body">
            {online
              ? auth === "checking" || busy
                ? "Downloading your registers…"
                : "No registers downloaded yet."
              : "Nothing is saved on this device yet. Open this page once while online to download your registers."}
          </section>
        ) : (
          <section className="card" aria-labelledby="offline-list">
            <div className="card__head">
              <h2 className="card__title" id="offline-list">
                Your registers
              </h2>
              <span className="spacer" />
              <span className="cell-sub">Downloaded {formatDateTime(pack.downloadedAt)}</span>
            </div>
            {pack.sessions.length === 0 ? (
              <div className="card__body subtle">No sessions for you from today to the next 7 days.</div>
            ) : (
              byDate.map(([date, list]) => (
                <div key={date} className="day-group">
                  <h3 className="day-group__title">{formatDay(date)}</h3>
                  <ul className="list">
                    {list.map((s) => {
                      const mine = queue.filter((m) => m.sessionId === s.sessionId);
                      const unsent = mine.filter((m) => m.state === "saved" || m.state === "syncing").length;
                      return (
                        <li key={s.sessionId}>
                          <span className="time nowrap" style={{ minWidth: 96 }}>
                            {s.startTime}–{s.endTime}
                          </span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <strong>{s.className}</strong>
                            <div className="cell-sub">
                              {s.rows.length} {s.rows.length === 1 ? "student" : "students"}
                              {unsent ? ` · ${unsent} saved on this device` : ""}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn--secondary btn--sm"
                            onClick={() => setOpenId(s.sessionId)}
                          >
                            Open
                            <span className="sr-only">
                              {" "}
                              register for {s.className}, {formatDay(s.date)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))
            )}
          </section>
        )}

        <div className="row" style={{ flexWrap: "wrap" }}>
          {online && auth === "signed-in" && !otherUser ? (
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy}
              onClick={() => void syncAndRefresh()}
            >
              <Icon name="refresh-cw" />{" "}
              {busy ? "Sending…" : waiting ? `Send ${waiting} now` : "Refresh registers"}
            </button>
          ) : null}
          <Link className="btn btn--ghost" href="/" prefetch={false}>
            Back to the app
          </Link>
        </div>
      </div>
    </div>
  );
}

function Register({
  session,
  queue,
  onBack,
  onMark,
  onClear,
}: {
  session: OfflineSession;
  queue: QueuedMark[];
  onBack: () => void;
  onMark: (studentId: string, status: AttendanceStatus) => void;
  onClear: (clientUuid: string) => void;
}) {
  const notOpen = session.date > todayIso();
  return (
    <section className="card" aria-labelledby="offline-register">
      <div className="card__head">
        <button type="button" className="btn btn--ghost btn--sm" onClick={onBack}>
          <Icon name="chevron-left" /> All registers
        </button>
        <span className="spacer" />
      </div>
      <div className="card__body" style={{ paddingBlockEnd: 0 }}>
        <h2 className="card__title" id="offline-register">
          {session.className}
        </h2>
        <p className="cell-sub">
          {formatDay(session.date)} · {session.startTime}–{session.endTime}
        </p>
        {notOpen ? <Alert tone="info">This register opens on the day of the session.</Alert> : null}
      </div>
      <ul className="list" aria-label="Register">
        {session.rows.map((row) => {
          const mine = queue
            .filter((m) => m.sessionId === session.sessionId && m.studentId === row.studentId)
            .sort((a, b) => a.recordedAtDevice.localeCompare(b.recordedAtDevice));
          const last = mine.at(-1);
          const shown = last && last.state !== "rejected" ? last.status : row.record?.status;
          return (
            <li key={row.studentId} className="register-row">
              <div className="register-row__who">
                <span className="register-row__name">{row.studentName}</span>
                <div className="cell-sub">
                  {row.studentNo}
                  {last ? ` · ${STATE_TEXT[last.state]}` : row.record ? " · Saved earlier" : ""}
                  {last?.reasonCode && (last.state === "needs_review" || last.state === "rejected")
                    ? `: ${REASONS[last.reasonCode] ?? last.reasonCode}`
                    : ""}
                  {last && (last.state === "needs_review" || last.state === "rejected") ? (
                    <>
                      {" "}
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => onClear(last.clientUuid)}
                      >
                        Clear<span className="sr-only"> note for {row.studentName}</span>
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
              <div
                className="segmented register-row__marks"
                role="group"
                aria-label={`Attendance for ${row.studentName}`}
              >
                {STATUSES.map((st) => (
                  <button
                    key={st.value}
                    type="button"
                    disabled={notOpen}
                    aria-pressed={shown === st.value}
                    onClick={() => onMark(row.studentId, st.value)}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Store this page and the files it uses, so it opens without a connection next time. */
async function keepPageForOffline() {
  if (!("caches" in window)) return;
  const urls = new Set<string>(["/offline"]);
  for (const s of Array.from(document.scripts)) if (s.src) urls.add(new URL(s.src).pathname);
  for (const l of Array.from(
    document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"], link[rel="preload"]'),
  ))
    if (l.href && new URL(l.href).origin === location.origin) urls.add(new URL(l.href).pathname);
  for (const e of performance.getEntriesByType("resource")) {
    const u = new URL(e.name);
    if (
      u.origin === location.origin &&
      (u.pathname.startsWith("/_next/static/") ||
        u.pathname.startsWith("/fonts/") ||
        u.pathname === "/icons.svg")
    )
      urls.add(u.pathname);
  }
  const cache = await caches.open("rb-offline-v1");
  await Promise.all([...urls].map((u) => cache.add(u).catch(() => undefined)));
}
