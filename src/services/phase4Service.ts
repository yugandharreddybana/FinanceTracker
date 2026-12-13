import { apiFetch } from "./api";

export const phase4Service = {
  listSubscriptions: () => apiFetch("/api/finance/subscriptions"),
  createSubscription: (payload: {
    name: string;
    merchant: string;
    amount: string;
    currency?: string;
    cadence?: string;
    nextBillingDate: string;
  }) =>
    apiFetch("/api/finance/subscriptions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  matchCharges: () =>
    apiFetch("/api/finance/subscriptions/match-charges", { method: "POST" }),

  listTrials: () => apiFetch("/api/finance/trials"),
  createTrial: (payload: {
    serviceName: string;
    trialEndsAt: string;
    postTrialAmt: string;
    currency?: string;
  }) =>
    apiFetch("/api/finance/trials", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listMandates: () => apiFetch("/api/finance/mandates"),
  createMandate: (payload: {
    merchant: string;
    category: "GENERAL" | "INSURANCE" | "MUTUAL_FUND" | "CARD";
    maxAmount: string;
    currency?: string;
  }) =>
    apiFetch("/api/finance/mandates", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
