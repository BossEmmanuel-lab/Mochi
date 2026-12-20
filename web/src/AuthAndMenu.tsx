import React, { useEffect, useRef, useState } from "react";
import { compositeFrame, type Frame, type SpriteProject } from "@mochi/engine";

export interface AuthUser {
  id: number;
  username: string;
  totpEnabled?: boolean;
  hasMcpToken?: boolean;
}

export interface SavedProjectSummary {
  id: number;
  name: string;
  width: number;
  height: number;
  frame_count: number;
  updated_at: string;
  first_frame?: Frame;
}

function SpritePreviewCanvas({
  frame,
  width,
  height,
  maxSize,
}: {
  frame?: Frame;
  width: number;
  height: number;
  maxSize: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scale = Math.min(maxSize / width, maxSize / height);
  const dispW = Math.max(1, Math.round(width * scale));
  const dispH = Math.max(1, Math.round(height * scale));

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !frame) return;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    try {
      const rgba = compositeFrame(
        { name: "", width, height, palette: [], frames: [frame] },
        0
      );
      ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
    } catch {
      ctx.clearRect(0, 0, width, height);
    }
  }, [frame, width, height]);

  return (
    <canvas
      ref={ref}
      className="launcher-thumb"
      style={{ width: dispW, height: dispH }}
    />
  );
}

function NavIcon({ name }: { name: "grid" | "plus" | "shield" | "logout" | "search" }) {
  const props = {
    width: 15,
    height: 15,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (name) {
    case "grid":
      return (
        <svg {...props}>
          <rect x="2" y="2" width="5" height="5" rx="1" />
          <rect x="9" y="2" width="5" height="5" rx="1" />
          <rect x="2" y="9" width="5" height="5" rx="1" />
          <rect x="9" y="9" width="5" height="5" rx="1" />
        </svg>
      );
    case "plus":
      return (
        <svg {...props}>
          <path d="M8 3v10M3 8h10" />
        </svg>
      );
    case "shield":
      return (
        <svg {...props}>
          <path d="M8 1.8L13.2 4v3.8c0 3.2-2.2 5.4-5.2 6.4-3-1-5.2-3.2-5.2-6.4V4L8 1.8z" />
        </svg>
      );
    case "logout":
      return (
        <svg {...props}>
          <path d="M6 2.5H3.5A1.5 1.5 0 0 0 2 4v8a1.5 1.5 0 0 0 1.5 1.5H6" />
          <path d="M10 11.5L13.5 8 10 4.5" />
          <path d="M13.5 8H6" />
        </svg>
      );
    case "search":
      return (
        <svg {...props}>
          <circle cx="7" cy="7" r="4.5" />
          <path d="M10.5 10.5L14 14" />
        </svg>
      );
  }
}

function EyeIcon({ visible }: { visible: boolean }) {
  return visible ? (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.8 21.8 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19" />
      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  ) : (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function PixelMochiLogo({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <rect x="9" y="1" width="2" height="1" fill="#A6C7A9" />
      <rect x="8" y="2" width="3" height="1" fill="#86A889" />
      <rect x="7" y="3" width="2" height="1" fill="#658768" />
      <rect x="5" y="4" width="6" height="1" fill="#2A1E24" />
      <rect x="3" y="5" width="2" height="1" fill="#2A1E24" />
      <rect x="11" y="5" width="2" height="1" fill="#2A1E24" />
      <rect x="2" y="6" width="1" height="1" fill="#2A1E24" />
      <rect x="13" y="6" width="1" height="1" fill="#2A1E24" />
      <rect x="1" y="7" width="1" height="6" fill="#2A1E24" />
      <rect x="14" y="7" width="1" height="6" fill="#2A1E24" />
      <rect x="2" y="13" width="1" height="1" fill="#2A1E24" />
      <rect x="13" y="13" width="1" height="1" fill="#2A1E24" />
      <rect x="3" y="14" width="10" height="1" fill="#2A1E24" />
      <rect x="5" y="5" width="6" height="1" fill="#F4E7E2" />
      <rect x="3" y="6" width="10" height="1" fill="#F4E7E2" />
      <rect x="2" y="7" width="12" height="5" fill="#F4E7E2" />
      <rect x="5" y="5" width="3" height="1" fill="#FFFFFF" />
      <rect x="4" y="6" width="2" height="1" fill="#FFFFFF" />
      <rect x="3" y="7" width="1" height="1" fill="#FFFFFF" />
      <rect x="2" y="12" width="12" height="1" fill="#DFB8BC" />
      <rect x="3" y="13" width="10" height="1" fill="#DFB8BC" />
      <rect x="4" y="9" width="2" height="2" fill="#23262F" />
      <rect x="10" y="9" width="2" height="2" fill="#23262F" />
      <rect x="2" y="11" width="2" height="1" fill="#D9828E" />
      <rect x="12" y="11" width="2" height="1" fill="#D9828E" />
    </svg>
  );
}

export function AuthScreen({
  mode,
  isFirstSetup,
  allowSignup = true,
  apiBase,
  onSwitchMode,
  onSuccess,
}: {
  mode: "login" | "signup";
  isFirstSetup?: boolean;
  allowSignup?: boolean;
  apiBase: string;
  onSwitchMode: (next: "login" | "signup") => void;
  onSuccess: (token: string, user: AuthUser) => void;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [pending2fa, setPending2fa] = useState<{ tempToken: string; username: string } | null>(
    null
  );
  const [totpCode, setTotpCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isSignup = mode === "signup";
  const hasConfirmInput = confirmPassword.length > 0;
  const passwordsMatch = password.length > 0 && password === confirmPassword;
  const passwordTooShort = isSignup && password.length > 0 && password.length < 6;

  const canSubmit = isSignup
    ? username.trim().length >= 3 && password.length >= 6 && passwordsMatch && !submitting
    : username.trim().length > 0 && password.length > 0 && !submitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = isSignup ? "/api/auth/signup" : "/api/auth/login";
      const payload = isSignup
        ? { username: username.trim(), password, confirmPassword }
        : { username: username.trim(), password };
      const res = await fetch(`${apiBase}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: AuthUser;
        requires2fa?: boolean;
        tempToken?: string;
        username?: string;
        error?: string;
      };
      if (res.ok && data.requires2fa && data.tempToken) {
        setPending2fa({ tempToken: data.tempToken, username: data.username || username.trim() });
        setTotpCode("");
        return;
      }
      if (!res.ok || !data.token || !data.user) {
        setError(data.error || "Authentication failed");
        return;
      }
      onSuccess(data.token, data.user);
    } catch {
      setError("Could not reach MOCHI server");
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify2faLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending2fa || totpCode.trim().length !== 6 || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`${apiBase}/api/auth/login/2fa`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tempToken: pending2fa.tempToken, code: totpCode.trim() }),
      });
      const data = (await res.json()) as { token?: string; user?: AuthUser; error?: string };
      if (!res.ok || !data.token || !data.user) {
        setError(data.error || "Invalid 6-digit code");
        return;
      }
      onSuccess(data.token, data.user);
    } catch {
      setError("Could not reach MOCHI server");
    } finally {
      setSubmitting(false);
    }
  };

  if (pending2fa) {
    return (
      <div className="screen-shell">
        <div className="auth-card">
          <div className="auth-header">
            <PixelMochiLogo size={42} />
            <div className="auth-brand-text">
              <h1>2FA VERIFICATION</h1>
              <p>Authenticator code for @{pending2fa.username}</p>
            </div>
          </div>

          <form className="auth-form" onSubmit={handleVerify2faLogin}>
            <label className="field">
              <span className="field-label">6-Digit Authenticator Code</span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                className="text-input totp-input tabular"
                placeholder="000000"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                autoFocus
                required
              />
            </label>

            {error && <div className="auth-error">{error}</div>}

            <button
              type="submit"
              className="btn primary auth-submit"
              disabled={totpCode.length !== 6 || submitting}
            >
              {submitting ? "Verifying..." : "Verify & Sign In"}
            </button>

            <button
              type="button"
              className="btn auth-submit"
              onClick={() => {
                setPending2fa(null);
                setTotpCode("");
                setError(null);
              }}
            >
              Back to Log In
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="screen-shell">
      <div className="auth-card">
        <div className="auth-header">
          <PixelMochiLogo size={42} />
          <div className="auth-brand-text">
            <h1>MOCHI</h1>
            <p>
              {isFirstSetup && isSignup
                ? "First-time setup · Create your account"
                : "2D Pixel Art & Animation Studio"}
            </p>
          </div>
        </div>

        {allowSignup && (
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={!isSignup}
              className={`auth-tab ${!isSignup ? "active" : ""}`}
              onClick={() => {
                setError(null);
                onSwitchMode("login");
              }}
            >
              Log In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isSignup}
              className={`auth-tab ${isSignup ? "active" : ""}`}
              onClick={() => {
                setError(null);
                onSwitchMode("signup");
              }}
            >
              Sign Up
            </button>
          </div>
        )}

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="field">
            <span className="field-label">Username</span>
            <input
              type="text"
              className="text-input"
              placeholder="pixel_artist"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </label>

          <label className="field">
            <span className="field-label">Password</span>
            <div className="password-wrap">
              <input
                type={showPassword ? "text" : "password"}
                className="text-input has-eye"
                placeholder={isSignup ? "At least 6 characters" : "Enter password"}
                autoComplete={isSignup ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                className="eye-btn"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((v) => !v)}
              >
                <EyeIcon visible={showPassword} />
              </button>
            </div>
            {passwordTooShort && (
              <span className="field-hint err">Minimum 6 characters</span>
            )}
          </label>

          {isSignup && (
            <label className="field">
              <span className="field-label">Confirm Password</span>
              <div className="password-wrap">
                <input
                  type={showConfirm ? "text" : "password"}
                  className={`text-input has-eye ${
                    hasConfirmInput ? (passwordsMatch ? "valid" : "invalid") : ""
                  }`}
                  placeholder="Re-enter password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="eye-btn"
                  aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                  onClick={() => setShowConfirm((v) => !v)}
                >
                  <EyeIcon visible={showConfirm} />
                </button>
              </div>
              {hasConfirmInput && (
                <span className={`field-hint ${passwordsMatch ? "ok" : "err"}`}>
                  {passwordsMatch ? "Passwords match" : "Passwords do not match"}
                </span>
              )}
            </label>
          )}

          {error && <div className="auth-error">{error}</div>}

          <button type="submit" className="btn primary auth-submit" disabled={!canSubmit}>
            {submitting ? "Please wait..." : isSignup ? "Create Account" : "Log In"}
          </button>
        </form>
      </div>
    </div>
  );
}

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

export function MenuScreen({
  user,
  apiBase,
  authToken,
  projects,
  currentProject,
  loading,
  onResumeStudio,
  onCreateNew,
  onOpenSaved,
  onDeleteSaved,
  onTotpStatusChange,
  onMcpTokenStatusChange,
  onLogout,
}: {
  user: AuthUser;
  apiBase: string;
  authToken: string;
  projects: SavedProjectSummary[];
  currentProject: SpriteProject;
  loading: boolean;
  onResumeStudio: () => void;
  onCreateNew: (name: string, width: number, height: number) => void;
  onOpenSaved: (id: number) => void;
  onDeleteSaved: (id: number) => void;
  onTotpStatusChange: (enabled: boolean) => void;
  onMcpTokenStatusChange: (hasToken: boolean) => void;
  onLogout: () => void;
}) {
  const [nav, setNav] = useState<"projects" | "new" | "security">("projects");
  const [query, setQuery] = useState("");
  const [customName, setCustomName] = useState("new_sprite");
  const [customW, setCustomW] = useState(32);
  const [customH, setCustomH] = useState(32);

  // Inline 2FA Authenticator state
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [manualSecret, setManualSecret] = useState<string | null>(null);
  const [twoFaCode, setTwoFaCode] = useState("");
  const [twoFaError, setTwoFaError] = useState<string | null>(null);
  const [twoFaSuccess, setTwoFaSuccess] = useState<string | null>(null);
  const [twoFaBusy, setTwoFaBusy] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Remote MCP API Key state
  const [mcpToken, setMcpToken] = useState<string | null>(null);
  const [mcpBusy, setMcpBusy] = useState(false);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [copiedMcp, setCopiedMcp] = useState(false);

  const mcpEndpoint = `${apiBase || window.location.origin}/mcp`;
  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        mochi: {
          url: mcpEndpoint,
          headers: {
            Authorization: `Bearer ${mcpToken || "<YOUR_MOCHI_MCP_TOKEN>"}`,
          },
        },
      },
    },
    null,
    2
  );

  const handleGenerateMcpToken = async () => {
    setMcpBusy(true);
    setMcpError(null);
    try {
      const res = await fetch(`${apiBase}/api/auth/mcp-token`, {
        method: "POST",
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setMcpError(data.error || "Could not generate MCP token");
        return;
      }
      setMcpToken(data.token);
      onMcpTokenStatusChange(true);
    } catch {
      setMcpError("Could not reach MOCHI server");
    } finally {
      setMcpBusy(false);
    }
  };

  const handleRevokeMcpToken = async () => {
    setMcpBusy(true);
    setMcpError(null);
    try {
      const res = await fetch(`${apiBase}/api/auth/mcp-token`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        setMcpToken(null);
        onMcpTokenStatusChange(false);
      }
    } catch {
      setMcpError("Could not reach MOCHI server");
    } finally {
      setMcpBusy(false);
    }
  };

  const load2faSetup = async () => {
    setTwoFaError(null);
    setTwoFaSuccess(null);
    setTwoFaCode("");
    setTwoFaBusy(true);
    try {
      const res = await fetch(`${apiBase}/api/auth/2fa/setup`, {
        method: "POST",
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = (await res.json()) as {
        secret?: string;
        qrDataUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.secret || !data.qrDataUrl) {
        setTwoFaError(data.error || "Could not start 2FA setup");
      } else {
        setManualSecret(data.secret);
        setQrDataUrl(data.qrDataUrl);
      }
    } catch {
      setTwoFaError("Could not reach MOCHI server");
    } finally {
      setTwoFaBusy(false);
    }
  };

  useEffect(() => {
    if (nav === "security" && !user.totpEnabled && !qrDataUrl && !twoFaBusy) {
      load2faSetup();
    }
  }, [nav, user.totpEnabled]);

  const handleConfirm2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (twoFaCode.length !== 6 || twoFaBusy) return;
    setTwoFaBusy(true);
    setTwoFaError(null);
    setTwoFaSuccess(null);
    try {
      const endpoint = user.totpEnabled ? "/api/auth/2fa/disable" : "/api/auth/2fa/verify";
      const res = await fetch(`${apiBase}${endpoint}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ code: twoFaCode }),
      });
      const data = (await res.json()) as { totpEnabled?: boolean; error?: string };
      if (!res.ok) {
        setTwoFaError(data.error || "Invalid 6-digit code");
        return;
      }
      const nextEnabled = Boolean(data.totpEnabled);
      onTotpStatusChange(nextEnabled);
      setTwoFaCode("");
      if (!nextEnabled) {
        setQrDataUrl(null);
        setManualSecret(null);
        setTwoFaSuccess("Two-factor authentication disabled.");
      } else {
        setTwoFaSuccess("Authenticator app verified and enabled.");
      }
    } catch {
      setTwoFaError("Could not reach MOCHI server");
    } finally {
      setTwoFaBusy(false);
    }
  };

  const filteredProjects = query.trim()
    ? projects.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()))
    : projects;

  return (
    <div className="launcher-shell">
      {/* Left Navigation Rail */}
      <aside className="launcher-rail">
        <div className="rail-top">
          <div className="rail-brand">
            <PixelMochiLogo size={30} />
            <span>MOCHI</span>
          </div>

          <button
            type="button"
            className="btn primary rail-cta"
            onClick={() => setNav("new")}
          >
            <NavIcon name="plus" />
            <span>New Sprite</span>
          </button>

          <nav className="rail-nav" aria-label="Studio navigation">
            <button
              type="button"
              className={`rail-link ${nav === "projects" ? "active" : ""}`}
              onClick={() => setNav("projects")}
            >
              <NavIcon name="grid" />
              <span>Projects</span>
              <span className="rail-count tabular">{projects.length}</span>
            </button>
            <button
              type="button"
              className={`rail-link ${nav === "new" ? "active" : ""}`}
              onClick={() => setNav("new")}
            >
              <NavIcon name="plus" />
              <span>New Canvas</span>
            </button>
            <button
              type="button"
              className={`rail-link ${nav === "security" ? "active" : ""}`}
              onClick={() => setNav("security")}
            >
              <NavIcon name="shield" />
              <span>Security</span>
              <span className={`rail-status ${user.totpEnabled ? "on" : ""}`}>
                {user.totpEnabled ? "2FA" : "Off"}
              </span>
            </button>
          </nav>
        </div>

        <div className="rail-footer">
          <div className="rail-user">
            <span className="rail-avatar" aria-hidden="true">
              {user.username.slice(0, 1).toUpperCase()}
            </span>
            <span className="rail-username">@{user.username}</span>
          </div>
          <button
            type="button"
            className="rail-signout"
            title="Sign Out"
            aria-label="Sign Out"
            onClick={onLogout}
          >
            <NavIcon name="logout" />
          </button>
        </div>
      </aside>

      {/* Main Launcher Stage */}
      <main className="launcher-stage">
        {nav === "projects" && (
          <div className="stage-inner">
            <header className="stage-header">
              <h1 className="stage-title">Projects</h1>
              <div className="stage-actions">
                <label className="search-box">
                  <NavIcon name="search" />
                  <input
                    type="text"
                    placeholder="Filter sprites..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
                <button type="button" className="btn primary" onClick={onResumeStudio}>
                  Open Canvas
                </button>
              </div>
            </header>

            {/* Active Session Strip */}
            <section className="active-strip" aria-label="Active canvas">
              <div className="active-strip-left">
                <div className="active-thumb-box">
                  <SpritePreviewCanvas
                    frame={currentProject.frames[0]}
                    width={currentProject.width}
                    height={currentProject.height}
                    maxSize={44}
                  />
                </div>
                <div className="active-meta">
                  <span className="active-name">{currentProject.name}</span>
                  <span className="active-sub tabular">
                    {currentProject.width}×{currentProject.height} · {currentProject.frames.length} frames · In memory
                  </span>
                </div>
              </div>
              <button type="button" className="btn" onClick={onResumeStudio}>
                Resume
              </button>
            </section>

            {/* Saved Projects Gallery */}
            {loading ? (
              <div className="launcher-empty">Loading saved sprites...</div>
            ) : filteredProjects.length === 0 ? (
              <div className="launcher-empty">
                <p>
                  {query
                    ? `No sprites matching "${query}".`
                    : "No saved sprites yet. Open the canvas and hit Save to store your work."}
                </p>
                {!query && (
                  <button type="button" className="btn primary" onClick={() => setNav("new")}>
                    Create First Sprite
                  </button>
                )}
              </div>
            ) : (
              <div className="sprite-gallery">
                {filteredProjects.map((p) => (
                  <article key={p.id} className="sprite-tile">
                    <button
                      type="button"
                      className="sprite-tile-stage"
                      onClick={() => onOpenSaved(p.id)}
                      aria-label={`Open ${p.name}`}
                    >
                      <SpritePreviewCanvas
                        frame={p.first_frame}
                        width={p.width}
                        height={p.height}
                        maxSize={96}
                      />
                    </button>
                    <div className="sprite-tile-foot">
                      <div className="sprite-tile-meta">
                        <span className="sprite-tile-name" title={p.name}>
                          {p.name}
                        </span>
                        <span className="sprite-tile-sub tabular">
                          {p.width}×{p.height} · {p.frame_count}f · {formatShortDate(p.updated_at)}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="tile-del-btn"
                        title={`Delete ${p.name}`}
                        onClick={() => onDeleteSaved(p.id)}
                      >
                        Delete
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {nav === "new" && (
          <div className="stage-inner">
            <header className="stage-header">
              <h1 className="stage-title">New Canvas</h1>
              <button type="button" className="btn" onClick={() => setNav("projects")}>
                Back to Projects
              </button>
            </header>

            <div className="preset-gallery">
              {[
                { label: "Icon & Tile", size: 16, grid: 4 },
                { label: "Character Sprite", size: 32, grid: 6 },
                { label: "Detailed Sprite", size: 64, grid: 8 },
                { label: "Scene / Boss", size: 128, grid: 10 },
              ].map((p) => (
                <button
                  key={p.size}
                  type="button"
                  className="size-tile"
                  onClick={() => onCreateNew(`sprite_${p.size}x${p.size}`, p.size, p.size)}
                >
                  <div
                    className="size-tile-preview"
                    style={{
                      backgroundSize: `${Math.round(64 / p.grid)}px ${Math.round(64 / p.grid)}px`,
                    }}
                  >
                    <span className="size-tile-dim tabular">
                      {p.size}×{p.size}
                    </span>
                  </div>
                  <span className="size-tile-label">{p.label}</span>
                </button>
              ))}
            </div>

            <form
              className="custom-bar"
              onSubmit={(e) => {
                e.preventDefault();
                const w = Math.max(8, Math.min(256, Math.round(customW)));
                const h = Math.max(8, Math.min(256, Math.round(customH)));
                onCreateNew(customName.trim() || "custom_sprite", w, h);
              }}
            >
              <label className="field custom-name-field">
                <span className="field-label">Sprite Name</span>
                <input
                  type="text"
                  className="text-input"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="hero_idle"
                />
              </label>
              <label className="field custom-dim-field">
                <span className="field-label">Width</span>
                <input
                  type="number"
                  className="text-input tabular"
                  min={8}
                  max={256}
                  value={customW}
                  onChange={(e) => setCustomW(Number(e.target.value))}
                />
              </label>
              <label className="field custom-dim-field">
                <span className="field-label">Height</span>
                <input
                  type="number"
                  className="text-input tabular"
                  min={8}
                  max={256}
                  value={customH}
                  onChange={(e) => setCustomH(Number(e.target.value))}
                />
              </label>
              <button type="submit" className="btn primary custom-create-btn">
                Create Sprite
              </button>
            </form>
          </div>
        )}

        {nav === "security" && (
          <div className="stage-inner">
            <header className="stage-header">
              <h1 className="stage-title">Two-Factor Authentication</h1>
              <span className={`sec-badge ${user.totpEnabled ? "on" : ""}`}>
                {user.totpEnabled ? "Active" : "Not Enabled"}
              </span>
            </header>

            <div className="security-layout">
              {!user.totpEnabled ? (
                <>
                  <div className="security-qr-col">
                    <div className="qr-box">
                      {qrDataUrl ? (
                        <img src={qrDataUrl} alt="Authenticator QR Code" className="qr-img" />
                      ) : (
                        <span className="empty-state">Generating QR...</span>
                      )}
                    </div>
                    {manualSecret && (
                      <div className="secret-row">
                        <code className="secret-code">{manualSecret}</code>
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => {
                            navigator.clipboard?.writeText(manualSecret);
                            setCopiedSecret(true);
                            window.setTimeout(() => setCopiedSecret(false), 1500);
                          }}
                        >
                          {copiedSecret ? "Copied" : "Copy"}
                        </button>
                      </div>
                    )}
                  </div>

                  <form className="security-form-col" onSubmit={handleConfirm2fa}>
                    <p className="modal-desc">
                      Scan the QR code with Google Authenticator, Authy, 1Password, or Apple
                      Passwords, then enter the 6-digit code below to activate 2FA.
                    </p>
                    <label className="field">
                      <span className="field-label">6-Digit Code</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        className="text-input totp-input tabular"
                        placeholder="000000"
                        value={twoFaCode}
                        onChange={(e) => setTwoFaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        required
                      />
                    </label>
                    {twoFaError && <div className="auth-error">{twoFaError}</div>}
                    {twoFaSuccess && <div className="field-hint ok">{twoFaSuccess}</div>}
                    <button
                      type="submit"
                      className="btn primary auth-submit"
                      disabled={twoFaCode.length !== 6 || twoFaBusy}
                    >
                      {twoFaBusy ? "Verifying..." : "Verify & Enable 2FA"}
                    </button>
                  </form>
                </>
              ) : (
                <form className="security-form-col" onSubmit={handleConfirm2fa}>
                  <p className="modal-desc">
                    Your account is protected with an authenticator app. Enter a current 6-digit
                    code to disable two-factor authentication.
                  </p>
                  <label className="field">
                    <span className="field-label">Current 6-Digit Code</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      className="text-input totp-input tabular"
                      placeholder="000000"
                      value={twoFaCode}
                      onChange={(e) => setTwoFaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      required
                    />
                  </label>
                  {twoFaError && <div className="auth-error">{twoFaError}</div>}
                  {twoFaSuccess && <div className="field-hint ok">{twoFaSuccess}</div>}
                  <button
                    type="submit"
                    className="btn auth-submit"
                    disabled={twoFaCode.length !== 6 || twoFaBusy}
                  >
                    {twoFaBusy ? "Verifying..." : "Disable 2FA"}
                  </button>
                </form>
              )}
            </div>

            <div className="mcp-section">
              <header className="stage-header" style={{ marginTop: 28 }}>
                <h2 className="stage-title" style={{ fontSize: 17 }}>
                  Remote MCP API Key
                </h2>
                <span className={`sec-badge ${user.hasMcpToken ? "on" : ""}`}>
                  {user.hasMcpToken ? "Key Active" : "Not Created"}
                </span>
              </header>
              <p className="modal-desc" style={{ marginBottom: 12 }}>
                Connect Claude Code, Cursor, or Gemini CLI directly to your self-hosted MOCHI
                server over Streamable HTTP (<code>{mcpEndpoint}</code>).
              </p>

              <div className="mcp-actions">
                <button
                  type="button"
                  className="btn primary"
                  disabled={mcpBusy}
                  onClick={handleGenerateMcpToken}
                >
                  {mcpBusy ? "Working..." : user.hasMcpToken ? "Rotate API Key" : "Generate API Key"}
                </button>
                {user.hasMcpToken && (
                  <button
                    type="button"
                    className="btn"
                    disabled={mcpBusy}
                    onClick={handleRevokeMcpToken}
                  >
                    Revoke Key
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    navigator.clipboard?.writeText(mcpConfigJson);
                    setCopiedMcp(true);
                    window.setTimeout(() => setCopiedMcp(false), 1600);
                  }}
                >
                  {copiedMcp ? "Copied JSON" : "Copy MCP Config"}
                </button>
              </div>

              {mcpError && <div className="auth-error" style={{ marginTop: 10 }}>{mcpError}</div>}

              {mcpToken && (
                <div className="secret-row" style={{ marginTop: 10 }}>
                  <code className="secret-code">{mcpToken}</code>
                  <span className="field-hint ok">Shown once — copy now</span>
                </div>
              )}

              <pre className="mcp-config-pre">
                <code>{mcpConfigJson}</code>
              </pre>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
