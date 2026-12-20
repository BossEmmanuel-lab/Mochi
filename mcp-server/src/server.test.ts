import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import WebSocket from "ws";
import { ProjectStore } from "./state.js";
import { startLiveSyncHub } from "./ws-hub.js";
import { createStreamableMcpHandler, createWsAuthVerifier, resolveExportDir } from "./index.js";
import { createDbClient } from "./db.js";
import { createApiHandler } from "./auth-api.js";
import { generateTotpCode } from "./totp.js";
import { createProject } from "@mochi/engine";

test("resolveExportDir blocks paths escaping workspace root", () => {
  const root = "/tmp/mochi-workspace";
  assert.equal(resolveExportDir(undefined, root), path.join(root, "exports"));
  assert.equal(resolveExportDir("exports/sprites", root), path.join(root, "exports/sprites"));
  assert.throws(() => resolveExportDir("../../etc", root), /escapes workspace root/);
  assert.throws(() => resolveExportDir("/etc/passwd", root), /escapes workspace root/);
});

test("ws-hub validates payloads and broadcasts delta_pixels without echoing to sender", async () => {
  const store = new ProjectStore();
  const port = 4291;
  const wss = startLiveSyncHub(store, port);
  assert.ok(wss, "WebSocket hub should start");

  const connectClient = () =>
    new Promise<{ ws: WebSocket; next: () => Promise<Record<string, unknown>> }>((resolve, reject) => {
      const ws = new WebSocket(`ws://localhost:${port}`);
      const queue: Record<string, unknown>[] = [];
      const waiters: Array<(msg: Record<string, unknown>) => void> = [];

      ws.on("message", (raw) => {
        const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
        const waiter = waiters.shift();
        if (waiter) waiter(msg);
        else queue.push(msg);
      });

      const next = () =>
        queue.length > 0
          ? Promise.resolve(queue.shift()!)
          : new Promise<Record<string, unknown>>((res) => waiters.push(res));

      ws.once("open", () => resolve({ ws, next }));
      ws.once("error", reject);
    });

  const [c1, c2] = await Promise.all([connectClient(), connectClient()]);
  try {
    const [init1, init2] = await Promise.all([c1.next(), c2.next()]);
    assert.equal(init1.type, "state");
    assert.equal(init2.type, "state");

    // 1. Invalid payload rejected with error
    c1.ws.send(JSON.stringify({ type: "create_project", name: "bad", width: 99999, height: 16 }));
    const errMsg = await c1.next();
    assert.equal(errMsg.type, "error");

    // 2. Valid set_pixels broadcasts delta_pixels to c2, NOT echoed back to c1
    let c1GotEcho = false;
    c1.ws.on("message", () => {
      c1GotEcho = true;
    });
    c1.ws.send(
      JSON.stringify({
        type: "set_pixels",
        frame: 0,
        layer: "base",
        pixels: [{ x: 2, y: 3, color: "#FF5500" }],
      })
    );
    const delta = await c2.next();
    assert.equal(delta.type, "delta_pixels");
    assert.equal(delta.frame, 0);
    assert.equal(delta.layer, "base");
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(c1GotEcho, false, "Origin client must not receive echo");
  } finally {
    c1.ws.terminate();
    c2.ws.terminate();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  }
});

test("Postgres auth signup/login and saved projects API work end-to-end", async () => {
  const store = new ProjectStore();
  const db = await createDbClient({ memory: true });
  const port = 4292;
  const wss = startLiveSyncHub(store, port, createApiHandler(db));
  assert.ok(wss);
  const base = `http://localhost:${port}`;

  try {
    // 0. First-setup status reports hasUsers: false before any signup
    const setupBefore = (await (await fetch(`${base}/api/auth/setup-status`)).json()) as {
      hasUsers: boolean;
    };
    assert.equal(setupBefore.hasUsers, false);

    // 1. Mismatched confirmPassword rejected
    const badRes = await fetch(`${base}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "mochi_dev", password: "secret123", confirmPassword: "wrong" }),
    });
    assert.equal(badRes.status, 400);

    // 2. Valid signup succeeds
    const signRes = await fetch(`${base}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "mochi_dev",
        password: "secret123",
        confirmPassword: "secret123",
      }),
    });
    assert.equal(signRes.status, 201);
    const signed = (await signRes.json()) as { token: string; user: { username: string } };
    assert.equal(signed.user.username, "mochi_dev");
    assert.ok(signed.token);

    // 3. Login with created credentials succeeds
    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "mochi_dev", password: "secret123" }),
    });
    assert.equal(loginRes.status, 200);

    // 4. Save & list project
    const saveRes = await fetch(`${base}/api/projects`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${signed.token}`,
      },
      body: JSON.stringify({ project: store.get() }),
    });
    assert.equal(saveRes.status, 201);

    const listRes = await fetch(`${base}/api/projects`, {
      headers: { Authorization: `Bearer ${signed.token}` },
    });
    assert.equal(listRes.status, 200);
    const listed = (await listRes.json()) as { projects: Array<{ name: string }> };
    assert.equal(listed.projects.length, 1);
    assert.equal(listed.projects[0].name, "untitled_sprite");

    // 5. Setup status now reports hasUsers: true
    const setupAfter = (await (await fetch(`${base}/api/auth/setup-status`)).json()) as {
      hasUsers: boolean;
    };
    assert.equal(setupAfter.hasUsers, true);

    // 6. Enable Authenticator App 2FA and verify login challenge
    const setup2faRes = await fetch(`${base}/api/auth/2fa/setup`, {
      method: "POST",
      headers: { Authorization: `Bearer ${signed.token}` },
    });
    assert.equal(setup2faRes.status, 200);
    const { secret, qrDataUrl } = (await setup2faRes.json()) as {
      secret: string;
      qrDataUrl: string;
    };
    assert.ok(secret.length >= 16);
    assert.ok(qrDataUrl.startsWith("data:image/png;base64,"));

    const code = generateTotpCode(secret);
    const verify2faRes = await fetch(`${base}/api/auth/2fa/verify`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${signed.token}`,
      },
      body: JSON.stringify({ code }),
    });
    assert.equal(verify2faRes.status, 200);

    // Login now requires 2FA challenge
    const challengeRes = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "mochi_dev", password: "secret123" }),
    });
    assert.equal(challengeRes.status, 200);
    const challenge = (await challengeRes.json()) as { requires2fa?: boolean; tempToken?: string };
    assert.equal(challenge.requires2fa, true);
    assert.ok(challenge.tempToken);

    const complete2faRes = await fetch(`${base}/api/auth/login/2fa`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tempToken: challenge.tempToken, code: generateTotpCode(secret) }),
    });
    assert.equal(complete2faRes.status, 200);
    const completed = (await complete2faRes.json()) as { token?: string; user?: { totpEnabled?: boolean } };
    assert.ok(completed.token);
    assert.equal(completed.user?.totpEnabled, true);
  } finally {
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await db.close();
  }
});

test("Self-hosted MVP: WS auth, replace_project sync, signup lock, and Streamable HTTP /mcp", async () => {
  const prevAllowSignup = process.env.MOCHI_ALLOW_SIGNUP;
  process.env.MOCHI_ALLOW_SIGNUP = "false";

  const store = new ProjectStore();
  const db = await createDbClient({ memory: true });
  const port = 4293;
  const apiHandler = createApiHandler(db, {
    mcpHandler: createStreamableMcpHandler(store),
  });
  const wss = startLiveSyncHub(store, port, apiHandler, {
    verifyClient: createWsAuthVerifier(db),
  });
  assert.ok(wss);
  const base = `http://localhost:${port}`;

  try {
    // 1. First owner can still sign up even when MOCHI_ALLOW_SIGNUP=false
    const ownerRes = await fetch(`${base}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "owner",
        password: "password123",
        confirmPassword: "password123",
      }),
    });
    assert.equal(ownerRes.status, 201);
    const { token: sessionToken } = (await ownerRes.json()) as { token: string };

    // 2. Second user signup is blocked with 403
    const secondRes = await fetch(`${base}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "intruder",
        password: "password123",
        confirmPassword: "password123",
      }),
    });
    assert.equal(secondRes.status, 403);

    // 3. Unauthenticated WS connection is rejected with 4401
    const closeCode = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`ws://localhost:${port}`);
      ws.once("close", (code) => resolve(code));
      ws.once("error", reject);
    });
    assert.equal(closeCode, 4401);

    // 4. Authenticated WS connects and syncs replace_project back to ProjectStore
    const authedWs = new WebSocket(`ws://localhost:${port}?token=${encodeURIComponent(sessionToken)}`);
    const initMsg = await new Promise<Record<string, unknown>>((resolve, reject) => {
      authedWs.once("message", (raw) => resolve(JSON.parse(raw.toString())));
      authedWs.once("error", reject);
    });
    assert.equal(initMsg.type, "state");

    const loaded = createProject("loaded_hero", 8, 8);
    authedWs.send(JSON.stringify({ type: "replace_project", project: loaded }));
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(store.get().name, "loaded_hero");
    assert.equal(store.get().width, 8);
    authedWs.terminate();

    // 5. Unauthenticated POST /mcp returns 401
    const unauthMcp = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    assert.equal(unauthMcp.status, 401);

    // 6. Generate MCP API key and invoke set_pixels over Streamable HTTP /mcp
    const keyRes = await fetch(`${base}/api/auth/mcp-token`, {
      method: "POST",
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    assert.equal(keyRes.status, 200);
    const { token: mcpKey } = (await keyRes.json()) as { token: string };
    assert.ok(mcpKey.startsWith("mochi_"));

    const callRes = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${mcpKey}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "set_pixels",
          arguments: {
            frame: 0,
            layer: "base",
            pixels: [{ x: 1, y: 2, color: "#00FFAA" }],
          },
        },
      }),
    });
    assert.equal(callRes.status, 200);
    assert.equal(store.get().frames[0].layers[0].pixels[2 * 8 + 1], "#00FFAA");
  } finally {
    if (prevAllowSignup === undefined) delete process.env.MOCHI_ALLOW_SIGNUP;
    else process.env.MOCHI_ALLOW_SIGNUP = prevAllowSignup;
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await db.close();
  }
});
