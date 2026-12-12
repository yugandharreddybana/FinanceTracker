import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "../lib/prisma.js";
import { HttpError } from "../lib/http.js";
import { assertCanCreate, assertFeature, resourceLimit, tierOf } from "./plans.js";

interface Member {
  uid: string;
  name: string;
  role: string;
}

function present(row: { id: string; name: string | null; members: unknown; sharedBudgets: unknown; sharedAccounts: unknown }) {
  return {
    id: row.id,
    name: row.name || "",
    members: Array.isArray(row.members) ? row.members : [],
    sharedBudgets: Array.isArray(row.sharedBudgets) ? row.sharedBudgets : [],
    sharedAccounts: Array.isArray(row.sharedAccounts) ? row.sharedAccounts : [],
  };
}

async function owned(userId: string, id: string) {
  const row = await db().familyAccount.findUnique({ where: { id } });
  if (!row || row.deleted) throw new HttpError(404, "Family not found");
  const members = Array.isArray(row.members) ? (row.members as unknown as Member[]) : [];
  const isMember = row.ownerId === userId || members.some((member) => member.uid === userId);
  if (!isMember) throw new HttpError(404, "Family not found");
  return row;
}

export async function listFamilies(userId: string) {
  await assertFeature(userId, "FAMILY");
  const rows = await db().familyAccount.findMany({ where: { deleted: false, OR: [{ ownerId: userId }] } });
  return rows.map(present);
}

export async function getFamily(userId: string, id: string) {
  await assertFeature(userId, "FAMILY");
  return present(await owned(userId, id));
}

export async function createFamily(userId: string, name: string, adminName: string) {
  await assertCanCreate(userId, "FAMILY_MEMBER");
  const row = await db().familyAccount.create({
    data: {
      id: `fam-${crypto.randomUUID()}`,
      ownerId: userId,
      name: name.trim(),
      members: [{ uid: userId, name: adminName.trim() || name.trim(), role: "Admin" }],
      sharedAccounts: [],
      sharedBudgets: [],
    },
  });
  return present(row);
}

export async function updateFamily(userId: string, id: string, input: { name?: string; sharedAccounts?: string[]; sharedBudgets?: string[] }) {
  await assertFeature(userId, "FAMILY");
  const row = await owned(userId, id);
  if (row.ownerId !== userId) throw new HttpError(403, "Only the owner can update this family");
  const saved = await db().familyAccount.update({
    where: { id },
    data: {
      name: input.name?.trim() || undefined,
      sharedAccounts: input.sharedAccounts,
      sharedBudgets: input.sharedBudgets,
    },
  });
  return present(saved);
}

export async function deleteFamily(userId: string, id: string): Promise<void> {
  await assertFeature(userId, "FAMILY");
  const row = await owned(userId, id);
  if (row.ownerId !== userId) throw new HttpError(403, "Only the owner can delete this family");
  await db().familyAccount.update({ where: { id }, data: { deleted: true, deletedAt: new Date() } });
}

export async function addFamilyMember(userId: string, id: string, name: string, role: string) {
  await assertFeature(userId, "FAMILY");
  const row = await owned(userId, id);
  if (row.ownerId !== userId) throw new HttpError(403, "Only the owner can add members");
  const members = Array.isArray(row.members) ? [...(row.members as unknown as Member[])] : [];
  const tier = await tierOf(userId);
  const limit = resourceLimit(tier, "FAMILY_MEMBER");
  if (limit != null && members.length >= limit) throw new HttpError(403, "Plan limit reached for this resource");
  members.push({ uid: `mem-${crypto.randomUUID()}`, name: name.trim(), role: role === "Admin" ? "Admin" : "Member" });
  const saved = await db().familyAccount.update({ where: { id }, data: { members: members as unknown as Prisma.InputJsonValue } });
  return present(saved);
}

export async function removeFamilyMember(userId: string, id: string, memberId: string) {
  await assertFeature(userId, "FAMILY");
  const row = await owned(userId, id);
  if (row.ownerId !== userId) throw new HttpError(403, "Only the owner can remove members");
  if (memberId === row.ownerId) throw new HttpError(400, "The owner cannot be removed");
  const members = (Array.isArray(row.members) ? (row.members as unknown as Member[]) : []).filter((member) => member.uid !== memberId);
  const saved = await db().familyAccount.update({ where: { id }, data: { members: members as unknown as Prisma.InputJsonValue } });
  return present(saved);
}
