import type { NextFunction, Request, Response } from "express";
import { csrfTokenValid } from "../lib/csrf.js";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

export function csrfMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (SAFE.has(req.method)) {
    next();
    return;
  }
  if (req.path === "/api/billing/webhook") {
    next();
    return;
  }
  const header = req.get("x-csrf-token");
  const cookie = req.cookies?.ft_csrf;
  if (!header || !cookie || header !== cookie || !csrfTokenValid(header)) {
    res.status(403).json({ error: "CSRF token missing or invalid" });
    return;
  }
  next();
}
