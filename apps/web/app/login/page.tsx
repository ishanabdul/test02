"use client";
import { Alert, Field } from "@redbelt/ui";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useState } from "react";
import { Brandmark } from "@/components/brand";
import { PasswordInput } from "@/components/password-input";
import { api, ApiError, errorMessage, setCsrfToken } from "@/lib/api";

/** Only same-site paths are honoured as a post-login destination (no open redirect). */
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\")
    ? next
    : "/branches";
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next: typeof errors = {};
    if (!email.trim()) next.email = "Enter your work email.";
    if (!password) next.password = "Enter your password.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setFailure(null);
    try {
      const r = await api<{ user: { mustChangePassword: boolean }; csrfToken: string }>("/auth/login", {
        method: "POST",
        body: { email, password },
        quiet401: true,
      });
      setCsrfToken(r.data.csrfToken);
      router.replace(r.data.user.mustChangePassword ? "/change-password" : safeNext(params.get("next")));
    } catch (err) {
      setPassword("");
      setFailure(
        err instanceof ApiError && err.code === "INVALID_CREDENTIALS"
          ? "Email or password is incorrect. After 5 failed attempts the account is locked for 15 minutes."
          : err instanceof ApiError && err.code === "RATE_LIMITED"
            ? "Too many attempts from this network. Wait a minute and try again."
            : errorMessage(err),
      );
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <Brandmark />
      <h1>Sign in</h1>
      <p className="lead">Use your work email to continue.</p>
      <div className="card">
        <form className="card__body" onSubmit={submit} noValidate>
          {failure ? <Alert tone="danger">{failure}</Alert> : null}
          <Field label="Email" error={errors.email}>
            {(p) => (
              <input
                {...p}
                className="input"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
              />
            )}
          </Field>
          <Field label="Password" error={errors.password}>
            {(p) => (
              <PasswordInput
                {...p}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </Field>
          <button className="btn btn--primary btn--block" type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
      <footer>
        Forgotten your password? Ask an administrator to reset it.
        <br />
        Red Belt Academy ERP · built by CoreSoft Technologies LLC
      </footer>
    </main>
  );
}

export default function LoginPage() {
  return (
    <div className="auth-page">
      <Suspense>
        <LoginForm />
      </Suspense>
    </div>
  );
}
