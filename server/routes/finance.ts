import { Router } from "express";
import rateLimit from "express-rate-limit";
import crypto from "node:crypto";
import { z } from "zod";
import { asyncHandler, assertId, HttpError, requireUser } from "../lib/http.js";
import { authMiddleware } from "../middleware/auth.js";
import * as ledger from "../services/ledger.js";
import * as resources from "../services/resources.js";
import * as loans from "../services/loans.js";
import * as family from "../services/family.js";
import * as audit from "../services/audit.js";
import { dashboardSnapshot } from "../services/resources.js";
import { db } from "../lib/prisma.js";
import {
  vaultSeal,
  vaultUnseal,
  vaultDelete,
  vaultList,
} from "../services/vault.js";

const router = Router();
const strict = process.env.NODE_ENV === "production" || process.env.STRICT_PROXY_RATE_LIMIT === "true";

router.use(authMiddleware);
router.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  max: strict ? 200 : 5000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please try again later" },
}));

router.get("/transactions", asyncHandler(async (req, res) => {
  res.json(await ledger.listTransactions(requireUser(req).uid));
}));

router.post("/transactions", asyncHandler(async (req, res) => {
  const key = req.get("x-idempotency-key");
  const created = await ledger.createTransaction(requireUser(req).uid, req.body || {}, key);
  res.status(201).json(created);
}));

router.put("/transactions/:id", asyncHandler(async (req, res) => {
  res.json(await ledger.updateTransaction(requireUser(req).uid, assertId(req.params.id), req.body || {}));
}));

router.patch("/transactions/bulk", asyncHandler(async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id: unknown) => typeof id === "string") : [];
  const count = await ledger.bulkUpdateTransactions(requireUser(req).uid, ids, req.body?.updates || {});
  res.json({ updated: count });
}));

router.post("/transactions/bulk-delete", asyncHandler(async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id: unknown) => typeof id === "string") : [];
  const count = await ledger.bulkDeleteTransactions(requireUser(req).uid, ids);
  res.json({ deleted: count });
}));

router.delete("/transactions/:id", asyncHandler(async (req, res) => {
  await ledger.deleteTransaction(requireUser(req).uid, assertId(req.params.id));
  res.status(204).end();
}));

router.post("/transactions/:id/recategorise", asyncHandler(async (req, res) => {
  res.json(await ledger.recategoriseTransaction(requireUser(req).uid, assertId(req.params.id), String(req.body?.category || "")));
}));

const TXN_CACHE_TTL_MS = 3600 * 1000;
const txnCache = new Map<string, { transactions: unknown[]; expiresAt: number }>();

router.post("/sync-transactions", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const transactions = Array.isArray(req.body?.transactions) ? req.body.transactions : [];
  if (transactions.length > 5000) {
    throw new HttpError(413, "Payload exceeds 5,000 rows");
  }
  const byteSize = Buffer.byteLength(JSON.stringify(req.body ?? {}), "utf8");
  if (byteSize > 1_000_000) {
    throw new HttpError(413, "Payload exceeds 1,000,000 bytes");
  }
  await ledger.syncTransactions(user.uid, transactions, req.body?.voidMissing === true);
  txnCache.set(`txn_cache:${user.uid}`, {
    transactions,
    expiresAt: Date.now() + TXN_CACHE_TTL_MS,
  });
  res.json({ ok: true, count: transactions.length });
}));

router.get("/sync-transactions", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const key = `txn_cache:${user.uid}`;
  const entry = txnCache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    txnCache.delete(key);
    res.json({ transactions: [] });
    return;
  }
  res.json({ transactions: entry.transactions });
}));

function crud(
  path: string,
  list: (userId: string) => Promise<unknown>,
  create: (userId: string, body: Record<string, unknown>) => Promise<unknown>,
  update: (userId: string, id: string, body: Record<string, unknown>) => Promise<unknown>,
  remove: (userId: string, id: string) => Promise<void>,
) {
  router.get(path, asyncHandler(async (req, res) => res.json(await list(requireUser(req).uid))));
  router.post(path, asyncHandler(async (req, res) => res.status(201).json(await create(requireUser(req).uid, req.body || {}))));
  router.put(`${path}/:id`, asyncHandler(async (req, res) => {
    res.json(await update(requireUser(req).uid, assertId(req.params.id), req.body || {}));
  }));
  router.delete(`${path}/:id`, asyncHandler(async (req, res) => {
    await remove(requireUser(req).uid, assertId(req.params.id));
    res.status(204).end();
  }));
}

crud("/accounts", resources.listAccounts, async (userId, body) => resources.createAccount(userId, body), resources.updateAccount, resources.deleteAccount);
crud("/budgets", resources.listBudgets, async (userId, body) => resources.createBudget(userId, body), resources.updateBudget, resources.deleteBudget);
crud("/savings-goals", resources.listGoals, async (userId, body) => resources.createGoal(userId, body), resources.updateGoal, resources.deleteGoal);
crud("/income-sources", resources.listIncome, async (userId, body) => resources.createIncome(userId, body), resources.updateIncome, resources.deleteIncome);
crud("/investments", resources.listInvestments, async (userId, body) => resources.createInvestment(userId, body), resources.updateInvestment, resources.deleteInvestment);
crud("/recurring-payments", resources.listRecurring, async (userId, body) => resources.createRecurring(userId, body), resources.updateRecurring, resources.deleteRecurring);
crud("/loans", loans.listLoans, async (userId, body) => loans.createLoan(userId, body), async (userId, id, body) => loans.updateLoan(userId, id, body), loans.deleteLoan);

router.get("/dashboard/snapshot", asyncHandler(async (req, res) => {
  res.json(await dashboardSnapshot(requireUser(req).uid));
}));

router.get("/family", asyncHandler(async (req, res) => res.json(await family.listFamilies(requireUser(req).uid))));
router.get("/family/:id", asyncHandler(async (req, res) => res.json(await family.getFamily(requireUser(req).uid, assertId(req.params.id)))));
router.post("/family", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  res.status(201).json(await family.createFamily(user.uid, String(req.body?.name || ""), String(req.body?.adminName || user.name)));
}));
router.put("/family/:id", asyncHandler(async (req, res) => {
  res.json(await family.updateFamily(requireUser(req).uid, assertId(req.params.id), req.body || {}));
}));
router.delete("/family/:id", asyncHandler(async (req, res) => {
  await family.deleteFamily(requireUser(req).uid, assertId(req.params.id));
  res.status(204).end();
}));
router.post("/family/:id/members", asyncHandler(async (req, res) => {
  res.json(await family.addFamilyMember(requireUser(req).uid, assertId(req.params.id), String(req.body?.name || ""), String(req.body?.role || "Member")));
}));
router.delete("/family/:id/members/:uid", asyncHandler(async (req, res) => {
  res.json(await family.removeFamilyMember(requireUser(req).uid, assertId(req.params.id), assertId(req.params.uid, "uid")));
}));

router.get("/audit-logs", asyncHandler(async (req, res) => res.json(await audit.listAuditLogs(requireUser(req).uid))));
router.post("/audit-logs", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const logs = Array.isArray(req.body?.logs) ? req.body.logs : [req.body];
  await audit.appendAuditLogs(user.uid, user.name, logs);
  res.status(201).json({ ok: true });
}));

router.get("/user-profiles/by-email/:email", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  if (decodeURIComponent(req.params.email).toLowerCase() !== user.email.toLowerCase()) {
    res.status(404).json({ error: "Profile not found" });
    return;
  }
  const profile = await resourcesProfile(user.uid);
  res.json(profile);
}));

router.get("/user-profiles/:id", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  if (req.params.id !== user.uid) {
    res.status(404).json({ error: "Profile not found" });
    return;
  }
  res.json(await resourcesProfile(user.uid));
}));

router.put("/user-profiles/:id", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  if (req.params.id !== user.uid) {
    res.status(404).json({ error: "Profile not found" });
    return;
  }
  res.json(await updateProfile(user.uid, req.body || {}));
}));

async function resourcesProfile(userId: string) {
  const row = await db().userProfile.findUnique({ where: { id: userId } });
  if (!row) return { id: userId, name: "", email: "", role: "USER", preferences: { theme: "dark", currency: "INR", language: "en", notifications: true } };
  return row;
}

async function updateProfile(userId: string, body: Record<string, unknown>) {
  const row = await db().userProfile.update({
    where: { id: userId },
    data: {
      name: typeof body.name === "string" ? body.name : undefined,
      timezone: typeof body.timezone === "string" ? body.timezone : undefined,
      avatar: typeof body.avatar === "string" ? body.avatar : undefined,
      preferences: body.preferences && typeof body.preferences === "object" ? (body.preferences as object) : undefined,
    },
  });
  return row;
}

const mcpClients = new Map<string, { userId: string; res: import("express").Response }>();

router.get("/journal", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const limit = Math.min(Math.max(parseInt(String(req.query?.limit ?? "50"), 10), 1), 200);
  const entries = await ledger.listJournalEntries(user.uid);
  res.json({ entries: entries.slice(0, limit) });
}));

router.get("/journal/:id", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const entry = await ledger.getJournalEntry(user.uid, assertId(req.params.id));
  res.json(entry);
}));


router.get("/mcp/sse", (req, res) => {
  const user = req.user;
  if (!user) {
    res.status(401).end();
    return;
  }
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  const clientId = crypto.randomUUID();
  res.write(`event: endpoint\ndata: /api/finance/mcp/message?clientId=${clientId}\n\n`);
  const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), 30000);
  mcpClients.set(clientId, { userId: user.uid, res });
  req.on("close", () => {
    clearInterval(keepAlive);
    mcpClients.delete(clientId);
  });
});

router.post("/mcp/message", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const clientId = String(req.query.clientId || "");
  if (clientId) {
    const channel = mcpClients.get(clientId);
    if (!channel) {
      res.status(404).json({ error: "Unknown SSE channel" });
      return;
    }
    if (channel.userId !== user.uid) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
  }
  const method = req.body?.method;
  const id = req.body?.id;
  if (method === "tools/list") {
    res.json({ jsonrpc: "2.0", id, result: { tools: ["get_transactions", "get_accounts", "get_budgets", "get_savings_goals", "get_investments", "get_loans", "create_transaction", "create_budget", "create_savings_goal", "update_budget"] } });
    return;
  }
  if (method !== "tools/call") {
    res.status(400).json({ error: "Unsupported MCP method" });
    return;
  }
  const name = String(req.body?.params?.name || "");
  const args = (req.body?.params?.arguments || {}) as Record<string, unknown>;
  let result: unknown;
  switch (name) {
    case "get_transactions":
      result = await ledger.listTransactions(user.uid);
      break;
    case "get_accounts":
      result = await resources.listAccounts(user.uid);
      break;
    case "get_budgets":
      result = await resources.listBudgets(user.uid);
      break;
    case "get_savings_goals":
      result = await resources.listGoals(user.uid);
      break;
    case "get_investments":
      result = await resources.listInvestments(user.uid);
      break;
    case "get_loans":
      result = await loans.listLoans(user.uid);
      break;
    case "create_transaction":
      result = await ledger.createTransaction(user.uid, args);
      break;
    case "create_budget":
      result = await resources.createBudget(user.uid, args);
      break;
    case "create_savings_goal":
      result = await resources.createGoal(user.uid, args);
      break;
    case "update_budget": {
      const { spent: _spent, ...safeArgs } = args;
      result = await resources.updateBudget(user.uid, assertId(String(args.id || "")), safeArgs);
      break;
    }
    default:
      res.status(400).json({ error: "Unknown tool" });
      return;
  }
  res.json({ jsonrpc: "2.0", id, result });
}));

// Vault routes - owner-scoped secret storage
router.get("/vault/secrets", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const entries = await vaultList(user.uid);
  res.json({ entries });
}));

router.post("/vault/secrets", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    purpose: z.string().min(1).max(64),
    plaintext: z.string().min(1),
  }).parse(req.body);
  const result = await vaultSeal(user.uid, body.purpose, body.plaintext);
  res.status(201).json(result);
}));

router.delete("/vault/secrets/:id", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  await vaultDelete(user.uid, assertId(req.params.id));
  res.status(204).end();
}));

export const financeRouter = router;
