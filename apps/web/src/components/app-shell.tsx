"use client";
import type { Permission } from "@redbelt/shared";
import { ErrorState, Icon, type IconName, Modal, ToastProvider } from "@redbelt/ui";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useCallback, useState } from "react";
import { api, setCsrfToken } from "@/lib/api";
import { offlineStore } from "@/lib/offline-store";
import { initials } from "@/lib/format";
import { SessionProvider, useSession } from "@/lib/session";
import { Brandmark } from "./brand";

interface NavItem {
  href: string;
  label: string;
  short: string;
  icon: IconName;
  /** Shown when the user holds any of these. */
  permission: Permission | Permission[];
  /** Only shown to people who hold the permission organisation-wide (the API refuses others). */
  orgWide?: boolean;
}

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Academy",
    items: [
      { href: "/", label: "Overview", short: "Home", icon: "layout-dashboard", permission: "branch.read" },
      {
        href: "/branches",
        label: "Branches",
        short: "Branches",
        icon: "building-2",
        permission: "branch.read",
      },
      { href: "/students", label: "Students", short: "Students", icon: "users", permission: "student.read" },
      {
        href: "/classes",
        label: "Classes",
        short: "Classes",
        icon: "clipboard-check",
        permission: ["class.read", "class.read_assigned"],
      },
      {
        href: "/timetable",
        label: "Timetable",
        short: "Timetable",
        icon: "calendar",
        permission: ["class.read", "class.read_assigned"],
      },
      {
        href: "/programmes",
        label: "Programmes",
        short: "Programmes",
        icon: "calendar-days",
        permission: "programme.read",
      },
      {
        href: "/offline",
        label: "Offline registers",
        short: "Offline",
        icon: "cloud-off",
        permission: ["attendance.write", "attendance.write_assigned"],
      },
      {
        href: "/attendance-reviews",
        label: "Attendance to review",
        short: "Review",
        icon: "check-check",
        permission: "attendance.correct",
      },
      { href: "/staff", label: "Staff", short: "Staff", icon: "id-card", permission: "employee.read" },
      {
        href: "/bookings",
        label: "Bookings",
        short: "Bookings",
        icon: "calendar-days",
        permission: "facility.read",
      },
      { href: "/inventory", label: "Stock", short: "Stock", icon: "package", permission: "inventory.read" },
      { href: "/messages", label: "Messages", short: "Messages", icon: "mail", permission: "message.send" },
    ],
  },
  {
    group: "Finance",
    items: [
      { href: "/finance", label: "Finance", short: "Finance", icon: "banknote", permission: "finance.read" },
      {
        href: "/payroll",
        label: "Payroll",
        short: "Payroll",
        icon: "receipt",
        permission: "payroll.read",
        orgWide: true,
      },
      {
        href: "/finance/settings",
        label: "Finance settings",
        short: "Settings",
        icon: "settings",
        permission: "finance.coa.manage",
      },
    ],
  },
  {
    group: "Administration",
    items: [
      {
        href: "/activities",
        label: "Activities and levels",
        short: "Activities",
        icon: "sliders-horizontal",
        permission: "programme.read",
      },
      {
        href: "/membership-plans",
        label: "Membership plans",
        short: "Plans",
        icon: "wallet",
        permission: "fee.read",
      },
      { href: "/users", label: "Users", short: "Users", icon: "users", permission: "security.users.manage" },
      {
        href: "/roles",
        label: "Roles",
        short: "Roles",
        icon: "shield-check",
        permission: "security.users.manage",
      },
      {
        href: "/imports",
        label: "Import data",
        short: "Import",
        icon: "upload",
        permission: ["import.run", "import.approve"],
        orgWide: true,
      },
      { href: "/audit", label: "Audit log", short: "Audit", icon: "file-text", permission: "audit.read" },
    ],
  },
];

function Shell({ children }: { children: ReactNode }) {
  const { me, can, canOrgWide, branches } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const visible = NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => [i.permission].flat().some((p) => (i.orgWide ? canOrgWide(p) : can(p)))),
  })).filter((g) => g.items.length);
  const allHrefs = NAV.flatMap((g) => g.items.map((i) => i.href));
  const matches = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
  // The most specific menu item wins, so /finance/settings does not also light up /finance.
  const isActive = (href: string) =>
    matches(href) && !allHrefs.some((h) => h.length > href.length && h.startsWith(href) && matches(h));

  const scopeLabel =
    me.branchScope === "all"
      ? "All branches"
      : me.branchScope.length === 1
        ? (branches.find((b) => b.id === me.branchScope[0])?.name ?? "1 branch")
        : `${me.branchScope.length} branches`;
  const scopeDetail = me.branchScope === "all" ? `${branches.filter((b) => b.isActive).length} active` : "";

  const [unsent, setUnsent] = useState(0);

  /** Unsent offline marks would be lost on sign-out, so ask first. */
  async function signOut() {
    const waiting = (await offlineStore.queue()).filter(
      (m) => m.state === "saved" || m.state === "syncing",
    ).length;
    if (waiting) setUnsent(waiting);
    else await signOutNow();
  }

  async function signOutNow() {
    setUnsent(0);
    try {
      await api("/auth/logout", { method: "POST", quiet401: true });
    } catch {
      /* already signed out */
    }
    setCsrfToken(null);
    // Registers kept for offline use belong to this user only (OD-042).
    await offlineStore.clear();
    router.replace("/login");
  }

  return (
    <div className="app">
      <aside className="sidebar" aria-label="Main navigation">
        <Brandmark />
        <div className="belt" aria-hidden="true" />
        <nav className="nav">
          {visible.map((g) => (
            <div key={g.group}>
              <div className="nav__label">{g.group}</div>
              {g.items.map((i) => (
                <Link
                  key={i.href}
                  className="nav__item"
                  href={i.href}
                  aria-current={isActive(i.href) ? "page" : undefined}
                  title={i.label}
                >
                  <Icon name={i.icon} />
                  <span className="nav__text">{i.label}</span>
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar__foot nav">
          <Link className="nav__item" href="/change-password" title="Change password">
            <Icon name="lock" />
            <span className="nav__text">Change password</span>
          </Link>
          <button
            type="button"
            className="nav__item"
            style={{ border: 0, background: "none", cursor: "pointer", width: "100%" }}
            onClick={signOut}
            title="Sign out"
          >
            <Icon name="log-out" />
            <span className="nav__text">Sign out</span>
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <span className="scope" aria-label={`Your branch scope: ${scopeLabel}`}>
            <span className="scope__dot" aria-hidden="true" />
            {scopeLabel} {scopeDetail ? <small>{scopeDetail}</small> : null}
          </span>
          <div className="topbar__spacer" />
          <div className="userchip">
            <div className="userchip__text">
              {me.user.fullName}
              <small>{me.user.email}</small>
            </div>
            <span className="avatar" aria-hidden="true">
              {initials(me.user.fullName)}
            </span>
            <button type="button" className="icon-btn" aria-label="Sign out" onClick={signOut}>
              <Icon name="log-out" size={20} />
            </button>
          </div>
        </header>
        <main id="content">{children}</main>
      </div>
      <nav className="mobile-nav" aria-label="Mobile navigation">
        {visible
          .flatMap((g) => g.items)
          .slice(0, 5)
          .map((i) => (
            <Link key={i.href} href={i.href} aria-current={isActive(i.href) ? "page" : undefined}>
              <Icon name={i.icon} size={20} />
              {i.short}
            </Link>
          ))}
      </nav>
      <Modal
        open={unsent > 0}
        onClose={() => setUnsent(0)}
        title="Attendance not sent yet"
        footer={
          <>
            <button type="button" className="btn btn--danger" onClick={() => void signOutNow()}>
              Sign out and delete them
            </button>
            <Link className="btn btn--primary" href="/offline" prefetch={false} onClick={() => setUnsent(0)}>
              Open offline registers
            </Link>
          </>
        }
      >
        <p>
          {unsent} attendance {unsent === 1 ? "mark is" : "marks are"} saved on this device and not sent yet.
          Signing out deletes {unsent === 1 ? "it" : "them"}. Open the offline registers to send{" "}
          {unsent === 1 ? "it" : "them"} first.
        </p>
      </Modal>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const signedOut = useCallback(() => {
    router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [router, pathname]);
  const mustChange = useCallback(() => router.replace("/change-password"), [router]);

  return (
    <SessionProvider
      onSignedOut={signedOut}
      onMustChangePassword={mustChange}
      fallback={({ loading, error, retry }) =>
        loading ? (
          <div className="auth-page" aria-busy="true" aria-label="Loading" />
        ) : (
          <div className="auth-page">
            <ErrorState message={error ?? "Could not load your session."} onRetry={retry} />
          </div>
        )
      }
    >
      <ToastProvider>
        <Shell>{children}</Shell>
      </ToastProvider>
    </SessionProvider>
  );
}
