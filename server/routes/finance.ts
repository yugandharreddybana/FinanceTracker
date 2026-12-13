import { Router } from "express";
import rateLimit from "express-rate-limit";
import crypto from "node:crypto";
import { z } from "zod";
import { asyncHandler, assertId, HttpError, requireUser } from "../lib/http.js";
import { authMiddleware } from "../middleware/auth.js";
import * as ledger from "../services/ledger.js";
import * as statementImport from "../services/statementImport.js";
import * as payslip from "../services/payslip.js";
import * as splits from "../services/splits.js";
import * as transfers from "../services/transfers.js";
import * as snapshots from "../services/snapshots.js";
import * as cards from "../services/cards.js";
import * as subscriptions from "../services/subscriptions.js";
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
import {
  hitlCreate as hitlCreateService,
  hitlList as hitlListService,
  hitlGet as hitlGetService,
  hitlApprove as hitlApproveService,
  hitlEdit as hitlEditService,
  hitlReject as hitlRejectService,
  hitlGetAiModels as hitlGetAiModelsService,
} from "../services/hitl.js";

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

// HITL routes - owner-scoped human-in-the-loop proposals
router.get("/hitl", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const entries = await hitlListService(user.uid, status);
  res.json({ entries });
}));

router.get("/hitl/:id", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const entry = await hitlGetService(user.uid, assertId(req.params.id));
  res.json(entry);
}));

router.post("/hitl", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    checkpoint: z.string(),
    riskTier: z.coerce.number().int().min(0).max(2),
    title: z.string().min(1).max(200),
    proposalJson: z.record(z.any()),
    citedCalcIds: z.array(z.string()).optional(),
    citedRecordIds: z.array(z.string()).optional(),
  }).parse(req.body);
  const result = await hitlCreateService(user.uid, {
    checkpoint: body.checkpoint,
    riskTier: body.riskTier,
    title: body.title,
    proposalJson: body.proposalJson,
    citedCalcIds: body.citedCalcIds,
    citedRecordIds: body.citedRecordIds,
  });
  res.status(201).json(result);
}));

router.post("/hitl/:id/approve", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const result = await hitlApproveService(user.uid, assertId(req.params.id));
  res.json(result);
}));

router.post("/hitl/:id/edit", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    proposalJson: z.record(z.any()),
  }).parse(req.body);
  const result = await hitlEditService(user.uid, assertId(req.params.id), { proposalJson: body.proposalJson });
  res.json(result);
}));

router.post("/hitl/:id/reject", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    reason: z.string().max(500).optional(),
  }).parse(req.body);
  const result = await hitlRejectService(user.uid, assertId(req.params.id), { reason: body.reason });
  res.json(result);
}));

// AI model registry
router.get("/hitl/ai/models", asyncHandler(async (_req, res) => {
  const models = await hitlGetAiModelsService();
  res.json({ models });
}));

router.get("/imports", asyncHandler(async (req, res) => {
  res.json(await statementImport.listStatementImports(requireUser(req).uid));
}));

router.post("/imports/csv", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    accountId: z.string().min(1).max(255),
    filename: z.string().min(1).max(255),
    csvText: z.string().min(1).max(1_000_000),
    openingBalance: z.string().optional(),
    closingBalance: z.string().optional(),
  }).parse(req.body);
  const result = await statementImport.importStatementCsv(user.uid, body);
  res.status(result.status === "NEEDS_REVIEW" ? 202 : 201).json(result);
}));

router.get("/payslips", asyncHandler(async (req, res) => {
  res.json(await payslip.listPayslips(requireUser(req).uid));
}));

router.post("/payslips", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const lineSchema = z.object({
    label: z.string().min(1).max(120),
    amount: z.string().min(1),
  });
  const body = z.object({
    accountId: z.string().min(1).max(255),
    payDate: z.string().min(1),
    employer: z.string().max(160).optional(),
    currency: z.string().max(10).optional(),
    gross: z.string().min(1),
    net: z.string().min(1),
    earnings: z.array(lineSchema).min(1),
    deductions: z.array(lineSchema),
  }).parse(req.body);
  res.status(201).json(await payslip.postPayslip(user.uid, body));
}));

router.get("/splits", asyncHandler(async (req, res) => {
  res.json(await splits.listSplits(requireUser(req).uid));
}));

router.post("/splits", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    accountId: z.string().min(1).max(255),
    merchant: z.string().min(1).max(160),
    category: z.string().max(80).optional(),
    counterparty: z.string().min(1).max(120),
    transactionDate: z.string().min(1),
    currency: z.string().max(10).optional(),
    totalAmount: z.string().min(1),
    payerShare: z.string().min(1),
    receivableAmount: z.string().min(1),
  }).parse(req.body);
  res.status(201).json(await splits.createSplitExpense(user.uid, body));
}));

router.post("/splits/:id/settle", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    accountId: z.string().min(1).max(255),
    amount: z.string().min(1),
    transactionDate: z.string().min(1),
    currency: z.string().max(10).optional(),
  }).parse(req.body);
  res.status(201).json(await splits.settleSplitReceivable(user.uid, assertId(req.params.id), body));
}));

router.get("/transfers", asyncHandler(async (req, res) => {
  res.json(await transfers.listTransfers(requireUser(req).uid));
}));

router.post("/transfers", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    kind: z.enum(["TRANSFER", "ATM"]),
    sourceAccountId: z.string().min(1).max(255),
    destinationAccountId: z.string().max(255).optional(),
    amount: z.string().min(1),
    fee: z.string().optional(),
    transactionDate: z.string().min(1),
    currency: z.string().max(10).optional(),
    memo: z.string().max(200).optional(),
  }).parse(req.body);
  res.status(201).json(await transfers.postTransfer(user.uid, body));
}));

router.get("/snapshots", asyncHandler(async (req, res) => {
  res.json(await snapshots.listCurrentSnapshots(requireUser(req).uid));
}));

router.post("/snapshots/recompute", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    snapshotDate: z.string().min(1),
    assetsTotal: z.string().min(1),
    liabilitiesTotal: z.string().min(1),
    currency: z.string().max(10).optional(),
  }).parse(req.body);
  res.status(201).json(await snapshots.writeSnapshot(user.uid, {
    snapshotDate: new Date(body.snapshotDate),
    assetsTotal: body.assetsTotal,
    liabilitiesTotal: body.liabilitiesTotal,
    currency: body.currency,
  }));
}));

router.get("/cards", asyncHandler(async (req, res) => {
  res.json(await cards.listCards(requireUser(req).uid));
}));

router.post("/cards", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    name: z.string().min(1).max(160),
    issuer: z.string().min(1).max(120),
    last4: z.string().regex(/^\d{4}$/),
    creditLimit: z.string().min(1),
    currentBalance: z.string().optional(),
    currency: z.string().max(10).optional(),
    billingDay: z.number().int().min(1).max(31).optional(),
    dueDay: z.number().int().min(1).max(31).optional(),
  }).parse(req.body);
  res.status(201).json(await cards.createCard(user.uid, body));
}));

router.patch("/cards/:id", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    name: z.string().min(1).max(160).optional(),
    creditLimit: z.string().optional(),
    billingDay: z.number().int().min(1).max(31).optional(),
    dueDay: z.number().int().min(1).max(31).optional(),
  }).parse(req.body);
  res.json(await cards.updateCard(user.uid, assertId(req.params.id), body));
}));

router.post("/cards/migrate", asyncHandler(async (req, res) => {
  const count = await cards.migrateCreditBankAccountsToCards(requireUser(req).uid);
  res.json({ ok: true, migrated: count });
}));

router.get("/cards/:id/cycles", asyncHandler(async (req, res) => {
  res.json(await cards.listCardCycles(requireUser(req).uid, assertId(req.params.id)));
}));

router.post("/cards/:id/cycles", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    statementDate: z.string().min(1),
    dueDate: z.string().min(1),
    mad: z.string().min(1),
    tad: z.string().min(1),
  }).parse(req.body);
  res.status(201).json(await cards.createCardCycle(user.uid, assertId(req.params.id), body));
}));

router.get("/cards/:id/settlements", asyncHandler(async (req, res) => {
  res.json(await cards.listCardSettlements(requireUser(req).uid, assertId(req.params.id)));
}));

router.post("/cards/:id/settle", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    sourceAccountId: z.string().min(1).max(255),
    amount: z.string().min(1),
    transactionDate: z.string().min(1),
  }).parse(req.body);
  res.status(201).json(await cards.settleCard(user.uid, assertId(req.params.id), body));
}));

router.get("/cards/:id/refunds", asyncHandler(async (req, res) => {
  res.json(await cards.listCardRefunds(requireUser(req).uid, assertId(req.params.id)));
}));

router.post("/cards/:id/refunds", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    originalEntryId: z.string().min(1).max(255),
    scenario: z.enum(["MERCHANT_REVERSAL", "ISSUER_CHARGEBACK", "PARTIAL"]),
    amount: z.string().min(1),
    originalAmount: z.string().min(1),
    transactionDate: z.string().min(1),
  }).parse(req.body);
  res.status(201).json(await cards.createCardRefund(user.uid, assertId(req.params.id), body));
}));

router.get("/cards/:id/emis", asyncHandler(async (req, res) => {
  res.json(await cards.listCardEmis(requireUser(req).uid, assertId(req.params.id)));
}));

router.post("/cards/:id/emis", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    principal: z.string().min(1),
    interestRate: z.string().min(1),
    tenureMonths: z.number().int().min(1).max(120),
    isNoCost: z.boolean().optional(),
    subsidyAmount: z.string().optional(),
    transactionDate: z.string().min(1),
  }).parse(req.body);
  res.status(201).json(await cards.createCardEmi(user.uid, assertId(req.params.id), body));
}));

router.post("/cards/:id/rewards", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    amount: z.string().min(1),
    transactionDate: z.string().min(1),
  }).parse(req.body);
  res.status(201).json(await cards.redeemCardRewards(user.uid, assertId(req.params.id), body));
}));

router.post("/cards/:id/fees", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    amount: z.string().min(1),
    transactionDate: z.string().min(1),
  }).parse(req.body);
  res.status(201).json(await cards.postCardAnnualFee(user.uid, assertId(req.params.id), body));
}));

router.get("/cards/:id/addons", asyncHandler(async (req, res) => {
  res.json(await cards.listCardAddons(requireUser(req).uid, assertId(req.params.id)));
}));

router.post("/cards/:id/addons", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    holderName: z.string().min(1).max(160),
    last4: z.string().regex(/^\d{4}$/),
    subLimit: z.string().optional(),
  }).parse(req.body);
  res.status(201).json(await cards.createCardAddon(user.uid, assertId(req.params.id), body));
}));

router.patch("/cards/:id/cycles/:cycleId", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    mad: z.string().optional(),
    tad: z.string().optional(),
    dueDate: z.string().optional(),
  }).parse(req.body);
  res.json(await cards.editCardCycle(user.uid, assertId(req.params.id), assertId(req.params.cycleId), body));
}));

router.get("/subscriptions", asyncHandler(async (req, res) => {
  res.json(await subscriptions.listSubscriptions(requireUser(req).uid));
}));

router.post("/subscriptions", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    name: z.string().min(1).max(160),
    merchant: z.string().min(1).max(160),
    amount: z.string().min(1),
    currency: z.string().max(10).optional(),
    cadence: z.string().max(24).optional(),
    nextBillingDate: z.string().min(1),
  }).parse(req.body);
  res.status(201).json(await subscriptions.createSubscription(user.uid, body));
}));

router.patch("/subscriptions/:id", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    status: z.string().max(24).optional(),
    amount: z.string().optional(),
    nextBillingDate: z.string().optional(),
  }).parse(req.body);
  res.json(await subscriptions.updateSubscription(user.uid, assertId(req.params.id), body));
}));

router.post("/subscriptions/migrate", asyncHandler(async (req, res) => {
  const migrated = await subscriptions.migrateRecurringToSubscriptions(requireUser(req).uid);
  res.json({ ok: true, migrated });
}));

router.post("/subscriptions/:id/fx-charge", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    accountId: z.string().min(1).max(255),
    fxAmount: z.string().min(1),
    fxRate: z.string().min(1),
    markupRate: z.string().optional(),
    chargeDate: z.string().min(1),
  }).parse(req.body);
  res.status(201).json(await subscriptions.postFxSubscriptionCharge(user.uid, assertId(req.params.id), body));
}));

router.post("/subscriptions/:id/cancel", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    totalPaid: z.string().min(1),
    remainingDays: z.number().int().min(0),
    totalDays: z.number().int().min(1),
  }).parse(req.body);
  res.json(await subscriptions.cancelSubscriptionMidCycle(user.uid, assertId(req.params.id), body));
}));

router.post("/subscriptions/match-charges", asyncHandler(async (req, res) => {
  res.json(await subscriptions.matchSubscriptionCharges(requireUser(req).uid));
}));

router.get("/subscriptions/:id/charges", asyncHandler(async (req, res) => {
  res.json(await subscriptions.listSubscriptionCharges(requireUser(req).uid, assertId(req.params.id)));
}));

router.post("/upi/reverse", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    accountId: z.string().min(1).max(255),
    originalEntryId: z.string().min(1).max(255),
    amount: z.string().min(1),
    transactionDate: z.string().min(1),
    currency: z.string().max(10).optional(),
  }).parse(req.body);
  res.status(201).json(await subscriptions.postUpiAutoReversal(user.uid, body));
}));

router.post("/upi/refund", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    accountId: z.string().min(1).max(255),
    originalEntryId: z.string().min(1).max(255),
    amount: z.string().min(1),
    transactionDate: z.string().min(1),
    currency: z.string().max(10).optional(),
  }).parse(req.body);
  res.status(201).json(await subscriptions.postUpiMerchantRefund(user.uid, body));
}));

router.get("/trials", asyncHandler(async (req, res) => {
  res.json(await subscriptions.listFreeTrials(requireUser(req).uid));
}));

router.post("/trials", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    serviceName: z.string().min(1).max(160),
    trialEndsAt: z.string().min(1),
    postTrialAmt: z.string().min(1),
    currency: z.string().max(10).optional(),
  }).parse(req.body);
  res.status(201).json(await subscriptions.createFreeTrial(user.uid, body));
}));

router.get("/mandates", asyncHandler(async (req, res) => {
  res.json(await subscriptions.listEMandates(requireUser(req).uid));
}));

router.post("/mandates", asyncHandler(async (req, res) => {
  const user = requireUser(req);
  const body = z.object({
    merchant: z.string().min(1).max(160),
    category: z.enum(["GENERAL", "INSURANCE", "MUTUAL_FUND", "CARD"]),
    maxAmount: z.string().min(1),
    currency: z.string().max(10).optional(),
  }).parse(req.body);
  res.status(201).json(await subscriptions.createEMandate(user.uid, body));
}));

export const financeRouter = router;
