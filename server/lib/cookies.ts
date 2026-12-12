import type { CookieOptions, Response } from "express";

function base(): CookieOptions {
  return {
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    ...(process.env.COOKIE_DOMAIN ? { domain: process.env.COOKIE_DOMAIN } : {}),
  };
}

export function accessCookieOptions(): CookieOptions {
  return { ...base(), httpOnly: true, maxAge: 15 * 60 * 1000 };
}

export function refreshCookieOptions(): CookieOptions {
  return { ...base(), httpOnly: true, maxAge: 7 * 24 * 60 * 60 * 1000 };
}

export function csrfCookieOptions(): CookieOptions {
  return { ...base(), httpOnly: false, maxAge: 7 * 24 * 60 * 60 * 1000 };
}

export function setAuthCookies(res: Response, access: string, refresh: string): void {
  res.cookie("auth_token", access, accessCookieOptions());
  res.cookie("refresh_token", refresh, refreshCookieOptions());
}

export function clearAuthCookies(res: Response): void {
  const common = base();
  res.clearCookie("auth_token", { ...common, httpOnly: true });
  res.clearCookie("refresh_token", { ...common, httpOnly: true });
}
