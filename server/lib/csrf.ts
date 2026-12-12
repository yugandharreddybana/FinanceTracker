import crypto from "node:crypto";

function secret(): string {
  const value = process.env.CSRF_SECRET;
  if (!value) throw new Error("CSRF_SECRET is not set");
  return value;
}

export function issueCsrfToken(): string {
  const nonce = crypto.randomBytes(32).toString("base64url");
  const sig = crypto.createHmac("sha256", secret()).update(nonce).digest("base64url");
  return `${nonce}.${sig}`;
}

export function csrfTokenValid(token: string | undefined): boolean {
  if (!token) return false;
  const split = token.lastIndexOf(".");
  if (split <= 0) return false;
  const nonce = token.slice(0, split);
  const sig = token.slice(split + 1);
  const expected = crypto.createHmac("sha256", secret()).update(nonce).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
