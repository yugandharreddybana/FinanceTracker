import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { db } from '../lib/prisma.js';
import { HttpError } from '../lib/http.js';
import { Decimal } from '../../shared/money.js';
import { applyApprovedProposal, notifyStatementRejected } from './approvals.js';

const HITL_ID_PREFIX = 'hitl_';
const MAX_PROPOSAL_SIZE = 32 * 1024; // 32 KiB

const CHECKPOINTS: Record<string, { maxRiskTier: number }> = {
  DOCUMENT_INGESTION: { maxRiskTier: 2 },
  CHAT_WRITE: { maxRiskTier: 2 },
  EXPENSE_RULE: { maxRiskTier: 1 },
  TRADE_EXECUTION: { maxRiskTier: 2 },
  AI_CALIBRATION: { maxRiskTier: 2 },
  RULES_FRESHNESS: { maxRiskTier: 2 },
  PLAN_MUTATION: { maxRiskTier: 2 },
  BUILD_EXECUTION: { maxRiskTier: 2 },
};

function newHitlId(): string {
  return `hitl_${crypto.randomBytes(16).toString('hex')}`;
}

function validateCheckpoint(checkpoint: string): void {
  if (!(checkpoint in CHECKPOINTS)) {
    throw new HttpError(400, `Invalid checkpoint: ${checkpoint}`);
  }
}

function validateRiskTier(checkpoint: string, riskTier: number): void {
  const cp = CHECKPOINTS[checkpoint];
  if (!cp) throw new HttpError(400, `Invalid checkpoint: ${checkpoint}`);
  if (riskTier === 0) throw new HttpError(400, 'Tier 0 is not queued');
  if (riskTier < 0 || riskTier > cp.maxRiskTier) {
    throw new HttpError(400, `Risk tier ${riskTier} exceeds maximum ${cp.maxRiskTier} for checkpoint ${checkpoint}`);
  }
}

function validateMoneyFields(obj: unknown, path: string = ''): void {
  if (obj === null || obj === undefined) return;
  if (typeof obj === 'object') {
    for (const [key, value] of Object.entries(obj)) {
      const keyPath = path ? `${path}.${key}` : key;
      if (key === 'amount' || key === 'price' || key === 'quantity' || key === 'rate') {
        if (typeof value !== 'string' || !/^-?\d{1,14}(\.\d{1,4})?$/.test(value)) {
          throw new HttpError(400, `Proposal money field is not a decimal string`);
        }
      } else if (Array.isArray(value)) {
        value.forEach((item, idx) => validateMoneyFields(item, `${keyPath}[${idx}]`));
      } else if (typeof value === 'object' && value !== null) {
        validateMoneyFields(value, keyPath);
      } else if (Array.isArray(value)) {
        value.forEach((item, idx) => validateMoneyFields(item, `${keyPath}[${idx}]`));
      }
    }
  }
}

function computeDiff(original: unknown, updated: unknown): Record<string, unknown> {
  const diff: Record<string, unknown> = {};
  if (original === updated) return diff;
  if (typeof original !== typeof updated) {
    diff.value = { before: original, after: updated };
    return diff;
  }
  if (typeof original === 'object' && original !== null && typeof updated === 'object' && updated !== null) {
    if (Array.isArray(original) && Array.isArray(updated)) {
      if (original.length !== updated.length) {
        diff.value = { before: original, after: updated };
      } else {
        for (let i = 0; i < original.length; i++) {
          const subDiff = computeDiff(original[i], updated[i]);
          if (Object.keys(subDiff).length > 0) {
            diff[i] = subDiff;
          }
        }
      }
    } else if (!Array.isArray(original) && !Array.isArray(updated)) {
      const allKeys = new Set([...Object.keys(original), ...Object.keys(updated)]);
      for (const key of allKeys) {
        const subDiff = computeDiff((original as any)[key], (updated as any)[key]);
        if (Object.keys(subDiff).length > 0) {
          diff[key] = subDiff;
        }
      }
    } else {
      diff.value = { before: original, after: updated };
    }
  } else {
    diff.value = { before: original, after: updated };
  }
  return diff;
}

export async function createHitlProposal(
  userId: string,
  payload: { checkpoint: string; riskTier: number; title: string; proposalJson: Record<string, unknown>; citedCalcIds?: string[]; citedRecordIds?: string[] }
): Promise<{ id: string; status: string }> {
  validateCheckpoint(payload.checkpoint);
  validateRiskTier(payload.checkpoint, payload.riskTier);
  validateMoneyFields(payload.proposalJson);

  const proposalJsonStr = JSON.stringify(payload.proposalJson);
  if (proposalJsonStr.length > MAX_PROPOSAL_SIZE) {
    throw new HttpError(400, 'Proposal is too large');
  }

  const id = newHitlId();
  await db().$transaction(async (tx) => {
    await tx.hitlActionQueue.create({
      data: {
        id,
        userId,
        checkpoint: payload.checkpoint,
        riskTier: payload.riskTier,
        status: 'PENDING',
        title: payload.title,
        proposalJson: payload.proposalJson as Prisma.InputJsonValue,
        diffJson: {} as Prisma.InputJsonValue,
        citedCalcIds: payload.citedCalcIds || [],
        citedRecordIds: payload.citedRecordIds || [],
      },
    });

    await tx.hitlAuditLog.create({
      data: {
        id: `log-${crypto.randomBytes(16).toString('hex')}`,
        actionId: id,
        event: 'PROPOSED',
        actorId: userId,
        payload: {
          action: 'create',
          checkpoint: payload.checkpoint,
          riskTier: payload.riskTier,
          title: payload.title,
        } as Prisma.InputJsonValue,
      },
    });
  });

  return { id, status: 'PENDING' };
}

export async function listHitlActions(userId: string, status?: string): Promise<Array<{
  id: string;
  userId: string;
  checkpoint: string;
  riskTier: number;
  status: string;
  title: string;
  createdAt: string;
  decidedAt?: string;
}>> {
  const where: any = { userId };
  if (status) where.status = status;

  const rows = await db().hitlActionQueue.findMany({
    where,
    orderBy: { createdAt: 'desc' },
  });

  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    checkpoint: row.checkpoint,
    riskTier: row.riskTier,
    status: row.status,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString(),
  }));
}

export async function getHitlAction(userId: string, id: string): Promise<{
  id: string;
  userId: string;
  checkpoint: string;
  riskTier: number;
  status: string;
  title: string;
  proposalJson: Record<string, unknown>;
  editedJson?: Record<string, unknown>;
  diffJson: Record<string, unknown>;
  citedCalcIds: string[];
  citedRecordIds: string[];
  createdAt: string;
  decidedAt?: string;
  decidedBy?: string;
  audit: Array<{
    id: string;
    event: string;
    actorId: string;
    payload: Record<string, unknown>;
    createdAt: string;
  }>;
}> {
  const entry = await db().hitlActionQueue.findUnique({ where: { id } });
  if (!entry || entry.userId !== userId) {
    throw new HttpError(404, 'HITL action not found');
  }

  const auditLogs = await db().hitlAuditLog.findMany({
    where: { actionId: id },
    orderBy: { createdAt: 'asc' },
  });

  return {
    id: entry.id,
    userId: entry.userId,
    checkpoint: entry.checkpoint,
    riskTier: entry.riskTier,
    status: entry.status,
    title: entry.title,
    proposalJson: entry.proposalJson as Record<string, unknown>,
    editedJson: entry.editedJson as Record<string, unknown> | undefined,
    diffJson: entry.diffJson as Record<string, unknown>,
    citedCalcIds: entry.citedCalcIds,
    citedRecordIds: entry.citedRecordIds,
    createdAt: entry.createdAt.toISOString(),
    decidedAt: entry.decidedAt?.toISOString(),
    decidedBy: entry.decidedBy ?? undefined,
    audit: auditLogs.map((log) => ({
      id: log.id,
      event: log.event,
      actorId: log.actorId,
      payload: log.payload as Record<string, unknown>,
      createdAt: log.createdAt.toISOString(),
    })),
  };
}

export async function approveHitlAction(userId: string, id: string): Promise<{ id: string; status: string }> {
  const entry = await db().hitlActionQueue.findUnique({ where: { id } });
  if (!entry || entry.userId !== userId) {
    throw new HttpError(404, 'HITL action not found');
  }
  if (entry.status !== 'PENDING') {
    throw new HttpError(409, 'Action is not pending');
  }

  await db().$transaction(async (tx) => {
    const decided = await tx.hitlActionQueue.updateMany({
      where: { id, userId, status: 'PENDING' },
      data: { status: 'APPROVED', decidedAt: new Date(), decidedBy: userId },
    });
    if (decided.count !== 1) throw new HttpError(409, 'Action is not pending');
    await applyApprovedProposal(tx, entry);
    await tx.hitlAuditLog.create({
      data: {
        id: `log-${crypto.randomBytes(16).toString('hex')}`,
        actionId: id,
        event: 'APPROVED',
        actorId: userId,
        payload: { action: 'approve', checkpoint: entry.checkpoint } as Prisma.InputJsonValue,
      },
    });
  });

  return { id, status: 'APPROVED' };
}

export async function editHitlAction(userId: string, id: string, payload: { proposalJson: Record<string, unknown> }): Promise<{ id: string; status: string; diffJson: Record<string, unknown> }> {
  const entry = await db().hitlActionQueue.findUnique({ where: { id } });
  if (!entry || entry.userId !== userId) {
    throw new HttpError(404, 'HITL action not found');
  }
  if (entry.status !== 'PENDING') {
    throw new HttpError(409, 'Action is not pending');
  }

  validateMoneyFields(payload.proposalJson);

  const proposalJsonStr = JSON.stringify(payload.proposalJson);
  if (proposalJsonStr.length > MAX_PROPOSAL_SIZE) {
    throw new HttpError(400, 'Proposal is too large');
  }

  const originalProposal = entry.proposalJson as Record<string, unknown>;
  if (entry.checkpoint === 'DOCUMENT_INGESTION' && originalProposal.kind === 'STATEMENT_RECONCILIATION') {
    if (payload.proposalJson.kind !== 'STATEMENT_RECONCILIATION'
      || payload.proposalJson.importId !== originalProposal.importId) {
      throw new HttpError(400, 'Statement proposal must keep its importId');
    }
  }

  const diffJson = computeDiff(originalProposal, payload.proposalJson);

  await db().$transaction(async (tx) => {
    const decided = await tx.hitlActionQueue.updateMany({
      where: { id, userId, status: 'PENDING' },
      data: {
        proposalJson: payload.proposalJson as Prisma.InputJsonValue,
        editedJson: payload.proposalJson as Prisma.InputJsonValue,
        diffJson: diffJson as Prisma.InputJsonValue,
        status: 'EDITED_APPROVED',
        decidedAt: new Date(),
        decidedBy: userId,
      },
    });
    if (decided.count !== 1) throw new HttpError(409, 'Action is not pending');
    await applyApprovedProposal(tx, entry, payload.proposalJson);
    await tx.hitlAuditLog.create({
      data: {
        id: `log-${crypto.randomBytes(16).toString('hex')}`,
        actionId: id,
        event: 'EDITED_APPROVED',
        actorId: userId,
        payload: {
          action: 'edit',
          checkpoint: entry.checkpoint,
          diffJson,
        } as Prisma.InputJsonValue,
      },
    });
  });

  return { id, status: 'EDITED_APPROVED', diffJson };
}

export async function rejectHitlAction(userId: string, id: string, payload: { reason?: string }): Promise<{ id: string; status: string }> {
  const entry = await db().hitlActionQueue.findUnique({ where: { id } });
  if (!entry || entry.userId !== userId) {
    throw new HttpError(404, 'HITL action not found');
  }
  if (entry.status !== 'PENDING') {
    throw new HttpError(409, 'Action is not pending');
  }

  await db().$transaction(async (tx) => {
    const decided = await tx.hitlActionQueue.updateMany({
      where: { id, userId, status: 'PENDING' },
      data: { status: 'REJECTED', decidedAt: new Date(), decidedBy: userId },
    });
    if (decided.count !== 1) throw new HttpError(409, 'Action is not pending');
    await notifyStatementRejected(tx, entry);
    await tx.hitlAuditLog.create({
      data: {
        id: `log-${crypto.randomBytes(16).toString('hex')}`,
        actionId: id,
        event: 'REJECTED',
        actorId: userId,
        payload: { action: 'reject', checkpoint: entry.checkpoint, reason: payload.reason || null } as Prisma.InputJsonValue,
      },
    });
  });

  return { id, status: 'REJECTED' };
}

export async function getAiModels(): Promise<Array<{
  role: string;
  slug: string;
  fallbackSlug?: string;
  embeddingDims?: number;
}>> {
  const rows = await db().aiModelRegistry.findMany();
  return rows.map((row) => ({
    role: row.role,
    slug: row.slug,
    fallbackSlug: row.fallbackSlug || undefined,
    embeddingDims: row.embeddingDims || undefined,
  }));
}

export {
  createHitlProposal as hitlCreate,
  listHitlActions as hitlList,
  getHitlAction as hitlGet,
  approveHitlAction as hitlApprove,
  editHitlAction as hitlEdit,
  rejectHitlAction as hitlReject,
  getAiModels as hitlGetAiModels,
};
