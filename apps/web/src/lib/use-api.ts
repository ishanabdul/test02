"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "./api";

export interface Query<T> {
  data: T | undefined;
  version: number | null;
  error: string | null;
  status: number | null;
  loading: boolean;
  reload: () => void;
}

/** GET a resource; pass null to skip. Re-fetches when the path changes. */
export function useApi<T>(path: string | null): Query<T> {
  const [state, setState] = useState<{
    data?: T;
    version: number | null;
    error: string | null;
    status: number | null;
    loading: boolean;
  }>({
    version: null,
    error: null,
    status: null,
    loading: path !== null,
  });
  const [tick, setTick] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (path === null) return;
    const mine = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    api<T>(path)
      .then((r) => {
        if (mine === seq.current)
          setState({ data: r.data, version: r.version, error: null, status: 200, loading: false });
      })
      .catch((e: unknown) => {
        const status = (e as { status?: number }).status ?? null;
        if (mine === seq.current)
          setState({ data: undefined, version: null, error: errorMessage(e), status, loading: false });
      });
  }, [path, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, data: state.data, reload };
}
