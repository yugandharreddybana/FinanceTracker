import crypto from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { db } from "../lib/prisma.js";
import { HttpError } from "../lib/http.js";
import { open, seal } from "../lib/secretBox.js";
import { createAccessToken, createOpaqueRefreshToken, hashRefreshToken } from "../lib/jwt.js";

function rpID(): string {
  return process.env.WEBAUTHN_RP_ID || "localhost";
}

function origin(): string {
  return process.env.WEBAUTHN_ORIGIN || process.env.FRONTEND_URL || "http://localhost:3000";
}

export async function registrationOptions(userId: string) {
  const user = await db().appUser.findUnique({ where: { id: userId } });
  if (!user?.email) throw new HttpError(404, "User not found");
  const existing = await db().authenticator.findMany({ where: { userId } });
  const options = await generateRegistrationOptions({
    rpName: "Finance Tracker",
    rpID: rpID(),
    userName: user.email,
    userID: new TextEncoder().encode(user.id),
    attestationType: "none",
    excludeCredentials: existing.map((row) => ({ id: row.credentialId })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
  });
  await db().webAuthnChallenge.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      email: user.email,
      challenge: options.challenge,
      kind: "register",
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    },
  });
  return options;
}

export async function verifyRegistration(userId: string, body: RegistrationResponseJSON): Promise<void> {
  const challenge = await db().webAuthnChallenge.findFirst({
    where: { userId, kind: "register", expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  if (!challenge) throw new HttpError(400, "WebAuthn challenge expired");
  const verification = await verifyRegistrationResponse({
    response: body,
    expectedChallenge: challenge.challenge,
    expectedOrigin: origin(),
    expectedRPID: rpID(),
  });
  if (!verification.verified || !verification.registrationInfo) throw new HttpError(400, "WebAuthn registration failed");
  const info = verification.registrationInfo;
  await db().authenticator.create({
    data: {
      credentialId: info.credential.id,
      userId,
      publicKey: seal(Buffer.from(info.credential.publicKey).toString("base64url")),
      signCount: info.credential.counter,
      transports: info.credential.transports?.join(",") || null,
    },
  });
  await db().webAuthnChallenge.delete({ where: { id: challenge.id } });
}

export async function loginOptions(email: string) {
  const normalized = email.trim().toLowerCase();
  const user = await db().appUser.findFirst({ where: { email: normalized, deleted: false } });
  if (!user) throw new HttpError(404, "No passkeys for this account");
  const creds = await db().authenticator.findMany({ where: { userId: user.id } });
  if (creds.length === 0) throw new HttpError(404, "No passkeys for this account");
  const options = await generateAuthenticationOptions({
    rpID: rpID(),
    allowCredentials: creds.map((row) => ({ id: row.credentialId })),
    userVerification: "preferred",
  });
  await db().webAuthnChallenge.create({
    data: {
      id: crypto.randomUUID(),
      userId: user.id,
      email: normalized,
      challenge: options.challenge,
      kind: "login",
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    },
  });
  return options;
}

export async function verifyLogin(body: AuthenticationResponseJSON) {
  const credentialId = body.id;
  const authenticator = await db().authenticator.findUnique({ where: { credentialId } });
  if (!authenticator?.userId) throw new HttpError(401, "Unknown credential");
  const challenge = await db().webAuthnChallenge.findFirst({
    where: { userId: authenticator.userId, kind: "login", expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  if (!challenge) throw new HttpError(400, "WebAuthn challenge expired");
  const verification = await verifyAuthenticationResponse({
    response: body,
    expectedChallenge: challenge.challenge,
    expectedOrigin: origin(),
    expectedRPID: rpID(),
    credential: {
      id: authenticator.credentialId,
      publicKey: new Uint8Array(Buffer.from(open(authenticator.publicKey || ""), "base64url")),
      counter: Number(authenticator.signCount),
    },
  });
  if (!verification.verified) throw new HttpError(401, "WebAuthn login failed");
  await db().authenticator.update({
    where: { credentialId },
    data: { signCount: verification.authenticationInfo.newCounter },
  });
  await db().webAuthnChallenge.delete({ where: { id: challenge.id } });
  const user = await db().appUser.findUnique({ where: { id: authenticator.userId } });
  if (!user || user.deleted) throw new HttpError(401, "Unauthorized");
  const sessionUser = { uid: user.id, email: user.email || "", name: user.displayName || "", tokenVersion: user.tokenVersion };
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
    user: { uid: user.id, email: user.email || "", name: user.displayName || "" },
    access: createAccessToken(sessionUser),
    refresh: opaqueToken,
  };
}

export async function deleteCredentials(userId: string): Promise<void> {
  await db().authenticator.deleteMany({ where: { userId } });
}
