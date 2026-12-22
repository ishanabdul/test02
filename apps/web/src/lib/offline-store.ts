"use client";
/**
 * On-device store for offline attendance (ATT-007, OD-042). IndexedDB, one database per browser,
 * holding the signed-in user's registers (names and student numbers only) and the marks waiting to
 * sync. Nothing financial is ever stored here (ATT-008). Signing out deletes it.
 */
import type { AttendanceStatus } from "./types";

const DB = "rb-offline";
const VERSION = 1;

export interface OfflineRow {
  studentId: string;
  studentName: string;
  studentNo: string;
  record: { status: AttendanceStatus; version: number } | null;
}
export interface OfflineSession {
  sessionId: string;
  classId: string;
  className: string;
  branchId: string;
  date: string;
  startTime: string;
  endTime: string;
  rows: OfflineRow[];
}
export interface OfflinePack {
  userId: string;
  userName: string;
  downloadedAt: string;
  sessions: OfflineSession[];
}
export type MarkState = "saved" | "syncing" | "synced" | "needs_review" | "rejected";
export interface QueuedMark {
  clientUuid: string;
  sessionId: string;
  studentId: string;
  status: AttendanceStatus;
  baseVersion: number | null;
  recordedAtDevice: string;
  state: MarkState;
  reasonCode: string | null;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("pack")) db.createObjectStore("pack");
      if (!db.objectStoreNames.contains("queue")) db.createObjectStore("queue", { keyPath: "clientUuid" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T> | void,
) {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const offlineStore = {
  getPack: () => run<OfflinePack>("pack", "readonly", (s) => s.get("current")).then((p) => p ?? null),
  setPack: (p: OfflinePack) => run("pack", "readwrite", (s) => s.put(p, "current")),
  queue: () => run<QueuedMark[]>("queue", "readonly", (s) => s.getAll()).then((q) => q ?? []),
  putMark: (m: QueuedMark) => run("queue", "readwrite", (s) => s.put(m)),
  deleteMark: (clientUuid: string) => run("queue", "readwrite", (s) => s.delete(clientUuid)),
  /** Everything on this device, e.g. on sign-out or when another user signs in. */
  clear: () =>
    new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(DB);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    }),
};

/** RFC 9562 UUIDv7: time-ordered, random tail. Identifies one mark across retries. */
export function uuidv7(now = Date.now()): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  for (let i = 0; i < 6; i++) b[i] = Math.floor(now / 2 ** (8 * (5 - i))) & 0xff;
  b[6] = (b[6]! & 0x0f) | 0x70;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** A stable, random id for this browser (not a fingerprint). */
export function deviceId(): string {
  const key = "rb-device-id";
  let id = localStorage.getItem(key);
  if (!id) {
    id = uuidv7();
    localStorage.setItem(key, id);
  }
  return id;
}
