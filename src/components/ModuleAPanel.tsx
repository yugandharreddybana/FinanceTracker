import React, { useState } from "react";
import { phase2Service } from "../services/phase2Service";

export function ModuleAPanel() {
  const [tab, setTab] = useState<"import" | "payslip" | "split" | "transfer">("import");
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");

  const [csvText, setCsvText] = useState("date,merchant,amount,type\n2026-01-01,Salary,5000,INCOME");
  const [accountId, setAccountId] = useState("primary");

  async function handleCsvSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await phase2Service.importCsv({
        accountId,
        filename: "statement.csv",
        csvText,
      }) as { status: string; rowCount: number };
      setStatusMsg(`Import status: ${res.status} (${res.rowCount} rows)`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Import failed");
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
      <div className="flex gap-2">
        {(["import", "payslip", "split", "transfer"] as const).map((t) => (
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

      {tab === "import" && (
        <form onSubmit={handleCsvSubmit} className="space-y-3">
          <input
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            placeholder="Account ID"
            className="w-full rounded-lg border px-3 py-2 text-sm"
          />
          <textarea
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            rows={4}
            className="w-full rounded-lg border px-3 py-2 text-sm font-mono"
          />
          <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm">
            Import CSV
          </button>
        </form>
      )}

      {tab !== "import" && (
        <div className="text-sm text-slate-500">
          Module A {tab} workflow is wired to `/api/finance/{tab}s`.
        </div>
      )}
    </div>
  );
}
