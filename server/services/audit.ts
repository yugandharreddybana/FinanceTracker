import crypto from "node:crypto";
import { db } from "../lib/prisma.js";

export async function listAuditLogs(userId: string) {
  const rows = await db().auditLog.findMany({ where: { userId }, orderBy: { timestamp: "desc" }, take: 500 });
  return rows.map((row) => ({
    id: row.id,
    timestamp: row.timestamp.toISOString(),
    userId: row.userId || "",
    userName: row.userName || "",
    action: row.action || "",
    details: row.details || "",
    entityType: row.entityType || "",
    entityId: row.entityId || "",
  }));
}

export async function appendAuditLogs(
  userId: string,
  userName: string,
  logs: Array<{ action?: string; details?: string; entityType?: string; entityId?: string; id?: string; timestamp?: string }>,
) {
  if (logs.length > 100) logs = logs.slice(0, 100);
  for (const log of logs) {
    await db().auditLog.create({
      data: {
        id: log.id && /^[A-Za-z0-9._-]{1,100}$/.test(log.id) ? log.id : `log-${crypto.randomUUID()}`,
        userId,
        userName,
        action: (log.action || "EVENT").slice(0, 255),
        details: (log.details || "").slice(0, 4000),
        entityType: (log.entityType || "").slice(0, 255),
        entityId: (log.entityId || "").slice(0, 255),
        timestamp: log.timestamp ? new Date(log.timestamp) : new Date(),
      },
    });
  }
}
