import type { NextFunction, Request, Response } from "express";
import { createAccessToken, createRefreshToken, verifyAccessToken, verifyRefreshToken } from "../lib/jwt.js";
import { accessCookieOptions, refreshCookieOptions, setAuthCookies } from "../lib/cookies.js";
import { db } from "../lib/prisma.js";

async function rotateRefresh(refreshToken: string): Promise<{ uid: string; email: string; name: string; tokenVersion: number } | null> {
  const claims = verifyRefreshToken(refreshToken);
  if (!claims) return null;
  const updated = await db().appUser.updateMany({
    where: { id: claims.uid, tokenVersion: claims.tokenVersion, deleted: false },
    data: { tokenVersion: { increment: 1 } },
  });
  if (updated.count !== 1) return null;
  const user = await db().appUser.findUnique({ where: { id: claims.uid } });
  if (!user || user.deleted) return null;
  return {
    uid: user.id,
    email: user.email || claims.email,
    name: user.displayName || claims.name,
    tokenVersion: user.tokenVersion,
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
          const nextRefresh = createRefreshToken(rotated);
          setAuthCookies(res, access, nextRefresh);
          req.cookies.auth_token = access;
          req.cookies.refresh_token = nextRefresh;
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
