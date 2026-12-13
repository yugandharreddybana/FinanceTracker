import { apiFetch } from "./api";

export const phase2Service = {
  listImports: () => apiFetch("/api/finance/imports"),
  importCsv: (payload: {
    accountId: string;
    filename: string;
    csvText: string;
    openingBalance?: string;
    closingBalance?: string;
  }) =>
    apiFetch("/api/finance/imports/csv", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listPayslips: () => apiFetch("/api/finance/payslips"),
  postPayslip: (payload: {
    accountId: string;
    payDate: string;
    employer?: string;
    currency?: string;
    gross: string;
    net: string;
    earnings: Array<{ label: string; amount: string }>;
    deductions: Array<{ label: string; amount: string }>;
  }) =>
    apiFetch("/api/finance/payslips", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listSplits: () => apiFetch("/api/finance/splits"),
  createSplit: (payload: {
    accountId: string;
    merchant: string;
    category?: string;
    counterparty: string;
    transactionDate: string;
    currency?: string;
    totalAmount: string;
    payerShare: string;
    receivableAmount: string;
  }) =>
    apiFetch("/api/finance/splits", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  settleSplit: (
    id: string,
    payload: { accountId: string; amount: string; transactionDate: string; currency?: string },
  ) =>
    apiFetch(`/api/finance/splits/${encodeURIComponent(id)}/settle`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listTransfers: () => apiFetch("/api/finance/transfers"),
  postTransfer: (payload: {
    kind: "TRANSFER" | "ATM";
    sourceAccountId: string;
    destinationAccountId?: string;
    amount: string;
    fee?: string;
    transactionDate: string;
    currency?: string;
    memo?: string;
  }) =>
    apiFetch("/api/finance/transfers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listSnapshots: () => apiFetch("/api/finance/snapshots"),
  recomputeSnapshot: (payload: {
    snapshotDate: string;
    assetsTotal: string;
    liabilitiesTotal: string;
    currency?: string;
  }) =>
    apiFetch("/api/finance/snapshots/recompute", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
