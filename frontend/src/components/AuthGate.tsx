"use client";

import { useEffect, useState } from "react";
import SpeechWorkspace from "@/components/SpeechWorkspace";
import { apiFetch } from "@/lib/api";

type AuthResponse = { authenticated: boolean; user_id: string | null };

export default function AuthGate() {
  const [userId, setUserId] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void apiFetch("/api/auth/me")
      .then(async (response) => {
        if (!response.ok)
          throw new Error("Could not check your login session.");
        return (await response.json()) as AuthResponse;
      })
      .then((session) => {
        if (active && session.authenticated) setUserId(session.user_id);
      })
      .catch((cause: unknown) => {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not connect to the sign-in service.",
          );
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const signIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ user_id: loginId.trim(), password }),
      });
      const result = (await response.json()) as AuthResponse & {
        detail?: string;
      };
      if (!response.ok)
        throw new Error(
          result.detail ?? "Could not sign in with those credentials.",
        );
      setUserId(result.user_id);
      setPassword("");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not sign in. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    await apiFetch("/api/auth/logout", { method: "POST" }).catch(
      () => undefined,
    );
    setUserId(null);
  };

  if (userId) return <SpeechWorkspace userId={userId} onLogout={signOut} />;
  if (checking) {
    return (
      <main className="auth-shell">
        <div className="auth-loading" role="status">
          Checking your session…
        </div>
      </main>
    );
  }

  return (
    <main className="auth-shell">
      <a className="brand auth-brand" href="#top" aria-label="Vaani home">
        <span className="brand-mark" aria-hidden="true">
          ∿
        </span>
        <span>
          vaani<span className="brand-period">.</span>
        </span>
      </a>
      <section className="auth-card" aria-labelledby="login-title">
        <p className="eyebrow">PRIVATE SPEECH WORKSPACE</p>
        <h1 id="login-title">Welcome back</h1>
        <p className="auth-copy">
          Sign in to record and manage your transcripts.
        </p>
        <form className="auth-form" onSubmit={(event) => void signIn(event)}>
          <label htmlFor="login-user-id">User ID</label>
          <input
            id="login-user-id"
            name="username"
            autoComplete="username"
            value={loginId}
            onChange={(event) => setLoginId(event.target.value)}
            required
          />
          <label htmlFor="login-password">Password</label>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
          <button
            type="submit"
            className="button button-primary auth-submit"
            disabled={busy}
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </section>
      <p className="auth-footnote">
        Your transcripts and recordings are private to your account.
      </p>
    </main>
  );
}
