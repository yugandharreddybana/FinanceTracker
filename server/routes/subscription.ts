import { Router } from "express";
import { asyncHandler, HttpError, requireUser } from "../lib/http.js";
import { authMiddleware } from "../middleware/auth.js";
import { consumeAiCredit, subscriptionSummary, syncSubscription } from "../services/subscription.js";
import { normalizeTier, type PlanTier } from "../services/plans.js";

const router = Router();

router.get("/me", authMiddleware, asyncHandler(async (req, res) => {
  res.json(await subscriptionSummary(requireUser(req).uid));
}));

router.post("/consume-ai", authMiddleware, asyncHandler(async (req, res) => {
  const user = requireUser(req);
  await consumeAiCredit(user.uid);
  res.json((await subscriptionSummary(user.uid)).ai);
}));

router.put("/sync", asyncHandler(async (req, res) => {
  const secret = process.env.SUBSCRIPTION_SYNC_SECRET;
  if (!secret || req.get("x-subscription-sync-secret") !== secret) throw new HttpError(403, "Forbidden");
  const userId = String(req.body?.userId || "");
  if (!userId) throw new HttpError(400, "userId is required");
  const tier = normalizeTier(String(req.body?.planTier || "FREE"));
  await syncSubscription({
    userId,
    planTier: tier as PlanTier,
    stripeCustomerId: req.body?.stripeCustomerId,
    stripeSubscriptionId: req.body?.stripeSubscriptionId,
    subscriptionStatus: req.body?.subscriptionStatus,
    currentPeriodEnd: req.body?.currentPeriodEnd,
    billingCurrency: req.body?.billingCurrency,
  });
  res.json({ ok: true });
}));

export const subscriptionRouter = router;
