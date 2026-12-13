import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { HttpError } from "../lib/http.js";

const db = new PrismaClient();
const VAULT_KEY_VERSION = 1;

function vaultKey(): Buffer {
  const secret = process.env.KEY_ENCRYPTION_SECRET;
  if (!secret) throw new HttpError(503, "Vault is not configured");
  if (/^[0-9a-fA-F]{64}$/.test(secret)) return Buffer.from(secret, "hex");
  return crypto.createHash("sha256").update(secret).digest();
}

export interface VaultEntryMetadata {
  id: string;
  purpose: string;
  keyVersion: number;
  createdAt: string;
}

export async function vaultSeal(
  userId: string,
  purpose: string,
  plaintext: string,
): Promise<{ id: string }> {
  const key = vaultKey();
  const iv = crypto.randomBytes(12);
  const aad = Buffer.from(`${userId}|${purpose}|${VAULT_KEY_VERSION}`, "utf8");
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  const id = `vault_${crypto.randomBytes(16).toString("hex")}`;
  await db.secretVault.create({
    data: {
      id,
      userId,
      purpose,
      nonce: iv.toString("base64url"),
      ciphertext: `${iv.toString("base64url")}.${tag.toString("base64url")}.${ciphertext.toString("base64url")}`,
      keyVersion: VAULT_KEY_VERSION,
    },
  });
  return { id };
}

export async function vaultUnseal(userId: string, id: string): Promise<string> {
  const row = await db.secretVault.findUnique({ where: { id } });
  if (!row || row.userId !== userId) {
    throw new HttpError(404, "Vault entry not found");
  }
  const key = vaultKey();
  const parts = row.ciphertext.split(".");
  if (parts.length !== 3) {
    throw new HttpError(500, "Vault decrypt failed");
  }
  const iv = Buffer.from(parts[0], "base64url");
  const tag = Buffer.from(parts[1], "base64url");
  const ciphertext = Buffer.from(parts[2], "base64url");
  const aad = Buffer.from(`${userId}|${row.purpose}|${row.keyVersion}`, "utf8");

  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    throw new HttpError(500, "Vault decrypt failed");
  }
}

export async function vaultDelete(userId: string, id: string): Promise<void> {
  const row = await db.secretVault.findUnique({ where: { id } });
  if (!row || row.userId !== userId) {
    throw new HttpError(404, "Vault entry not found");
  }
  await db.secretVault.delete({ where: { id } });
}

export async function vaultList(userId: string): Promise<VaultEntryMetadata[]> {
  const rows = await db.secretVault.findMany({
    where: { userId },
    select: { id: true, purpose: true, keyVersion: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((row) => ({
    id: row.id,
    purpose: row.purpose,
    keyVersion: row.keyVersion,
    createdAt: row.createdAt.toISOString(),
  }));
}
