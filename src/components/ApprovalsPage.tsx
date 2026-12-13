import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'motion/react';
import { ClipboardCheck, X } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { hitlApi } from '../services/hitl';
import { cn } from '../lib/utils';

interface HitlActionItem {
  id: string;
  userId: string;
  checkpoint: string;
  riskTier: number;
  status: string;
  title: string;
  createdAt: string;
  decidedAt?: string;
}

const RISK_LABELS: Record<number, { label: string; color: string; bg: string }> = {
  0: { label: 'Read-only', color: 'text-slate-400', bg: 'bg-slate-500/10' },
  1: { label: 'Tier 1', color: 'text-amber-400', bg: 'bg-amber-500/10' },
  2: { label: 'Tier 2', color: 'text-rose-400', bg: 'bg-rose-500/10' },
};

const STATUS_LABELS: Record<string, { label: string; color: string; bg: string }> = {
  PENDING: { label: 'Pending', color: 'text-amber-400', bg: 'bg-amber-500/10' },
  APPROVED: { label: 'Approved', color: 'text-emerald-400', bg: 'bg-emerald-500/10' },
  EDITED_APPROVED: { label: 'Edited Approved', color: 'text-violet-400', bg: 'bg-violet-500/10' },
  REJECTED: { label: 'Rejected', color: 'text-rose-400', bg: 'bg-rose-500/10' },
  EXPIRED: { label: 'Expired', color: 'text-slate-400', bg: 'bg-slate-500/10' },
};

export const ApprovalsPage: React.FC = () => {
  const [actions, setActions] = useState<HitlActionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('PENDING');
  const [editingAction, setEditingAction] = useState<HitlActionItem | null>(null);
  const [editProposal, setEditProposal] = useState<Record<string, unknown>>({});
  const [editError, setEditError] = useState<string | null>(null);

  const fetchActions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await hitlApi.listHitlActions(filterStatus === 'ALL' ? undefined : filterStatus);
      setActions(data.entries);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load approvals');
    } finally {
      setLoading(false);
    }
  }, [filterStatus]);

  useEffect(() => {
    fetchActions();
  }, [filterStatus, fetchActions]);

  const handleApprove = async (id: string) => {
    try {
      await hitlApi.approveHitlAction(id);
      setEditingAction(null);
      await fetchActions();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to approve action');
    }
  };

  const handleEdit = async (id: string, proposalJson: Record<string, unknown>) => {
    try {
      await hitlApi.editHitlAction(id, { proposalJson });
      setEditingAction(null);
      setEditProposal({});
      await fetchActions();
    } catch (e) {
      setEditError(e instanceof Error ? e.message : 'Failed to edit action');
    }
  };

  const handleReject = async (id: string, reason: string) => {
    try {
      await hitlApi.rejectHitlAction(id, { reason: reason || undefined });
      setEditingAction(null);
      await fetchActions();
    } catch (e) {
      setEditError(e instanceof Error ? e.message : 'Failed to reject action');
    }
  };

  const renderRiskBadge = (riskTier: number) => {
    const info = RISK_LABELS[riskTier as keyof typeof RISK_LABELS] || RISK_LABELS[0];
    return (
      <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold', info.color, info.bg)}>
        {info.label}
      </span>
    );
  };

  const renderStatusBadge = (status: string) => {
    const info = STATUS_LABELS[status as keyof typeof STATUS_LABELS] || STATUS_LABELS.PENDING;
    return (
      <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold', info.color, info.bg)}>
        {info.label}
      </span>
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 rounded-full border-4 border-emerald-400/30 border-t-emerald-400 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-slate-900">Approvals</h1>
          <p className="text-slate-600 mt-1">
            Nothing is applied to your accounts until you approve it.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {(['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'EDITED_APPROVED', 'ALL'] as const).map((status) => (
            <button
              key={status}
              onClick={() => setFilterStatus(status)}
              className={cn(
                'px-3 py-1 rounded-md text-xs font-medium transition-colors',
                filterStatus === status
                  ? 'bg-emerald-500 text-white'
                  : 'bg-slate-100 text-slate-500 hover:bg-slate-200',
              )}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          className="rounded-lg bg-rose-50 border border-rose-200 p-4 text-sm text-rose-600 font-medium"
        >
          {error}
        </motion.div>
      )}

      {actions.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mb-4">
            <ClipboardCheck className="h-6 w-6 text-slate-400" />
          </div>
          <h3 className="text-lg font-semibold text-slate-900">No approvals</h3>
          <p className="text-slate-500 mt-2">
            Proposals from imports and the assistant will wait here.
          </p>
        </div>
      ) : (
        actions.map((action) => (
          <motion.div
            key={action.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className={cn(
              'rounded-xl border p-4 transition-colors hover:bg-slate-50/50',
              action.status === 'PENDING' ? 'border-amber-200 bg-amber-50/50' : 'border-slate-200 bg-white',
            )}
          >
            <div className="flex justify-between items-start gap-4">
              <div className="flex-1">
                <div className="flex items-center gap-3 mb-2">
                  <span className={cn('text-sm font-bold tracking-tight', action.status === 'PENDING' ? 'text-slate-900' : 'text-slate-600')}>
                    {action.title}
                  </span>
                  <span className={cn('ml-auto text-xs font-bold', action.status === 'PENDING' ? 'text-slate-500' : 'text-slate-400')}>
                    {new Date(action.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <div className="flex items-center gap-2 mb-3">
                  {renderRiskBadge(action.riskTier)}
                  {renderStatusBadge(action.status)}
                </div>
                <div className="mb-4">
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Proposal</h4>
                  <div className="bg-slate-950 p-3 rounded-lg text-xs font-mono overflow-x-auto">
                    <pre className="text-emerald-400/70">{JSON.stringify({}, null, 2)}</pre>
                  </div>
                </div>
              </div>
              <div className="flex items-end gap-2">
                {action.status === 'PENDING' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleApprove(action.id)}
                      className="px-4 py-2 rounded-lg bg-emerald-500 text-white text-sm font-semibold hover:bg-emerald-600 disabled:opacity-50"
                      data-testid={`approve-${action.id}`}
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => setEditingAction(action)}
                      className="px-4 py-2 rounded-lg bg-blue-500 text-white text-sm font-semibold hover:bg-blue-600 disabled:opacity-50"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => setEditingAction(action)}
                      className="px-4 py-2 rounded-lg bg-rose-500 text-white text-sm font-semibold hover:bg-rose-600 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </>
                )}
                {action.status !== 'PENDING' && (
                  <button
                    className="px-4 py-2 rounded-lg bg-slate-200 text-slate-600 text-sm font-semibold disabled"
                  >
                    {action.status}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        ))
      )}
      {editingAction && (
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.9 }}
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            onClick={() => setEditingAction(null)}
            className="absolute inset-0 bg-black/20"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl p-6"
          >
            <div className="flex justify-between items-center mb-6">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Edit Proposal</h3>
                <p className="text-sm text-slate-500">{editingAction.title}</p>
              </div>
              <button
                onClick={() => setEditingAction(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mb-6">
              <label className="text-xs font-bold text-slate-400 uppercase mb-2">Proposal JSON</label>
              <textarea
                value={JSON.stringify(editProposal, null, 2)}
                onChange={(e) => {
                  try {
                    setEditProposal(JSON.parse(e.target.value));
                    setEditError(null);
                  } catch {
                    setEditError('Invalid JSON');
                  }
                }}
                className="w-full h-48 rounded-lg border border-slate-200 p-3 font-mono text-xs focus:ring-2 focus:ring-emerald-400 outline-none"
                spellCheck="false"
              />
              {editError && (
                <p className="mt-2 text-xs text-rose-500">{editError}</p>
              )}
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditingAction(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleApprove(editingAction!.id)}
                className="px-4 py-2 rounded-lg bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-50"
              >
                Save & Approve
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </div>
  );
};

export default ApprovalsPage;
