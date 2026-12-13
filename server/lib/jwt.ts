import crypto from "node:crypto";

export interface AccessClaims {
  uid: string;
  email: string;
  name: string;
  tokenVersion: number;
  lastActivityAt: number;
  typ: "access";
}

export interface RefreshClaims {
  uid: string;
  email: string;
  name: string;
  tokenVersion: number;
  typ: "refresh";
}

const ISS = "finance-tracker-auth";
const AUD = "finance-tracker-api";

function sign(payload: object, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${signature}`;
}

function read(token: string, secret: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, signature] = parts;
  let headerObj: { alg?: string; typ?: string };
  try {
    headerObj = JSON.parse(Buffer.from(header, "base64url").toString()) as { alg?: string; typ?: string };
  } catch {
    return null;
  }
  if (headerObj.alg !== "HS256" || headerObj.typ !== "JWT") return null;
  const expected = crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function timingOk(payload: Record<string, unknown>, now: number): boolean {
  if (typeof payload.exp !== "number" || payload.exp < now) return false;
  if (typeof payload.iat !== "number" || payload.iat > now + 60) return false;
  if (typeof payload.nbf === "number" && payload.nbf > now + 60) return false;
  if (payload.iss !== ISS || payload.aud !== AUD) return false;
  return true;
}

export function createAccessToken(user: { uid: string; email: string; name: string; tokenVersion: number }, lastActivityAt?: number): string {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret) throw new Error("JWT_ACCESS_SECRET is not set");
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      uid: user.uid,
      email: user.email,
      name: user.name,
      tokenVersion: user.tokenVersion,
      lastActivityAt: lastActivityAt ?? now,
      typ: "access",
      iat: now,
      nbf: now,
      exp: now + 15 * 60,
      iss: ISS,
      aud: AUD,
    },
    secret,
  );
}

export function createRefreshToken(user: { uid: string; email: string; name: string; tokenVersion: number }): string {
  const secret = process.env.JWT_REFRESH_SECRET;
  if (!secret) throw new Error("JWT_REFRESH_SECRET is not set");
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      uid: user.uid,
      email: user.email,
      name: user.name,
      tokenVersion: user.tokenVersion,
      typ: "refresh",
      iat: now,
      nbf: now,
      exp: now + 7 * 24 * 60 * 60,
      iss: ISS,
      aud: AUD,
    },
    secret,
  );
}

export function verifyAccessToken(token: string): AccessClaims | null {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret) return null;
  const payload = read(token, secret);
  if (!payload || !timingOk(payload, Math.floor(Date.now() / 1000))) return null;
  if (payload.typ !== "access") return null;
  if (typeof payload.uid !== "string" || typeof payload.email !== "string" || typeof payload.name !== "string") return null;
  if (typeof payload.tokenVersion !== "number" || typeof payload.lastActivityAt !== "number") return null;
  const now = Math.floor(Date.now() / 1000);
  if (now - payload.lastActivityAt > 3600) return null;
  return {
    uid: payload.uid,
    email: payload.email,
    name: payload.name,
    tokenVersion: payload.tokenVersion,
    lastActivityAt: payload.lastActivityAt,
    typ: "access",
  };
}

export function verifyRefreshToken(token: string): RefreshClaims | null {
  const secret = process.env.JWT_REFRESH_SECRET;
  if (!secret) return null;
  const payload = read(token, secret);
  if (!payload || !timingOk(payload, Math.floor(Date.now() / 1000))) return null;
  if (payload.typ !== "refresh") return null;
  if (typeof payload.uid !== "string" || typeof payload.email !== "string" || typeof payload.name !== "string") return null;
  if (typeof payload.tokenVersion !== "number") return null;
  return {
    uid: payload.uid,
    email: payload.email,
    name: payload.name,
    tokenVersion: payload.tokenVersion,
    typ: "refresh",
  };
}

export function createOpaqueRefreshToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashRefreshToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}
