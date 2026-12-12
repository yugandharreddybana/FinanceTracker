import crypto from "node:crypto";

const ITERATIONS = 600_000;

export function hashPassword(password: string, salt: string, iterations = ITERATIONS): string {
  return crypto.pbkdf2Sync(password, salt, iterations, 64, "sha512").toString("hex");
}

export function newSalt(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function verifyPassword(password: string, salt: string, iterations: number, stored: string): boolean {
  const computed = hashPassword(password, salt, iterations);
  const a = Buffer.from(computed);
  const b = Buffer.from(stored);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export const PASSWORD_ITERATIONS = ITERATIONS;
