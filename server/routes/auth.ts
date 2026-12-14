import crypto from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { asyncHandler, HttpError, requireUser } from "../lib/http.js";
import { issueCsrfToken } from "../lib/csrf.js";
import { csrfCookieOptions, setAuthCookies, clearAuthCookies } from "../lib/cookies.js";
import { authMiddleware } from "../middleware/auth.js";
import { createAccessToken, createOpaqueRefreshToken, createRefreshToken, hashRefreshToken, verifyRefreshToken } from "../lib/jwt.js";
import { db } from "../lib/prisma.js";
import {
  changePassword,
  loginUser,
  purgeUser,
  registerUser,
  resetPasswordWithToken,
  startEmailVerification,
  startPasswordReset,
  verifyEmailToken,
} from "../services/users.js";
import { sendMail } from "../services/mail.js";
import * as family from "../services/family.js";
import * as audit from "../services/audit.js";
import * as webauthn from "../services/webauthn.js";

const router = Router();
const prod = process.env.NODE_ENV === "production";

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: prod ? 20 : 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please try again later" },
});

router.get("/csrf", (_req, res) => {
  const csrfToken = issueCsrfToken();
  res.cookie("ft_csrf", csrfToken, csrfCookieOptions());
  res.json({ csrfToken });
});

router.post("/register", authLimiter, asyncHandler(async (req, res) => {
  const body = z.object({
    email: z.string(),
    password: z.string(),
    name: z.string(),
  }).parse(req.body);
  const session = await registerUser(body.email, body.password, body.name);
  setAuthCookies(res, session.access, session.refresh);
  const linkToken = await startEmailVerification(session.user.email);
  let verificationEmailSent = false;
  if (linkToken) {
    const base = process.env.FRONTEND_URL || "http://localhost:3000";
    verificationEmailSent = await sendMail(session.user.email, "Verify your FinanceTracker email", `${base}/verify-email?token=${encodeURIComponent(linkToken)}`);
  }
  res.status(201).json({ user: session.user, verificationEmailSent });
}));

router.post("/login", authLimiter, asyncHandler(async (req, res) => {
  const body = z.object({ email: z.string(), password: z.string() }).parse(req.body);
  const session = await loginUser(body.email, body.password);
  setAuthCookies(res, session.access, session.refresh);
  res.json({ user: session.user });
}));

router.post("/demo-login", authLimiter, asyncHandler(async (_req, res) => {
  const password = process.env.DEMO_PASSWORD;
  if (!password) throw new HttpError(503, "Demo account is not configured");
  const session = await loginUser("demo@yugifinance.com", password);
  setAuthCookies(res, session.access, session.refresh);
  res.json({ user: session.user });
}));

router.post("/refresh", asyncHandler(async (req, res) => {
  const refresh = req.cookies?.refresh_token;
  if (typeof refresh !== "string") throw new HttpError(401, "Unauthorized");
  const tokenHash = crypto.createHash("sha256").update(refresh).digest("hex");
  const session = await db().refreshSession.findFirst({ where: { tokenHash } });
  if (!session) throw new HttpError(401, "Unauthorized");
  const now = new Date();
  if (session.expiresAt < now) {
    await db().refreshSession.delete({ where: { id: session.id } });
    throw new HttpError(401, "Unauthorized");
  }
  const idleLimit = new Date(Date.now() - 60 * 60 * 1000);
  if (session.lastActivityAt < idleLimit) {
    await db().refreshSession.delete({ where: { id: session.id } });
    throw new HttpError(401, "Unauthorized");
  }
  const user = await db().appUser.findUnique({ where: { id: session.userId } });
  if (!user || user.deleted) {
    await db().refreshSession.delete({ where: { id: session.id } });
    throw new HttpError(401, "Unauthorized");
  }
  if (session.createdAt < (user.passwordChangedAt || new Date(0))) {
    await db().refreshSession.delete({ where: { id: session.id } });
    throw new HttpError(401, "Unauthorized");
  }
  if (session.tokenHash !== tokenHash) {
    await db().refreshSession.deleteMany({ where: { userId: session.userId } });
    throw new HttpError(401, "Unauthorized");
  }
  const newToken = createOpaqueRefreshToken();
  const newTokenHash = hashRefreshToken(newToken);
  const rotated = await db().$transaction(async (tx) => {
    const consumed = await tx.refreshSession.deleteMany({ where: { id: session.id, tokenHash } });
    if (consumed.count !== 1) return false;
    await tx.refreshSession.create({
      data: {
        id: crypto.randomUUID(),
        userId: session.userId,
        tokenHash: newTokenHash,
        email: session.email,
        displayName: session.displayName,
        createdAt: now,
        lastActivityAt: now,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });
    return true;
  });
  if (!rotated) throw new HttpError(401, "Unauthorized");
  const sessionUser = { uid: user.id, email: user.email || session.email, name: user.displayName || session.displayName || "", tokenVersion: user.tokenVersion };
  setAuthCookies(res, createAccessToken(sessionUser), newToken);
  res.json({ user: { uid: sessionUser.uid, email: sessionUser.email, name: sessionUser.name } });
}));

router.post("/logout", authMiddleware, asyncHandler(async (req, res) => {
  const user = requireUser(req);
  await db().$transaction([
    db().appUser.update({ where: { id: user.uid }, data: { tokenVersion: { increment: 1 } } }),
    db().refreshSession.deleteMany({ where: { userId: user.uid } }),
  ]);
  clearAuthCookies(res);
  res.json({ ok: true });
}));

router.get("/me", authMiddleware, asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const user = requireUser(req);
  res.json({ user });
}));

router.post("/forgot-password", authLimiter, asyncHandler(async (req, res) => {
  const email = z.object({ email: z.string() }).parse(req.body).email;
  const token = await startPasswordReset(email);
  if (token) {
    const base = process.env.FRONTEND_URL || "http://localhost:3000";
    await sendMail(email, "Reset your FinanceTracker password", `${base}/reset-password?token=${encodeURIComponent(token)}`);
  }
  res.json({ ok: true });
}));

router.post("/reset-password", authLimiter, asyncHandler(async (req, res) => {
  const body = z.object({
    email: z.string().optional(),
    otp: z.string().optional(),
    token: z.string().optional(),
    newPassword: z.string(),
  }).parse(req.body);
  await resetPasswordWithToken(body.email, body.otp || body.token || "", body.newPassword);
  res.json({ ok: true });
}));

router.post("/change-password", authMiddleware, asyncHandler(async (req, res) => {
  const body = z.object({ oldPassword: z.string(), newPassword: z.string() }).parse(req.body);
  await changePassword(requireUser(req).uid, body.oldPassword, body.newPassword);
  clearAuthCookies(res);
  res.json({ ok: true });
}));

router.post("/verify-email", authLimiter, asyncHandler(async (req, res) => {
  const token = z.object({ token: z.string() }).parse(req.body).token;
  await verifyEmailToken(token);
  res.json({ ok: true });
}));

router.delete("/account", authMiddleware, asyncHandler(async (req, res) => {
  await purgeUser(requireUser(req).uid);
  clearAuthCookies(res);
  res.status(204).end();
}));

router.post("/family", authMiddleware, asyncHandler(async (req, res) => {
  const user = requireUser(req);
  res.status(201).json(await family.createFamily(user.uid, String(req.body?.name || ""), String(req.body?.adminName || user.name)));
}));
router.get("/family/:id", authMiddleware, asyncHandler(async (req, res) => {
  res.json(await family.getFamily(requireUser(req).uid, String(req.params.id)));
}));
router.post("/family/:id/members", authMiddleware, asyncHandler(async (req, res) => {
  res.json(await family.addFamilyMember(requireUser(req).uid, String(req.params.id), String(req.body?.name || ""), String(req.body?.role || "Member")));
}));
router.delete("/family/:id/members/:uid", authMiddleware, asyncHandler(async (req, res) => {
  res.json(await family.removeFamilyMember(requireUser(req).uid, String(req.params.id), String(req.params.uid)));
}));
router.delete("/family/:id", authMiddleware, asyncHandler(async (req, res) => {
  await family.deleteFamily(requireUser(req).uid, String(req.params.id));
  res.status(204).end();
}));

router.get("/audit/logs", authMiddleware, asyncHandler(async (req, res) => {
  res.json(await audit.listAuditLogs(requireUser(req).uid));
}));
router.post("/audit/logs", authMiddleware, asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const logs = Array.isArray(req.body?.logs) ? req.body.logs : [];
  await audit.appendAuditLogs(user.uid, user.name, logs);
  res.status(201).json({ ok: true });
}));

router.post("/webauthn/register/options", authMiddleware, asyncHandler(async (req, res) => {
  res.json(await webauthn.registrationOptions(requireUser(req).uid));
}));
router.post("/webauthn/register/verify", authMiddleware, asyncHandler(async (req, res) => {
  await webauthn.verifyRegistration(requireUser(req).uid, req.body);
  res.json({ ok: true });
}));
router.post("/webauthn/login/options", authLimiter, asyncHandler(async (req, res) => {
  res.json(await webauthn.loginOptions(String(req.body?.email || "")));
}));
router.post("/webauthn/login/verify", authLimiter, asyncHandler(async (req, res) => {
  const session = await webauthn.verifyLogin(req.body);
  setAuthCookies(res, session.access, session.refresh);
  res.json({ user: session.user });
}));
router.delete("/webauthn/credentials", authMiddleware, asyncHandler(async (req, res) => {
  await webauthn.deleteCredentials(requireUser(req).uid);
  res.status(204).end();
}));

export const authRouter = router;
