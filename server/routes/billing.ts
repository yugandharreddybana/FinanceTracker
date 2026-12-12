import { Router } from "express";
import Stripe from "stripe";
import { asyncHandler, HttpError, requireUser } from "../lib/http.js";
import { authMiddleware } from "../middleware/auth.js";
import { subscriptionSummary, syncSubscription } from "../services/subscription.js";
import type { PlanTier } from "../services/plans.js";

const router = Router();

function stripeClient(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.startsWith("sk_test_...") || key.startsWith("your")) return null;
  return new Stripe(key);
}

function priceIdFor(tier: "PRO" | "ENTERPRISE", currency: "EUR" | "INR"): string | null {
  const map: Record<string, string | undefined> = {
    "PRO:EUR": process.env.STRIPE_PRICE_PRO_EUR || process.env.STRIPE_PRICE_PRO,
    "PRO:INR": process.env.STRIPE_PRICE_PRO_INR,
    "ENTERPRISE:EUR": process.env.STRIPE_PRICE_ENTERPRISE_EUR || process.env.STRIPE_PRICE_ENTERPRISE,
    "ENTERPRISE:INR": process.env.STRIPE_PRICE_ENTERPRISE_INR,
  };
  return map[`${tier}:${currency}`] || null;
}

export function planFromPrice(priceId: string): PlanTier {
  const pro = [process.env.STRIPE_PRICE_PRO_EUR, process.env.STRIPE_PRICE_PRO_INR, process.env.STRIPE_PRICE_PRO];
  const enterprise = [process.env.STRIPE_PRICE_ENTERPRISE_EUR, process.env.STRIPE_PRICE_ENTERPRISE_INR, process.env.STRIPE_PRICE_ENTERPRISE];
  if (pro.includes(priceId)) return "PRO";
  if (enterprise.includes(priceId)) return "ENTERPRISE";
  return "FREE";
}

router.get("/plans", (_req, res) => {
  res.json({
    tiers: [
      { id: "FREE", name: "Free", prices: { EUR: "0.0000", INR: "0.0000" } },
      { id: "PRO", name: "Pro", prices: { EUR: "49.0000", INR: "4499.0000" } },
      { id: "ENTERPRISE", name: "Enterprise", prices: { EUR: "199.0000", INR: "17999.0000" } },
    ],
    currencies: ["EUR", "INR"],
  });
});

router.post("/checkout", authMiddleware, asyncHandler(async (req, res) => {
  const stripe = stripeClient();
  const user = requireUser(req);
  const tier = String(req.body?.tier || "").toUpperCase();
  const currency = String(req.body?.currency || "EUR").toUpperCase();
  if (tier !== "PRO" && tier !== "ENTERPRISE") throw new HttpError(400, "tier must be PRO or ENTERPRISE");
  if (currency !== "EUR" && currency !== "INR") throw new HttpError(400, "currency must be EUR or INR");
  if (!stripe) throw new HttpError(503, "Billing is not configured");
  const price = priceIdFor(tier, currency);
  if (!price) throw new HttpError(503, `No Stripe price configured for ${tier} ${currency}`);
  const frontend = process.env.FRONTEND_URL || "http://localhost:3000";
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    client_reference_id: user.uid,
    customer_email: user.email,
    line_items: [{ price, quantity: 1 }],
    success_url: `${frontend}/app/settings?billing=success`,
    cancel_url: `${frontend}/app/settings?billing=cancel`,
    metadata: { userId: user.uid, tier, currency },
    subscription_data: { metadata: { userId: user.uid, tier, currency } },
  });
  res.json({ url: session.url });
}));

router.post("/portal", authMiddleware, asyncHandler(async (req, res) => {
  const stripe = stripeClient();
  const user = requireUser(req);
  if (!stripe) throw new HttpError(503, "Billing is not configured");
  const summary = await subscriptionSummary(user.uid);
  if (!summary.stripeCustomerId) throw new HttpError(400, "No Stripe customer for this account");
  const frontend = process.env.FRONTEND_URL || "http://localhost:3000";
  const portal = await stripe.billingPortal.sessions.create({
    customer: summary.stripeCustomerId,
    return_url: `${frontend}/app/settings`,
  });
  res.json({ url: portal.url });
}));

export async function handleStripeWebhook(req: import("express").Request, res: import("express").Response): Promise<void> {
  const stripe = stripeClient();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) {
    res.status(503).json({ error: "Webhook not configured" });
    return;
  }
  const signature = req.headers["stripe-signature"];
  if (typeof signature !== "string") {
    res.status(400).json({ error: "Missing stripe-signature" });
    return;
  }
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(req.body, signature, secret);
  } catch (error) {
    console.error("[billing] webhook signature failed", error);
    res.status(400).json({ error: "Invalid signature" });
    return;
  }
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const userId = session.client_reference_id || session.metadata?.userId;
    if (userId) {
      await syncSubscription({
        userId,
        planTier: (session.metadata?.tier?.toUpperCase() as PlanTier) || "PRO",
        stripeCustomerId: typeof session.customer === "string" ? session.customer : session.customer?.id,
        stripeSubscriptionId: typeof session.subscription === "string" ? session.subscription : session.subscription?.id,
        subscriptionStatus: "active",
        billingCurrency: session.metadata?.currency || null,
      });
    }
  }
  res.json({ received: true });
}

export const billingRouter = router;
