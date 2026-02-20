import Link from "next/link";

import { ClawOSIcon } from "../../components/clawos-icon";

interface LoginPageProps {
  searchParams?: Promise<{
    error?: string;
  }>;
}

function resolveErrorMessage(code: string | undefined): string | null {
  if (code === "missing") {
    return "Passcode is required.";
  }
  if (code === "invalid") {
    return "Invalid passcode. Please try again.";
  }

  return null;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = (await searchParams) ?? {};
  const errorMessage = resolveErrorMessage(params.error);
  const isProduction = process.env.NODE_ENV === "production";

  return (
    <div className="auth-shell" style={{ gridColumn: "1 / -1" }}>
      <section className="auth-card animate-in">
        <div className="auth-brand">
          <div className="auth-brand-icon"><ClawOSIcon size={48} /></div>
          <div>
            <h1>ClawOS</h1>
            <p>AI Agent Operating System</p>
          </div>
        </div>
        <form action="/api/auth/login" method="post" className="auth-form">
          <label htmlFor="passcode">Admin Passcode</label>
          <input
            id="passcode"
            name="passcode"
            type="password"
            required
            placeholder="Enter your passcode"
            autoFocus
          />
          {errorMessage ? <p className="error-text" style={{ margin: 0, fontSize: "0.85rem" }}>{errorMessage}</p> : null}
          <button type="submit" className="btn-primary">
            Sign in →
          </button>
        </form>
        {isProduction ? null : (
          <div className="auth-footer">
            <p className="muted-text" style={{ fontSize: "0.78rem", margin: 0 }}>
              Dev mode — default passcode: <code style={{ background: "var(--bg)", padding: "2px 6px", borderRadius: "4px", fontSize: "0.78rem" }}>clawos-admin</code>
            </p>
          </div>
        )}
        <div className="auth-footer">
          <Link href="/">← Back to dashboard</Link>
        </div>
      </section>
    </div>
  );
}
