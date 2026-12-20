import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import QRCode from "qrcode";
import { z } from "zod";
import type { SqlClient } from "./db.js";
import { buildOtpAuthUrl, generateTotpSecret, verifyTotpCode } from "./totp.js";

function resolveAuthSecret(): string {
  const configured = process.env.MOCHI_AUTH_SECRET?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "MOCHI_AUTH_SECRET must be set when NODE_ENV=production. Generate one with: openssl rand -hex 32"
    );
  }
  const ephemeral = crypto.randomBytes(32).toString("hex");
  console.error(
    "[MOCHI AUTH] MOCHI_AUTH_SECRET not set; using an ephemeral dev secret (sessions reset on restart)."
  );
  return ephemeral;
}

const AUTH_SECRET = resolveAuthSecret();
const CORS_ORIGIN = process.env.MOCHI_CORS_ORIGIN || "*";
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const TEMP_2FA_TTL_MS = 5 * 60 * 1000; // 5 minutes

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function hashMcpToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

const SignupSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(3, "Username must be at least 3 characters")
      .max(32, "Username must be at most 32 characters")
      .regex(/^[a-zA-Z0-9_-]+$/, "Use letters, numbers, _ or - only"),
    password: z.string().min(6, "Password must be at least 6 characters").max(128),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

const LoginSchema = z.object({
  username: z.string().trim().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});

const SaveProjectSchema = z.object({
  id: z.number().int().positive().optional(),
  project: z.object({
    name: z.string().min(1).max(128),
    width: z.number().int().min(1).max(512),
    height: z.number().int().min(1).max(512),
    palette: z.array(z.string()),
    frames: z.array(z.unknown()).min(1),
  }),
});

export interface AuthUser {
  id: number;
  username: string;
  totpEnabled?: boolean;
  hasMcpToken?: boolean;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(":");
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function signToken(user: AuthUser, scope: "session" | "2fa_pending" = "session"): string {
  const ttl = scope === "2fa_pending" ? TEMP_2FA_TTL_MS : TOKEN_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({ id: user.id, username: user.username, scope, exp: Date.now() + ttl })
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", AUTH_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyToken(
  token: string,
  expectedScope: "session" | "2fa_pending" = "session"
): AuthUser | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac("sha256", AUTH_SECRET).update(payload).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      id: number;
      username: string;
      scope?: string;
      exp: number;
    };
    if (!decoded.exp || decoded.exp < Date.now()) return null;
    if ((decoded.scope ?? "session") !== expectedScope) return null;
    return { id: decoded.id, username: decoded.username };
  } catch {
    return null;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": CORS_ORIGIN,
    "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  });
  res.end(json);
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 8 * 1024 * 1024) {
      throw new Error("Request body too large");
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  return text ? JSON.parse(text) : {};
}

function getAuthUser(req: IncomingMessage): AuthUser | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith("Bearer ")) return null;
  return verifyToken(auth.slice(7).trim());
}

/**
 * Verifies either a signed session token or a user-issued `mochi_...` MCP API key.
 */
export async function verifyAnyToken(token: string | null | undefined, db: SqlClient): Promise<AuthUser | null> {
  if (!token) return null;
  const trimmed = token.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("mochi_")) {
    const hash = hashMcpToken(trimmed);
    const found = await db.query<{ id: number; username: string; totp_enabled: boolean }>(
      "SELECT id, username, totp_enabled FROM users WHERE mcp_token_hash = $1",
      [hash]
    );
    const row = found.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      username: row.username,
      totpEnabled: Boolean(row.totp_enabled),
      hasMcpToken: true,
    };
  }

  return verifyToken(trimmed, "session");
}

export interface ApiHandlerOptions {
  /** Optional handler for Streamable HTTP MCP requests at `/mcp` */
  mcpHandler?: (req: IncomingMessage, res: ServerResponse, user: AuthUser) => Promise<void>;
  /** Optional directory containing built static web UI (`index.html`, `assets/*`) */
  webDistDir?: string | null;
}

async function tryServeStatic(
  webDistDir: string,
  pathname: string,
  res: ServerResponse
): Promise<boolean> {
  const root = path.resolve(webDistDir);
  const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  let target = path.resolve(root, relPath);
  if (!target.startsWith(root)) return false;

  try {
    const stat = await fs.stat(target);
    if (stat.isDirectory()) {
      target = path.join(target, "index.html");
    }
  } catch {
    // SPA fallback for client routes without a file extension
    if (!path.extname(relPath)) {
      target = path.join(root, "index.html");
    } else {
      return false;
    }
  }

  try {
    const data = await fs.readFile(target);
    const ext = path.extname(target).toLowerCase();
    const cacheControl = relPath.startsWith("assets/")
      ? "public, max-age=31536000, immutable"
      : "no-cache";
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": cacheControl,
    });
    res.end(data);
    return true;
  } catch {
    return false;
  }
}

export function createApiHandler(db: SqlClient, options: ApiHandlerOptions = {}) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url || "/", "http://localhost");
    const method = req.method || "GET";

    if (method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": CORS_ORIGIN,
        "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id",
        "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      });
      res.end();
      return;
    }

    try {
      // Streamable HTTP MCP endpoint (authenticated via session token or `mochi_...` API key)
      if (url.pathname === "/mcp" && options.mcpHandler) {
        const auth = req.headers.authorization;
        const rawToken = auth?.startsWith("Bearer ")
          ? auth.slice(7).trim()
          : url.searchParams.get("token");
        const user = await verifyAnyToken(rawToken, db);
        if (!user) {
          sendJson(res, 401, {
            error: "Unauthorized. Provide Authorization: Bearer <mochi_mcp_token>.",
          });
          return;
        }
        await options.mcpHandler(req, res, user);
        return;
      }

      if (url.pathname === "/api/health" && method === "GET") {
        sendJson(res, 200, { ok: true, db: db.backend });
        return;
      }

      if (url.pathname === "/api/auth/setup-status" && method === "GET") {
        const countRes = await db.query<{ count: string | number }>("SELECT COUNT(*) AS count FROM users");
        const count = Number(countRes.rows[0]?.count ?? 0);
        const allowSignup = count === 0 || process.env.MOCHI_ALLOW_SIGNUP !== "false";
        sendJson(res, 200, { hasUsers: count > 0, allowSignup });
        return;
      }

      if (url.pathname === "/api/auth/signup" && method === "POST") {
        const countRes = await db.query<{ count: string | number }>("SELECT COUNT(*) AS count FROM users");
        const existingCount = Number(countRes.rows[0]?.count ?? 0);
        if (existingCount > 0 && process.env.MOCHI_ALLOW_SIGNUP === "false") {
          sendJson(res, 403, { error: "Signups are disabled on this server" });
          return;
        }
        const body = await readBody(req);
        const parsed = SignupSchema.safeParse(body);
        if (!parsed.success) {
          sendJson(res, 400, { error: parsed.error.issues[0]?.message || "Invalid input" });
          return;
        }
        const username = parsed.data.username.toLowerCase();
        const existing = await db.query<{ id: number }>(
          "SELECT id FROM users WHERE username = $1",
          [username]
        );
        if (existing.rows.length > 0) {
          sendJson(res, 409, { error: "Username is already taken" });
          return;
        }
        const passwordHash = hashPassword(parsed.data.password);
        const inserted = await db.query<{ id: number; username: string }>(
          "INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username",
          [username, passwordHash]
        );
        const user: AuthUser = { ...inserted.rows[0], totpEnabled: false, hasMcpToken: false };
        sendJson(res, 201, { token: signToken(user), user });
        return;
      }

      if (url.pathname === "/api/auth/login" && method === "POST") {
        const body = await readBody(req);
        const parsed = LoginSchema.safeParse(body);
        if (!parsed.success) {
          sendJson(res, 400, { error: parsed.error.issues[0]?.message || "Invalid input" });
          return;
        }
        const username = parsed.data.username.toLowerCase();
        const found = await db.query<{
          id: number;
          username: string;
          password_hash: string;
          totp_enabled: boolean;
        }>(
          "SELECT id, username, password_hash, totp_enabled FROM users WHERE username = $1",
          [username]
        );
        const row = found.rows[0];
        if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
          sendJson(res, 401, { error: "Invalid username or password" });
          return;
        }
        if (row.totp_enabled) {
          const tempToken = signToken({ id: row.id, username: row.username }, "2fa_pending");
          sendJson(res, 200, { requires2fa: true, tempToken, username: row.username });
          return;
        }
        const user: AuthUser = { id: row.id, username: row.username, totpEnabled: false };
        sendJson(res, 200, { token: signToken(user), user });
        return;
      }

      if (url.pathname === "/api/auth/login/2fa" && method === "POST") {
        const body = (await readBody(req)) as { tempToken?: string; code?: string };
        const pending = body.tempToken ? verifyToken(body.tempToken, "2fa_pending") : null;
        if (!pending) {
          sendJson(res, 401, { error: "2FA session expired. Please log in again." });
          return;
        }
        const found = await db.query<{ id: number; username: string; totp_secret: string | null }>(
          "SELECT id, username, totp_secret FROM users WHERE id = $1 AND totp_enabled = TRUE",
          [pending.id]
        );
        const row = found.rows[0];
        if (!row?.totp_secret || !verifyTotpCode(row.totp_secret, String(body.code ?? ""))) {
          sendJson(res, 401, { error: "Invalid 6-digit authenticator code" });
          return;
        }
        const user: AuthUser = { id: row.id, username: row.username, totpEnabled: true };
        sendJson(res, 200, { token: signToken(user), user });
        return;
      }

      if (url.pathname === "/api/auth/me" && method === "GET") {
        const user = getAuthUser(req);
        if (!user) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }
        const found = await db.query<{ totp_enabled: boolean; mcp_token_hash: string | null }>(
          "SELECT totp_enabled, mcp_token_hash FROM users WHERE id = $1",
          [user.id]
        );
        if (found.rows.length === 0) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }
        sendJson(res, 200, {
          user: {
            ...user,
            totpEnabled: Boolean(found.rows[0].totp_enabled),
            hasMcpToken: Boolean(found.rows[0].mcp_token_hash),
          },
        });
        return;
      }

      if (url.pathname === "/api/auth/mcp-token" && method === "POST") {
        const user = getAuthUser(req);
        if (!user) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }
        const rawToken = `mochi_${crypto.randomBytes(24).toString("hex")}`;
        await db.query("UPDATE users SET mcp_token_hash = $1 WHERE id = $2", [
          hashMcpToken(rawToken),
          user.id,
        ]);
        sendJson(res, 200, { token: rawToken, hasMcpToken: true });
        return;
      }

      if (url.pathname === "/api/auth/mcp-token" && method === "DELETE") {
        const user = getAuthUser(req);
        if (!user) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }
        await db.query("UPDATE users SET mcp_token_hash = NULL WHERE id = $1", [user.id]);
        sendJson(res, 200, { ok: true, hasMcpToken: false });
        return;
      }

      if (url.pathname === "/api/auth/2fa/setup" && method === "POST") {
        const user = getAuthUser(req);
        if (!user) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }
        const secret = generateTotpSecret();
        await db.query("UPDATE users SET totp_secret = $1 WHERE id = $2", [secret, user.id]);
        const otpauthUrl = buildOtpAuthUrl(user.username, secret, "MOCHI");
        const qrDataUrl = await QRCode.toDataURL(otpauthUrl, {
          width: 220,
          margin: 1,
          color: { dark: "#14161B", light: "#FFFFFF" },
        });
        sendJson(res, 200, { secret, otpauthUrl, qrDataUrl });
        return;
      }

      if (url.pathname === "/api/auth/2fa/verify" && method === "POST") {
        const user = getAuthUser(req);
        if (!user) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }
        const body = (await readBody(req)) as { code?: string };
        const found = await db.query<{ totp_secret: string | null }>(
          "SELECT totp_secret FROM users WHERE id = $1",
          [user.id]
        );
        const secret = found.rows[0]?.totp_secret;
        if (!secret || !verifyTotpCode(secret, String(body.code ?? ""))) {
          sendJson(res, 400, { error: "Invalid 6-digit code. Try again." });
          return;
        }
        await db.query("UPDATE users SET totp_enabled = TRUE WHERE id = $1", [user.id]);
        sendJson(res, 200, { ok: true, totpEnabled: true });
        return;
      }

      if (url.pathname === "/api/auth/2fa/disable" && method === "POST") {
        const user = getAuthUser(req);
        if (!user) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }
        const body = (await readBody(req)) as { code?: string };
        const found = await db.query<{ totp_secret: string | null }>(
          "SELECT totp_secret FROM users WHERE id = $1",
          [user.id]
        );
        const secret = found.rows[0]?.totp_secret;
        if (!secret || !verifyTotpCode(secret, String(body.code ?? ""))) {
          sendJson(res, 400, { error: "Invalid 6-digit authenticator code" });
          return;
        }
        await db.query("UPDATE users SET totp_enabled = FALSE, totp_secret = NULL WHERE id = $1", [
          user.id,
        ]);
        sendJson(res, 200, { ok: true, totpEnabled: false });
        return;
      }

      if (url.pathname === "/api/projects" && method === "GET") {
        const user = getAuthUser(req);
        if (!user) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }
        const result = await db.query<{
          id: number;
          name: string;
          width: number;
          height: number;
          frame_count: number;
          updated_at: string;
          first_frame: unknown;
        }>(
          "SELECT id, name, width, height, frame_count, updated_at, data->'frames'->0 AS first_frame FROM projects WHERE user_id = $1 ORDER BY updated_at DESC",
          [user.id]
        );
        sendJson(res, 200, { projects: result.rows });
        return;
      }

      if (url.pathname === "/api/projects" && method === "POST") {
        const user = getAuthUser(req);
        if (!user) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }
        const body = await readBody(req);
        const parsed = SaveProjectSchema.safeParse(body);
        if (!parsed.success) {
          sendJson(res, 400, { error: parsed.error.issues[0]?.message || "Invalid project payload" });
          return;
        }
        const { id, project } = parsed.data;
        if (id) {
          const updated = await db.query<{ id: number; name: string; updated_at: string }>(
            `UPDATE projects
             SET name = $1, width = $2, height = $3, frame_count = $4, data = $5::jsonb, updated_at = NOW()
             WHERE id = $6 AND user_id = $7
             RETURNING id, name, updated_at`,
            [
              project.name,
              project.width,
              project.height,
              project.frames.length,
              JSON.stringify(project),
              id,
              user.id,
            ]
          );
          if (updated.rows.length > 0) {
            sendJson(res, 200, { project: updated.rows[0] });
            return;
          }
        }
        const inserted = await db.query<{ id: number; name: string; updated_at: string }>(
          `INSERT INTO projects (user_id, name, width, height, frame_count, data)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb)
           RETURNING id, name, updated_at`,
          [
            user.id,
            project.name,
            project.width,
            project.height,
            project.frames.length,
            JSON.stringify(project),
          ]
        );
        sendJson(res, 201, { project: inserted.rows[0] });
        return;
      }

      const projMatch = url.pathname.match(/^\/api\/projects\/(\d+)$/);
      if (projMatch) {
        const user = getAuthUser(req);
        if (!user) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }
        const projectId = Number(projMatch[1]);
        if (method === "GET") {
          const resRow = await db.query<{ id: number; data: unknown }>(
            "SELECT id, data FROM projects WHERE id = $1 AND user_id = $2",
            [projectId, user.id]
          );
          if (resRow.rows.length === 0) {
            sendJson(res, 404, { error: "Project not found" });
            return;
          }
          sendJson(res, 200, { id: resRow.rows[0].id, project: resRow.rows[0].data });
          return;
        }
        if (method === "DELETE") {
          await db.query("DELETE FROM projects WHERE id = $1 AND user_id = $2", [
            projectId,
            user.id,
          ]);
          sendJson(res, 200, { ok: true });
          return;
        }
      }

      // Serve built web UI static assets & SPA fallback when configured
      if (
        options.webDistDir &&
        method === "GET" &&
        !url.pathname.startsWith("/api/") &&
        url.pathname !== "/mcp"
      ) {
        const served = await tryServeStatic(options.webDistDir, url.pathname, res);
        if (served) return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : "Internal server error" });
    }
  };
}
