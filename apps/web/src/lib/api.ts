/** Browser client for the Red Belt API (same-origin /api/v1, proxied by Next.js). */

export interface FieldError {
  path: string;
  message: string;
}

export interface Problem {
  type?: string;
  title: string;
  status: number;
  detail?: string;
  code: string;
  requestId?: string;
  errors?: FieldError[];
  /** Any other members the API sent (e.g. `matches` on POSSIBLE_DUPLICATE). */
  extensions?: Record<string, unknown>;
}

export class ApiError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.detail ?? problem.title);
  }
  get status() {
    return this.problem.status;
  }
  get code() {
    return this.problem.code;
  }
  /** Field errors keyed by top-level path ("initialAssignment.branchId" → "initialAssignment.branchId"). */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const e of this.problem.errors ?? []) out[e.path] ??= e.message;
    return out;
  }
}

let csrfToken: string | null = null;
export const setCsrfToken = (t: string | null) => {
  csrfToken = t;
};

type Listener = () => void;
const unauthenticatedListeners = new Set<Listener>();
/** Called when any request comes back 401 (session ended). */
export function onUnauthenticated(fn: Listener): () => void {
  unauthenticatedListeners.add(fn);
  return () => {
    unauthenticatedListeners.delete(fn);
  };
}

export interface ApiResult<T> {
  data: T;
  /** Row version from the ETag header, for If-Match on the next update. */
  version: number | null;
}

interface Options {
  method?: "GET" | "POST" | "PATCH" | "PUT";
  body?: unknown;
  /** Current row version: sent as If-Match. */
  version?: number;
  /** Do not broadcast a 401 (used by the session probe and login). */
  quiet401?: boolean;
  /** Sent as Idempotency-Key, so a retried payment is recorded once. */
  idempotencyKey?: string;
  /** Send this text as the body instead of JSON (e.g. a CSV upload). */
  text?: { body: string; type: string };
}

export async function api<T>(path: string, opts: Options = {}): Promise<ApiResult<T>> {
  const method = opts.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.text) headers["Content-Type"] = opts.text.type;
  if (method !== "GET" && csrfToken) headers["X-CSRF-Token"] = csrfToken;
  if (opts.version !== undefined) headers["If-Match"] = `"${opts.version}"`;
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;

  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      headers,
      credentials: "same-origin",
      cache: "no-store",
      body: opts.text ? opts.text.body : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError({
      title: "Cannot reach the server",
      detail: "Check your connection and try again.",
      status: 0,
      code: "NETWORK",
    });
  }

  if (res.status === 204) return { data: undefined as T, version: null };
  const text = await res.text();
  let json: unknown = undefined;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    /* non-JSON (e.g. proxy error page) */
  }
  if (!res.ok) {
    const p = (json && typeof json === "object" ? json : {}) as Partial<Problem> & Record<string, unknown>;
    const {
      type: _t,
      title: _ti,
      status: _s,
      detail: _d,
      code: _c,
      requestId: _r,
      errors: _e,
      ...extensions
    } = p;
    const problem: Problem = {
      ...(Object.keys(extensions).length ? { extensions } : {}),
      title: p.title ?? (res.status >= 500 ? "The server had a problem" : "Request failed"),
      status: res.status,
      code: p.code ?? `HTTP_${res.status}`,
      ...(p.detail ? { detail: p.detail } : {}),
      ...(p.errors ? { errors: p.errors } : {}),
      ...(p.requestId ? { requestId: p.requestId } : {}),
    };
    if (res.status === 401 && !opts.quiet401) unauthenticatedListeners.forEach((fn) => fn());
    throw new ApiError(problem);
  }
  const etag = res.headers.get("ETag");
  const m = etag ? /"(\d+)"/.exec(etag) : null;
  return { data: json as T, version: m?.[1] ? Number(m[1]) : null };
}

/** Human message for an error caught from api(). */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    const base = e.problem.detail ?? e.problem.title;
    if (e.code === "STALE_VERSION")
      return "Someone else changed this record. Reload to see their changes, then try again.";
    return e.problem.requestId && e.status >= 500 ? `${base} (reference ${e.problem.requestId})` : base;
  }
  return "Unexpected error. Please try again.";
}
