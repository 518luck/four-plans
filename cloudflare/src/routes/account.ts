import { upstreamError } from "../upstream";
import { Hono } from "hono";
import { httpErrorFields, type ApiEnv, type DB } from "../http";
import { logger } from "../../../shared/logger";
import { HttpError, bad, text, type Row } from "../domain";
import {
  randomToken,
  hash,
  equal,
  passwordHash,
  verifyPassword,
  credentials,
  validatePasswordInput,
  input,
  cookieToken,
  sessionCookie,
} from "../auth";
import { loadAccountUser, saveAccountProfile } from "../accountProfile";

export async function currentUser(
  db: DB,
  request: Request,
  now: string,
): Promise<string | null> {
  return (await currentUserIdentity(db, request, now))?.username ?? null;
}

/** The signed-in portal user's numeric id and username. */
export async function currentUserIdentity(
  db: Pick<D1Database, "prepare">,
  request: Request,
  now: string,
): Promise<{ id: number; username: string } | null> {
  const token = cookieToken(request);
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const row = await db
    .prepare(
      "SELECT u.id, u.username FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?",
    )
    .bind(await hash(token), now)
    .first<{ id: number; username: string }>();
  return row ? { id: Number(row.id), username: String(row.username) } : null;
}

// HTTP authentication is checked on each request. Notify the account DO
// so an already-open session subscription also stops at revocation.
async function revokeChatConnections(
  namespace: DurableObjectNamespace,
  tokenHash: string,
  keepCurrent: boolean,
) {
  const response = await namespace
    .getByName("user:1")
    .fetch("https://chat.internal/revoke", {
      method: "POST",
      body: JSON.stringify({ tokenHash, keepCurrent }),
    });
  if (!response.ok)
    throw new HttpError(500, "暂时无法保存，请稍后重试", "internal", {
      ...(await upstreamError(response, [tokenHash])),
      secrets: [tokenHash],
      reason: "session_revoke_failed",
    });
}

async function newSession(
  db: DB,
  request: Request,
  now: Date,
): Promise<string> {
  const token = randomToken();
  await db.batch([
    db
      .prepare(
        "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,1,?)",
      )
      .bind(
        await hash(token),
        new Date(now.getTime() + 2592000000).toISOString(),
      ),
    db
      .prepare("DELETE FROM sessions WHERE expires_at<=?")
      .bind(now.toISOString()),
    db
      .prepare("DELETE FROM login_attempts WHERE expires_at<=?")
      .bind(now.toISOString()),
  ]);
  return sessionCookie(token, request);
}

export const publicAccountRoutes = new Hono<ApiEnv>();

publicAccountRoutes.get("/session", async (c) => {
  const { db, stamp } = c.var;
  const owner = await db.prepare("SELECT id FROM users WHERE id=1").first(),
    username = await currentUser(db, c.req.raw, stamp);
  return c.json({
    configured: !!owner,
    user: username ? await loadAccountUser(db, username) : null,
  });
});

publicAccountRoutes.post("/setup", async (c) => {
  const { db, now, stamp } = c.var;
  const request = c.req.raw;
  if (await db.prepare("SELECT id FROM users WHERE id=1").first())
    throw new HttpError(409, "账号已经设置，请直接登录", "configured");
  const body = await input(request, ["username", "password", "accessKey"]);
  if (!c.env.BOOTSTRAP_TOKEN)
    throw new HttpError(
      503,
      "首次账号初始化暂未开放，请联系部署者",
      "unavailable",
    );
  if (
    typeof body.accessKey !== "string" ||
    !equal(body.accessKey, c.env.BOOTSTRAP_TOKEN)
  )
    throw new HttpError(403, "初始化密钥不正确", "bootstrap");
  const { username, password } = credentials(body),
    encoded = await passwordHash(password);
  const result = await db
    .prepare(
      "INSERT OR IGNORE INTO users(id,username,password_hash,created_at) VALUES(1,?,?,?)",
    )
    .bind(username, encoded, stamp)
    .run();
  if (!result.meta.changes)
    throw new HttpError(409, "账号已经设置，请直接登录", "configured");
  const response = c.json(await loadAccountUser(db, username), 201);
  response.headers.set("Set-Cookie", await newSession(db, request, now));
  return response;
});

publicAccountRoutes.post("/login", async (c) => {
  const { db, now, stamp } = c.var;
  const request = c.req.raw;
  const ip = await hash(request.headers.get("CF-Connecting-IP") || "local"),
    attempt = await db
      .prepare(
        "SELECT failures FROM login_attempts WHERE ip_hash=? AND expires_at>?",
      )
      .bind(ip, stamp)
      .first<Row>();
  if (Number(attempt?.failures || 0) >= 10)
    throw new HttpError(429, "尝试次数过多，请 15 分钟后再试", "rate_limit");
  const body = await input(request, ["username", "password"]);
  const username = text(body.username).trim(),
    password = text(body.password);
  if (new TextEncoder().encode(password).length > 72) bad("密码最多 72 个字节");
  const owner = await db
    .prepare("SELECT username,password_hash FROM users WHERE id=1")
    .first<Row>();
  if (
    !owner ||
    !(await verifyPassword(password, String(owner.password_hash))) ||
    username !== owner.username
  ) {
    await db
      .prepare(
        "INSERT INTO login_attempts(ip_hash,failures,expires_at) VALUES(?,1,?) ON CONFLICT(ip_hash) DO UPDATE SET failures=CASE WHEN expires_at>? THEN failures+1 ELSE 1 END,expires_at=CASE WHEN expires_at>? THEN expires_at ELSE excluded.expires_at END",
      )
      .bind(ip, new Date(now.getTime() + 900000).toISOString(), stamp, stamp)
      .run();
    throw new HttpError(401, "登录账号或密码不正确", "credentials");
  }
  await db.prepare("DELETE FROM login_attempts WHERE ip_hash=?").bind(ip).run();
  const response = c.json(await loadAccountUser(db, username));
  response.headers.set("Set-Cookie", await newSession(db, request, now));
  return response;
});

export const accountRoutes = new Hono<ApiEnv>();

accountRoutes.put("/account/profile", async (c) => {
  const { db, stamp, username } = c.var;
  return c.json(await saveAccountProfile(db, username, c.req.raw, stamp));
});

accountRoutes.put("/account/password", async (c) => {
  const { db } = c.var;
  const request = c.req.raw;
  const body = await input(request, ["currentPassword", "newPassword"]);
  const currentPassword = text(body.currentPassword);
  const newPassword = validatePasswordInput(body.newPassword, "新密码");
  const owner = await db
    .prepare("SELECT password_hash FROM users WHERE id=1")
    .first<Row>();
  if (
    !owner ||
    !(await verifyPassword(currentPassword, String(owner.password_hash)))
  ) {
    throw new HttpError(401, "当前密码不正确", "credentials");
  }
  const nextHash = await passwordHash(newPassword);
  const currentTokenHash = await hash(cookieToken(request));
  await db.batch([
    db.prepare("UPDATE users SET password_hash=? WHERE id=1").bind(nextHash),
    db
      .prepare("DELETE FROM sessions WHERE user_id=1 AND token_hash<>?")
      .bind(currentTokenHash),
  ]);
  const httpRequestId = c.get("requestId");
  c.executionCtx.waitUntil(
    revokeChatConnections(c.env.CHAT_RUNS, currentTokenHash, true).catch(
      (error) => {
        logger.error({
          event: "account.chat_revoke_failed",
          operation: "password",
          keepCurrent: true,
          ...(httpRequestId && { httpRequestId }),
          ...httpErrorFields(error),
        });
      },
    ),
  );
  return c.json({ status: "ok" });
});

accountRoutes.post("/logout", async (c) => {
  const request = c.req.raw;
  const tokenHash = await hash(cookieToken(request));
  await c.var.db
    .prepare("DELETE FROM sessions WHERE token_hash=?")
    .bind(tokenHash)
    .run();
  const httpRequestId = c.get("requestId");
  c.executionCtx.waitUntil(
    revokeChatConnections(c.env.CHAT_RUNS, tokenHash, false).catch((error) => {
      logger.error({
        event: "account.chat_revoke_failed",
        operation: "logout",
        keepCurrent: false,
        ...(httpRequestId && { httpRequestId }),
        ...httpErrorFields(error),
      });
    }),
  );
  return new Response(null, {
    status: 204,
    headers: { "Set-Cookie": sessionCookie("", request, true) },
  });
});
