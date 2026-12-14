import React, { useState } from "react";
import { apiFetch } from "../services/api";
import type { TradePlanCreateResponse } from "../types";

export function TradingModulePanel() {
  const [symbol, setSymbol] = useState("RELIANCE");
  const [product, setProduct] = useState<"MIS" | "CNC">("MIS");
  const [entryPrice, setEntryPrice] = useState("2900.0000");
  const [score, setScore] = useState("82");
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await apiFetch<TradePlanCreateResponse>("/api/finance/trades", {
        method: "POST",
        body: JSON.stringify({
          symbol,
          product,
          entryPrice,
          target1: "2930.0000",
          target2: "2960.0000",
          target3: "3000.0000",
          stopLoss: "2870.0000",
          score: Number(score),
          capital: "50000.0000",
        }),
      });
      setStatusMsg(`Trade plan created in ${res.plan.status} mode (charges: ${res.charges.total})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create trade plan");
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
      <h3 className="text-sm font-semibold">Module C — Trade Plan (Shadow Default, Score &ge; 78)</h3>
      {statusMsg && <div className="text-sm text-emerald-600">{statusMsg}</div>}
      {errorMsg && <div className="text-sm text-rose-600">{errorMsg}</div>}
      <form onSubmit={handleSubmit} className="space-y-3">
        <input value={symbol} onChange={(e) => setSymbol(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm" />
        <select value={product} onChange={(e) => setProduct(e.target.value as "MIS" | "CNC")} className="w-full rounded-lg border px-3 py-2 text-sm">
          <option value="MIS">MIS (Auto Square-off 15:05 IST)</option>
          <option value="CNC">CNC (DP Charge Guardrail)</option>
        </select>
        <input value={entryPrice} onChange={(e) => setEntryPrice(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm" />
        <input value={score} onChange={(e) => setScore(e.target.value)} type="number" className="w-full rounded-lg border px-3 py-2 text-sm" />
        <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm">Create Shadow Plan</button>
      </form>
    </div>
  );
}
