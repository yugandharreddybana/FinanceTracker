import React, { useState } from "react";
import { apiFetch } from "../services/api";

export function EnterpriseModulesPanel() {
  const [section, setSection] = useState<"cards" | "investments" | "insurance" | "planning" | "calibration">("cards");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  async function runQuickCheck(path: string, body?: unknown) {
    setError("");
    setOutput("");
    try {
      const res = await apiFetch(path, body ? { method: "POST", body: JSON.stringify(body) } : undefined);
      setOutput(JSON.stringify(res, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
      <div className="flex flex-wrap gap-2">
        {(["cards", "investments", "insurance", "planning", "calibration"] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSection(s)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
              section === s ? "bg-indigo-600 text-white" : "bg-slate-100 dark:bg-slate-800"
            }`}
          >
            {s.toUpperCase()}
          </button>
        ))}
      </div>

      {section === "cards" && (
        <button type="button" onClick={() => runQuickCheck("/api/finance/cards")} className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm">
          Load Credit Cards (Phase 3)
        </button>
      )}
      {section === "investments" && (
        <button type="button" onClick={() => runQuickCheck("/api/investment/lots")} className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm">
          Load Tax Lots (Phase 5)
        </button>
      )}
      {section === "insurance" && (
        <button type="button" onClick={() => runQuickCheck("/api/finance/policies")} className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm">
          Load Policies (Phase 7)
        </button>
      )}
      {section === "planning" && (
        <button
          type="button"
          onClick={() =>
            runQuickCheck("/api/finance/planning/tax-fy2627", {
              regime: "OLD",
              salaryAndIntradayIncome: "1500000.0000",
              stcgEquity: "100000.0000",
              ltcgEquity: "225000.0000",
              section80D: "25000.0000",
            })
          }
          className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm"
        >
          Compute FY 2026-27 Tax (Phase 8)
        </button>
      )}
      {section === "calibration" && (
        <button
          type="button"
          onClick={() =>
            runQuickCheck("/api/finance/analytics/health-score", {
              savingsRatePct: "25",
              debtToIncomePct: "15",
              emergencyMonths: "8",
            })
          }
          className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm"
        >
          Compute Health Score (Phase 10/11)
        </button>
      )}

      {error && <div className="text-sm text-rose-600">{error}</div>}
      {output && <pre className="text-xs bg-slate-950 text-emerald-400 p-3 rounded-lg overflow-x-auto">{output}</pre>}
    </div>
  );
}
