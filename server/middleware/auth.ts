import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { createAccessToken, createOpaqueRefreshToken, hashRefreshToken, verifyAccessToken } from "../lib/jwt.js";
import { accessCookieOptions, refreshCookieOptions, setAuthCookies } from "../lib/cookies.js";
import { db } from "../lib/prisma.js";

interface RotatedSession {
  uid: string;
  email: string;
  name: string;
  tokenVersion: number;
  refreshToken: string;
}

async function rotateRefresh(refreshToken: string): Promise<RotatedSession | null> {
  const tokenHash = hashRefreshToken(refreshToken);
  const session = await db().refreshSession.findFirst({ where: { tokenHash } });
  if (!session) return null;
  const now = new Date();
  if (session.expiresAt < now) {
    await db().refreshSession.delete({ where: { id: session.id } });
    return null;
  }
  const idleLimit = new Date(Date.now() - 60 * 60 * 1000);
  if (session.lastActivityAt < idleLimit) {
    await db().refreshSession.delete({ where: { id: session.id } });
    return null;
  }
  const user = await db().appUser.findUnique({ where: { id: session.userId } });
  if (!user || user.deleted) {
    await db().refreshSession.delete({ where: { id: session.id } });
    return null;
  }
  if (session.createdAt < (user.passwordChangedAt || new Date(0))) {
    await db().refreshSession.delete({ where: { id: session.id } });
    return null;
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
  if (!rotated) return null;
  return {
    uid: user.id,
    email: user.email || session.email,
    name: user.displayName || session.displayName || "",
    tokenVersion: user.tokenVersion,
    refreshToken: newToken,
  };
}

export async function authMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.headers.authorization;
    let token = header && /^bearer /i.test(header) ? header.slice(7) : req.cookies?.auth_token;
    let claims = typeof token === "string" ? verifyAccessToken(token) : null;

    if (!claims) {
      const refresh = req.cookies?.refresh_token;
      if (typeof refresh === "string") {
        const rotated = await rotateRefresh(refresh);
        if (rotated) {
          const now = Math.floor(Date.now() / 1000);
          const access = createAccessToken(rotated, now);
          setAuthCookies(res, access, rotated.refreshToken);
          req.cookies.auth_token = access;
          req.cookies.refresh_token = rotated.refreshToken;
          claims = verifyAccessToken(access);
        }
      }
    }

    if (!claims) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const user = await db().appUser.findUnique({ where: { id: claims.uid } });
    if (!user || user.deleted || user.tokenVersion !== claims.tokenVersion) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const now = Math.floor(Date.now() / 1000);
    if (now - claims.lastActivityAt > 60) {
      const access = createAccessToken(
        { uid: user.id, email: user.email || claims.email, name: user.displayName || claims.name, tokenVersion: user.tokenVersion },
        now,
      );
      res.cookie("auth_token", access, accessCookieOptions());
    }

    req.user = {
      uid: user.id,
      email: user.email || claims.email,
      name: user.displayName || claims.name,
    };
    next();
  } catch (error) {
    next(error);
  }
}

export { refreshCookieOptions };
