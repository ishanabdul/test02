"use client";
import type { Permission } from "@redbelt/shared";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, onUnauthenticated, setCsrfToken } from "./api";
import type { Branch, Me } from "./types";

/**
 * What the signed-in user may see. This only shapes the interface (hiding actions they cannot
 * use); every request is authorised again by the API, which is the security boundary.
 */
export interface Session {
  me: Me;
  /** Branches the user can read, from the API (never hardcoded). */
  branches: Branch[];
  branchName: (id: string | null | undefined) => string;
  can: (permission: Permission, branchId?: string) => boolean;
  canOrgWide: (permission: Permission) => boolean;
  refresh: () => Promise<void>;
  refreshBranches: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}

type State =
  { kind: "loading" } | { kind: "ready"; me: Me; branches: Branch[] } | { kind: "error"; message: string };

export function SessionProvider({
  children,
  onSignedOut,
  onMustChangePassword,
  fallback,
}: {
  children: ReactNode;
  onSignedOut: () => void;
  onMustChangePassword: () => void;
  fallback: (state: { loading: boolean; error?: string; retry: () => void }) => ReactNode;
}) {
  const [state, setState] = useState<State>({ kind: "loading" });

  const loadBranches = useCallback(async (me: Me): Promise<Branch[]> => {
    if (!me.permissions.some((p) => p.permission === "branch.read")) return [];
    const r = await api<{ data: Branch[] }>("/branches?status=all");
    return r.data.data;
  }, []);

  const load = useCallback(async () => {
    try {
      const { data: me } = await api<Me>("/auth/me", { quiet401: true });
      setCsrfToken(me.csrfToken);
      if (me.user.mustChangePassword) {
        onMustChangePassword();
        return;
      }
      setState({ kind: "ready", me, branches: await loadBranches(me) });
    } catch (e) {
      if ((e as { status?: number }).status === 401) onSignedOut();
      else setState({ kind: "error", message: (e as Error).message });
    }
  }, [loadBranches, onMustChangePassword, onSignedOut]);

  useEffect(() => {
    void load();
    return onUnauthenticated(onSignedOut);
  }, [load, onSignedOut]);

  const value = useMemo<Session | null>(() => {
    if (state.kind !== "ready") return null;
    const { me, branches } = state;
    const grants = new Map(me.permissions.map((p) => [p.permission, p.branches]));
    const names = new Map(branches.map((b) => [b.id, b.name]));
    return {
      me,
      branches,
      branchName: (id) => (id ? (names.get(id) ?? "Branch outside your scope") : "Organisation"),
      can: (permission, branchId) => {
        const g = grants.get(permission);
        if (!g) return false;
        if (g === "all") return true;
        return branchId === undefined ? g.length > 0 : g.includes(branchId);
      },
      canOrgWide: (permission) => grants.get(permission) === "all",
      refresh: load,
      refreshBranches: async () => {
        const fresh = await loadBranches(me);
        setState({ kind: "ready", me, branches: fresh });
      },
    };
  }, [state, load, loadBranches]);

  if (!value)
    return (
      <>
        {fallback({
          loading: state.kind === "loading",
          error: state.kind === "error" ? state.message : undefined,
          retry: load,
        })}
      </>
    );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
