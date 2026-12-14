import crypto from "node:crypto";
import { db } from "../lib/prisma.js";
import { HttpError } from "../lib/http.js";
import { hashPassword, newSalt, PASSWORD_ITERATIONS, verifyPassword } from "../lib/password.js";
import { createAccessToken, createRefreshToken, createOpaqueRefreshToken, hashRefreshToken } from "../lib/jwt.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOCKOUT_THRESHOLD = 5;

export interface PublicUser {
  uid: string;
  email: string;
  name: string;
}

export interface SessionBundle {
  user: PublicUser;
  access: string;
  refresh: string;
  tokenVersion: number;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function publicUser(row: { id: string; email: string | null; displayName: string | null }): PublicUser {
  return { uid: row.id, email: row.email || "", name: row.displayName || "" };
}

async function ensureProfile(user: { id: string; email: string | null; displayName: string | null }): Promise<void> {
  const existing = await db().userProfile.findUnique({ where: { id: user.id } });
  if (existing) return;
  await db().userProfile.create({
    data: {
      id: user.id,
      email: user.email,
      name: user.displayName,
      role: "USER",
      preferences: { theme: "dark", currency: "INR", language: "en", notifications: true },
    },
  });
}

function assertPassword(password: string): void {
  if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
  if (password.length > 200) throw new HttpError(400, "Password is too long");
}

export async function registerUser(email: string, password: string, name: string): Promise<SessionBundle> {
  if (!name?.trim()) throw new HttpError(400, "Name, email, and password are required");
  if (!EMAIL.test(email)) throw new HttpError(400, "Invalid email address");
  assertPassword(password);
  const normalized = normalizeEmail(email);
  const taken = await db().appUser.findFirst({ where: { email: { equals: normalized, mode: "insensitive" } } });
  if (taken) throw new HttpError(409, "An account with this email already exists");
  const salt = newSalt();
  const user = await db().appUser.create({
    data: {
      id: crypto.randomUUID(),
      username: normalized,
      email: normalized,
      displayName: name.trim(),
      passwordHash: hashPassword(password, salt),
      salt,
      hashIterations: PASSWORD_ITERATIONS,
      emailVerified: false,
      planTier: "FREE",
    },
  });
  await ensureProfile(user);
  return issueSession(user);
}

export async function loginUser(email: string, password: string): Promise<SessionBundle> {
  if (!email || !password) throw new HttpError(400, "Email and password are required");
  const normalized = normalizeEmail(email);
  const lock = await db().loginLockout.findUnique({ where: { email: normalized } });
  if (lock?.lockedUntil && lock.lockedUntil.getTime() > Date.now() && lock.failures >= LOCKOUT_THRESHOLD) {
    throw new HttpError(429, "Account temporarily locked. Try again in 15 minutes.");
  }
  const user = await db().appUser.findFirst({
    where: { email: { equals: normalized, mode: "insensitive" }, deleted: false },
  });
  const iterations = user?.hashIterations || PASSWORD_ITERATIONS;
  const salt = user?.salt || "dummy-salt-for-timing-equalisation";
  const hash = user?.passwordHash || hashPassword(password, salt, iterations);
  const ok = user ? verifyPassword(password, salt, iterations, hash) : false;
  if (!user) hashPassword(password, salt, PASSWORD_ITERATIONS);
  if (!user || !ok) {
    const failures = (lock?.failures || 0) + 1;
    await db().loginLockout.upsert({
      where: { email: normalized },
      create: {
        email: normalized,
        failures,
        lockedUntil: failures >= LOCKOUT_THRESHOLD ? new Date(Date.now() + 15 * 60 * 1000) : null,
      },
      update: {
        failures,
        lockedUntil: failures >= LOCKOUT_THRESHOLD ? new Date(Date.now() + 15 * 60 * 1000) : null,
      },
    });
    throw new HttpError(401, "Invalid email or password");
  }
  if (lock) {
    await db().loginLockout.update({ where: { email: normalized }, data: { failures: 0, lockedUntil: null } });
  }
  if (iterations < PASSWORD_ITERATIONS) {
    const nextSalt = newSalt();
    await db().appUser.update({
      where: { id: user.id },
      data: {
        salt: nextSalt,
        passwordHash: hashPassword(password, nextSalt),
        hashIterations: PASSWORD_ITERATIONS,
      },
    });
  }
  await ensureProfile(user);
  const fresh = await db().appUser.findUniqueOrThrow({ where: { id: user.id } });
  return issueSession(fresh);
}

async function issueSession(user: { id: string; email: string | null; displayName: string | null; tokenVersion: number }): Promise<SessionBundle> {
  const sessionUser = {
    uid: user.id,
    email: user.email || "",
    name: user.displayName || "",
    tokenVersion: user.tokenVersion,
  };
  const opaqueToken = createOpaqueRefreshToken();
  const tokenHash = hashRefreshToken(opaqueToken);
  const now = new Date();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await db().refreshSession.create({
    data: {
      id: crypto.randomUUID(),
      userId: user.id,
      tokenHash,
      email: user.email || "",
      displayName: user.displayName || "",
      createdAt: now,
      lastActivityAt: now,
      expiresAt,
    },
  });
  return {
    user: publicUser(user),
    access: createAccessToken(sessionUser),
    refresh: opaqueToken,
    tokenVersion: user.tokenVersion,
  };
}

export async function changePassword(userId: string, oldPassword: string, newPassword: string): Promise<void> {
  const user = await db().appUser.findUnique({ where: { id: userId } });
  if (!user || !user.salt || !user.passwordHash) throw new HttpError(404, "User not found");
  assertPassword(newPassword);
  if (oldPassword === newPassword) throw new HttpError(400, "New password must differ from the current password");
  const iterations = user.hashIterations || PASSWORD_ITERATIONS;
  if (!verifyPassword(oldPassword, user.salt, iterations, user.passwordHash)) {
    throw new HttpError(400, "Invalid current password");
  }
  const salt = newSalt();
  await db().$transaction([
    db().appUser.update({
      where: { id: userId },
      data: {
        salt,
        passwordHash: hashPassword(newPassword, salt),
        hashIterations: PASSWORD_ITERATIONS,
        passwordChangedAt: new Date(),
        tokenVersion: { increment: 1 },
      },
    }),
    db().refreshSession.deleteMany({ where: { userId } }),
  ]);
}

export async function resetPasswordWithToken(email: string | undefined, token: string, newPassword: string): Promise<void> {
  assertPassword(newPassword);
  if (!token) throw new HttpError(400, "Invalid or expired reset token");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const row = await db().passwordReset.findUnique({ where: { tokenHash } });
  const normalized = email ? normalizeEmail(email) : row?.email;
  if (!row || !normalized || row.email !== normalized || row.expiresAt.getTime() < Date.now()) {
    throw new HttpError(400, "Invalid or expired reset token");
  }
  const user = await db().appUser.findFirst({ where: { email: normalized, deleted: false } });
  if (!user) throw new HttpError(400, "Invalid or expired reset token");
  const salt = newSalt();
  await db().$transaction([
    db().appUser.update({
      where: { id: user.id },
      data: {
        salt,
        passwordHash: hashPassword(newPassword, salt),
        hashIterations: PASSWORD_ITERATIONS,
        passwordChangedAt: new Date(),
        tokenVersion: { increment: 1 },
      },
    }),
    db().refreshSession.deleteMany({ where: { userId: user.id } }),
    db().passwordReset.delete({ where: { id: row.id } }),
  ]);
}

export async function startPasswordReset(email: string): Promise<string | null> {
  const normalized = normalizeEmail(email);
  const user = await db().appUser.findFirst({ where: { email: normalized, deleted: false } });
  if (!user) return null;
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  await db().passwordReset.create({
    data: {
      id: crypto.randomUUID(),
      email: normalized,
      tokenHash,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    },
  });
  return token;
}

export async function startEmailVerification(email: string): Promise<string | null> {
  const normalized = normalizeEmail(email);
  const user = await db().appUser.findFirst({ where: { email: normalized, deleted: false } });
  if (!user) return null;
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  await db().emailVerification.create({
    data: {
      id: crypto.randomUUID(),
      email: normalized,
      tokenHash,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  });
  return token;
}

export async function verifyEmailToken(token: string): Promise<void> {
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const row = await db().emailVerification.findUnique({ where: { tokenHash } });
  if (!row || row.expiresAt.getTime() < Date.now()) throw new HttpError(400, "Invalid or expired verification token");
  await db().$transaction([
    db().appUser.updateMany({ where: { email: row.email }, data: { emailVerified: true } }),
    db().emailVerification.delete({ where: { id: row.id } }),
  ]);
}

export async function purgeUser(userId: string): Promise<void> {
  const prisma = db();
  await prisma.$transaction([
    prisma.transaction.deleteMany({ where: { userId } }),
    prisma.bankAccount.deleteMany({ where: { userId } }),
    prisma.budget.deleteMany({ where: { userId } }),
    prisma.authenticator.deleteMany({ where: { userId } }),
    prisma.incomeSource.deleteMany({ where: { userId } }),
    prisma.investment.deleteMany({ where: { userId } }),
    prisma.loan.deleteMany({ where: { userId } }),
    prisma.recurringPayment.deleteMany({ where: { userId } }),
    prisma.savingsGoal.deleteMany({ where: { userId } }),
    prisma.aiUsageMonthly.deleteMany({ where: { userId } }),
    prisma.webAuthnChallenge.deleteMany({ where: { userId } }),
    prisma.userProfile.deleteMany({ where: { id: userId } }),
    prisma.auditLog.create({
      data: {
        id: `log-${crypto.randomUUID()}`,
        userId,
        action: "USER_PURGED",
        entityType: "AppUser",
        entityId: userId,
        details: "Account purged. Prior audit rows stay append-only.",
        timestamp: new Date(),
      },
    }),
    prisma.appUser.deleteMany({ where: { id: userId } }),
  ]);
}

async function ensureSeedAccount(
  email: string,
  displayName: string,
  password: string,
  planTier: "FREE" | "PRO" | "ENTERPRISE",
): Promise<void> {
  const existing = await db().appUser.findFirst({ where: { email } });
  if (existing) {
    const salt = newSalt();
    await db().appUser.update({
      where: { id: existing.id },
      data: {
        emailVerified: true,
        deleted: false,
        planTier,
        salt,
        passwordHash: hashPassword(password, salt),
        hashIterations: PASSWORD_ITERATIONS,
      },
    });
    return;
  }
  const salt = newSalt();
  const user = await db().appUser.create({
    data: {
      id: crypto.randomUUID(),
      username: email,
      email,
      displayName,
      passwordHash: hashPassword(password, salt),
      salt,
      hashIterations: PASSWORD_ITERATIONS,
      emailVerified: true,
      planTier,
    },
  });
  await ensureProfile(user);
}

export async function ensureDemoUser(): Promise<void> {
  const demoPassword = process.env.DEMO_PASSWORD;
  if (demoPassword) {
    await ensureSeedAccount("demo@yugifinance.com", "Demo", demoPassword, "FREE");
  }
  const adminSeedPassword = process.env.ADMIN_SEED_PASSWORD;
  if (adminSeedPassword) {
    await ensureSeedAccount("yugi@example.com", "Yugi", adminSeedPassword, "ENTERPRISE");
    await ensureSeedAccount("free@yugifinance.com", "Free User", adminSeedPassword, "FREE");
    await ensureSeedAccount("pro@yugifinance.com", "Pro User", adminSeedPassword, "PRO");
    await ensureSeedAccount("enterprise@yugifinance.com", "Enterprise User", adminSeedPassword, "ENTERPRISE");
  }
}
