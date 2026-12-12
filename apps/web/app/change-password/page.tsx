"use client";
import { Alert, Field } from "@redbelt/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { Brandmark } from "@/components/brand";
import { PasswordInput } from "@/components/password-input";
import { api, ApiError, errorMessage, setCsrfToken } from "@/lib/api";
import type { Me } from "@/lib/types";

const MIN = 12;

export default function ChangePasswordPage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Me>("/auth/me", { quiet401: true })
      .then((r) => {
        setCsrfToken(r.data.csrfToken);
        setMe(r.data);
      })
      .catch(() => router.replace("/login?next=/change-password"));
  }, [router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!current) errs.currentPassword = "Enter your current password.";
    if (next.length < MIN)
      errs.newPassword = `Use at least ${MIN} characters. A short phrase is easiest to remember.`;
    if (confirm !== next) errs.confirm = "The two new passwords do not match.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setFailure(null);
    try {
      const r = await api<{ csrfToken: string }>("/auth/change-password", {
        method: "POST",
        body: { currentPassword: current, newPassword: next },
      });
      setCsrfToken(r.data.csrfToken);
      router.replace("/branches");
    } catch (err) {
      if (err instanceof ApiError && err.code === "VALIDATION_FAILED") setErrors(err.fieldErrors());
      else setFailure(errorMessage(err));
      setBusy(false);
    }
  }

  if (!me) return <div className="auth-page" aria-busy="true" />;
  const forced = me.user.mustChangePassword;

  return (
    <div className="auth-page">
      <main className="auth">
        <Brandmark />
        <h1>{forced ? "Choose a new password" : "Change password"}</h1>
        <p className="lead">
          {forced
            ? "Your temporary password must be replaced before you continue."
            : `Signed in as ${me.user.email}`}
        </p>
        <div className="card">
          <form className="card__body" onSubmit={submit} noValidate>
            {failure ? <Alert tone="danger">{failure}</Alert> : null}
            <Field label={forced ? "Temporary password" : "Current password"} error={errors.currentPassword}>
              {(p) => (
                <PasswordInput
                  {...p}
                  autoComplete="current-password"
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                  autoFocus
                />
              )}
            </Field>
            <Field
              label="New password"
              help={`At least ${MIN} characters. Avoid your name or email.`}
              error={errors.newPassword}
            >
              {(p) => (
                <PasswordInput
                  {...p}
                  autoComplete="new-password"
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                />
              )}
            </Field>
            <Field label="Confirm new password" error={errors.confirm}>
              {(p) => (
                <PasswordInput
                  {...p}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              )}
            </Field>
            <button className="btn btn--primary btn--block" type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save new password"}
            </button>
          </form>
        </div>
        <footer>
          You will stay signed in here; other devices are signed out.
          {!forced ? (
            <>
              <br />
              <Link href="/branches">Back to the app</Link>
            </>
          ) : null}
        </footer>
      </main>
    </div>
  );
}
