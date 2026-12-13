import React, { useState } from "react";
import { phase4Service } from "../services/phase4Service";

export function SubscriptionsModulePanel() {
  const [tab, setTab] = useState<"subscriptions" | "trials" | "mandates">("subscriptions");
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const [merchant, setMerchant] = useState("Netflix");
  const [amount, setAmount] = useState("499.0000");
  const [category, setCategory] = useState<"GENERAL" | "INSURANCE" | "MUTUAL_FUND" | "CARD">("GENERAL");

  async function handleCreateMandate(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await phase4Service.createMandate({
        merchant,
        category,
        maxAmount: amount,
      }) as { flag: string };
      setStatusMsg(`Mandate saved: ${res.flag}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save mandate");
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
      <div className="flex gap-2">
        {(["subscriptions", "trials", "mandates"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
              tab === t ? "bg-indigo-600 text-white" : "bg-slate-100 dark:bg-slate-800"
            }`}
          >
            {t.toUpperCase()}
          </button>
        ))}
      </div>

      {statusMsg && <div className="text-sm text-emerald-600">{statusMsg}</div>}
      {errorMsg && <div className="text-sm text-rose-600">{errorMsg}</div>}

      {tab === "mandates" && (
        <form onSubmit={handleCreateMandate} className="space-y-3">
          <input
            value={merchant}
            onChange={(e) => setMerchant(e.target.value)}
            placeholder="Merchant"
            className="w-full rounded-lg border px-3 py-2 text-sm"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as typeof category)}
            className="w-full rounded-lg border px-3 py-2 text-sm"
          >
            <option value="GENERAL">GENERAL (15,000 INR limit)</option>
            <option value="INSURANCE">INSURANCE (100,000 INR limit)</option>
            <option value="MUTUAL_FUND">MUTUAL_FUND (100,000 INR limit)</option>
            <option value="CARD">CARD (100,000 INR limit)</option>
          </select>
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Max Amount (scale 4)"
            className="w-full rounded-lg border px-3 py-2 text-sm"
          />
          <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm">
            Save Mandate
          </button>
        </form>
      )}

      {tab !== "mandates" && (
        <div className="text-sm text-slate-500">
          Module F {tab} workflow is wired to `/api/finance/{tab}`.
        </div>
      )}
    </div>
  );
}
