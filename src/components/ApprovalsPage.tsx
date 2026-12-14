import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ClipboardCheck, X } from 'lucide-react';
import { useToast } from './Toast';
import { hitlApi } from '../services/hitl';
import { cn } from '../lib/utils';
import type { HitlActionDetail, HitlActionSummary, HitlCheckpoint } from '../types';

const CHECKPOINTS: HitlCheckpoint[] = [
  'DOCUMENT_INGESTION',
  'CHAT_WRITE',
  'EXPENSE_RULE',
  'TRADE_EXECUTION',
  'AI_CALIBRATION',
  'RULES_FRESHNESS',
  'PLAN_MUTATION',
  'BUILD_EXECUTION',
];

const STATUS_LABELS: Record<string, { label: string; color: string; bg: string }> = {
  PENDING: { label: 'Pending', color: 'text-amber-600', bg: 'bg-amber-500/10' },
  APPROVED: { label: 'Approved', color: 'text-emerald-600', bg: 'bg-emerald-500/10' },
  EDITED_APPROVED: { label: 'Edited Approved', color: 'text-violet-600', bg: 'bg-violet-500/10' },
  REJECTED: { label: 'Rejected', color: 'text-rose-600', bg: 'bg-rose-500/10' },
  EXPIRED: { label: 'Expired', color: 'text-slate-500', bg: 'bg-slate-500/10' },
};

const FILTERS = ['PENDING', 'APPROVED', 'REJECTED', 'EDITED_APPROVED', 'EXPIRED', 'ALL'] as const;

const SENSITIVE_KEY = /password|secret|token|plaintext/i;

function redactSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSensitive);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, child]) => [
        key,
        SENSITIVE_KEY.test(key) ? '[REDACTED]' : redactSensitive(child),
      ]),
    );
  }
  return value;
}

function containsSensitiveKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsSensitiveKey);
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).some(
      ([key, child]) => SENSITIVE_KEY.test(key) || containsSensitiveKey(child),
    );
  }
  return false;
}

function prettyJson(value: unknown): string {
  return JSON.stringify(value ?? {}, null, 2);
}

function renderRiskBadge(riskTier: number) {
  const label = riskTier === 0 ? 'Read-only' : `Tier ${riskTier}`;
  return (
    <span className={cn(
      'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold',
      riskTier === 2 ? 'text-rose-600 bg-rose-500/10' : riskTier === 1 ? 'text-amber-600 bg-amber-500/10' : 'text-slate-500 bg-slate-500/10',
    )}>
      {label}
    </span>
  );
}

function renderStatusBadge(status: string) {
  const info = STATUS_LABELS[status] ?? STATUS_LABELS.PENDING;
  return (
    <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold', info.color, info.bg)}>
      {info.label}
    </span>
  );
}

export const ApprovalsPage: React.FC = () => {
  const { toast } = useToast();
  const [actions, setActions] = useState<HitlActionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('PENDING');
  const [details, setDetails] = useState<Record<string, HitlActionDetail>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [decisionPending, setDecisionPending] = useState<string | null>(null);

  const [title, setTitle] = useState('BUILD_EXECUTION test proposal');
  const [note, setNote] = useState('');
  const [riskTier, setRiskTier] = useState('2');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [editTarget, setEditTarget] = useState<HitlActionDetail | null>(null);
  const [editText, setEditText] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [lastDiff, setLastDiff] = useState<Record<string, unknown> | null>(null);

  const [rejectTarget, setRejectTarget] = useState<HitlActionDetail | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejecting, setRejecting] = useState(false);

  const fetchActions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await hitlApi.listHitlActions(filterStatus === 'ALL' ? undefined : filterStatus);
      setActions(data.entries ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load approvals');
    } finally {
      setLoading(false);
    }
  }, [filterStatus]);

  useEffect(() => {
    fetchActions();
  }, [fetchActions]);

  const loadDetail = useCallback(async (id: string): Promise<HitlActionDetail> => {
    const detail = await hitlApi.getHitlAction(id);
    setDetails((current) => ({ ...current, [id]: detail }));
    return detail;
  }, []);

  const toggleDetails = async (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    if (!details[id]) {
      try {
        await loadDetail(id);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load proposal');
      }
    }
  };

  const refreshAfterDecision = async (id: string) => {
    setDetails((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    await fetchActions();
  };

  const handleApprove = async (id: string) => {
    setDecisionPending(id);
    setError(null);
    try {
      await hitlApi.approveHitlAction(id);
      toast('success', 'Proposal approved');
      await refreshAfterDecision(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to approve action');
    } finally {
      setDecisionPending(null);
    }
  };

  const openEdit = async (id: string) => {
    try {
      const detail = details[id] ?? await loadDetail(id);
      setEditTarget(detail);
      setEditText(prettyJson(redactSensitive(detail.proposalJson)));
      setEditError(null);
      setLastDiff(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load proposal');
    }
  };

  const openReject = async (id: string) => {
    try {
      const detail = details[id] ?? await loadDetail(id);
      setRejectTarget(detail);
      setRejectReason('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load proposal');
    }
  };

  const handleEditChange = (value: string) => {
    setEditText(value);
    try {
      const parsed = JSON.parse(value) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setEditError('Proposal must be a JSON object');
        return;
      }
      if (containsSensitiveKey(parsed)) {
        setEditError('Remove sensitive fields before saving');
        return;
      }
      setEditError(null);
    } catch {
      setEditError('That edit is not valid JSON');
    }
  };

  const submitEdit = async () => {
    if (!editTarget) return;
    let parsed: Record<string, unknown>;
    try {
      const value = JSON.parse(editText) as unknown;
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        setEditError('Proposal must be a JSON object');
        return;
      }
      if (containsSensitiveKey(value)) {
        setEditError('Remove sensitive fields before saving');
        return;
      }
      parsed = value as Record<string, unknown>;
    } catch {
      setEditError('That edit is not valid JSON');
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      const result = await hitlApi.editHitlAction(editTarget.id, { proposalJson: parsed });
      setLastDiff(result.diffJson ?? {});
      setEditTarget(null);
      toast('success', 'Proposal edited and approved');
      await refreshAfterDecision(editTarget.id);
    } catch (e) {
      setEditError(e instanceof Error ? e.message : 'Failed to edit action');
    } finally {
      setSavingEdit(false);
    }
  };

  const submitReject = async () => {
    if (!rejectTarget) return;
    setRejecting(true);
    try {
      await hitlApi.rejectHitlAction(rejectTarget.id, { reason: rejectReason || undefined });
      setRejectTarget(null);
      setRejectReason('');
      toast('success', 'Proposal rejected');
      await refreshAfterDecision(rejectTarget.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to reject action');
    } finally {
      setRejecting(false);
    }
  };

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    setCreateError(null);
    const trimmedNote = note.trim();
    if (!trimmedNote) {
      setCreateError('Add a note for the approver');
      return;
    }
    const proposalJson = { note: trimmedNote };
    if (containsSensitiveKey(proposalJson)) {
      setCreateError('Remove sensitive fields before saving');
      return;
    }
    setCreating(true);
    try {
      await hitlApi.createHitlAction({
        checkpoint: 'BUILD_EXECUTION',
        riskTier: Number(riskTier),
        title: title.trim() || 'BUILD_EXECUTION test proposal',
        proposalJson,
      });
      setNote('');
      setFilterStatus('PENDING');
      toast('success', 'Proposal queued for approval');
      await fetchActions();
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : 'Failed to create proposal');
    } finally {
      setCreating(false);
    }
  };

  const renderDetail = (id: string) => {
    const detail = details[id];
    if (!detail) {
      return (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-500">
          Loading proposal…
        </div>
      );
    }
    const cited = [...(detail.citedCalcIds ?? []), ...(detail.citedRecordIds ?? [])];
    return (
      <div className="space-y-4">
        <div>
          <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Proposal</h4>
          <pre className="bg-slate-950 p-3 rounded-lg text-xs font-mono overflow-x-auto text-emerald-300">
            {prettyJson(redactSensitive(detail.proposalJson))}
          </pre>
        </div>
        {detail.editedJson && (
          <div>
            <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Approved replacement</h4>
            <pre className="bg-slate-950 p-3 rounded-lg text-xs font-mono overflow-x-auto text-sky-300">
              {prettyJson(redactSensitive(detail.editedJson))}
            </pre>
          </div>
        )}
        {Object.keys(detail.diffJson ?? {}).length > 0 && (
          <div>
            <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Computed diff</h4>
            <pre className="bg-slate-950 p-3 rounded-lg text-xs font-mono overflow-x-auto text-violet-300">
              {prettyJson(redactSensitive(detail.diffJson))}
            </pre>
          </div>
        )}
        <div>
          <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Citations</h4>
          {cited.length === 0 ? (
            <p className="text-sm text-slate-500">No calculation cited</p>
          ) : (
            <ul className="space-y-1 text-sm text-slate-600">
              {cited.map((entry) => (
                <li key={entry} className="font-mono text-xs bg-slate-100 rounded-md px-2 py-1 inline-block mr-2">{entry}</li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Audit history</h4>
          {detail.audit.length === 0 ? (
            <p className="text-sm text-slate-500">No decisions recorded yet.</p>
          ) : (
            <ul className="space-y-2">
              {detail.audit.map((event) => (
                <li key={event.id} className="rounded-lg border border-slate-200 bg-white p-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-slate-700">{event.event}</span>
                    <span className="text-slate-400">{new Date(event.createdAt).toLocaleString()}</span>
                    <span className="font-mono text-slate-400">{event.actorId}</span>
                  </div>
                  <pre className="mt-2 bg-slate-50 p-2 rounded text-[11px] font-mono overflow-x-auto text-slate-600">
                    {prettyJson(redactSensitive(event.payload))}
                  </pre>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6" data-testid="page-approvals">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-slate-900">Approvals</h1>
          <p className="text-slate-600 mt-1">Nothing is applied to your accounts until you approve it.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setFilterStatus(status)}
              data-testid={`filter-${status}`}
              className={cn(
                'px-3 py-1 rounded-md text-xs font-medium transition-colors',
                filterStatus === status ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200',
              )}
            >
              {STATUS_LABELS[status]?.label ?? status}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleCreate} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3" data-testid="create-approval-form">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-slate-900">Create a test proposal</h2>
          <span className="text-xs text-slate-500">Checkpoint: BUILD_EXECUTION</span>
        </div>
        <div className="grid gap-3 md:grid-cols-[1fr_160px]">
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Proposal title"
            data-testid="proposal-title"
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-400 outline-none"
          />
          <select
            value={riskTier}
            onChange={(event) => setRiskTier(event.target.value)}
            data-testid="proposal-risk"
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-400 outline-none"
          >
            <option value="1">Tier 1</option>
            <option value="2">Tier 2</option>
          </select>
        </div>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Note for the approver"
          data-testid="proposal-note"
          className="w-full h-20 rounded-lg border border-slate-200 px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-400 outline-none"
        />
        {createError && <p className="text-xs text-rose-600">{createError}</p>}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating}
            data-testid="create-approval"
            className="px-4 py-2 rounded-lg bg-emerald-500 text-white text-sm font-semibold hover:bg-emerald-600 disabled:opacity-50"
          >
            {creating ? 'Creating…' : 'Create proposal'}
          </button>
        </div>
      </form>

      {error && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-lg bg-rose-50 border border-rose-200 p-4 text-sm text-rose-600 font-medium"
        >
          {error}
        </motion.div>
      )}

      {lastDiff && (
        <div className="rounded-lg bg-violet-50 border border-violet-200 p-4 text-sm text-violet-700">
          <p className="font-bold mb-2">Edit approved. Computed diff:</p>
          <pre className="bg-white/70 p-3 rounded-lg text-xs font-mono overflow-x-auto">{prettyJson(redactSensitive(lastDiff))}</pre>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-40">
          <div className="w-8 h-8 rounded-full border-4 border-emerald-400/30 border-t-emerald-400 animate-spin" />
        </div>
      ) : actions.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center" data-testid="empty-approvals">
          <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mb-4">
            <ClipboardCheck className="h-6 w-6 text-slate-400" />
          </div>
          <h3 className="text-lg font-semibold text-slate-900">No approvals</h3>
          <p className="text-slate-500 mt-2">Proposals from imports and the assistant will wait here.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {actions.map((action) => (
            <motion.div
              key={action.id}
              layout
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={cn(
                'rounded-xl border p-4 transition-colors',
                action.status === 'PENDING' ? 'border-amber-200 bg-amber-50/50' : 'border-slate-200 bg-white',
              )}
              data-testid={`approval-${action.id}`}
            >
              <div className="flex flex-wrap justify-between items-start gap-3">
                <div className="flex-1 min-w-[240px]">
                  <div className="flex flex-wrap items-center gap-3 mb-2">
                    <span className="text-sm font-bold tracking-tight text-slate-900">{action.title}</span>
                    <span className="text-xs font-bold text-slate-400">{new Date(action.createdAt).toLocaleDateString()}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {renderRiskBadge(action.riskTier)}
                    {renderStatusBadge(action.status)}
                    <span className="text-xs font-mono text-slate-400">{action.checkpoint}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleDetails(action.id)}
                    className="px-3 py-2 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold hover:bg-slate-200"
                    data-testid={`details-${action.id}`}
                  >
                    {expandedId === action.id ? 'Hide details' : 'View details'}
                  </button>
                  {action.status === 'PENDING' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleApprove(action.id)}
                        disabled={decisionPending !== null}
                        className="px-4 py-2 rounded-lg bg-emerald-500 text-white text-sm font-semibold hover:bg-emerald-600 disabled:opacity-50"
                        data-testid={`approve-${action.id}`}
                      >
                        {decisionPending === action.id ? 'Approving…' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(action.id)}
                        disabled={decisionPending !== null}
                        className="px-4 py-2 rounded-lg bg-blue-500 text-white text-sm font-semibold hover:bg-blue-600 disabled:opacity-50"
                        data-testid={`edit-${action.id}`}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => openReject(action.id)}
                        disabled={decisionPending !== null}
                        className="px-4 py-2 rounded-lg bg-rose-500 text-white text-sm font-semibold hover:bg-rose-600 disabled:opacity-50"
                        data-testid={`reject-${action.id}`}
                      >
                        Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
              {expandedId === action.id && <div className="mt-4">{renderDetail(action.id)}</div>}
            </motion.div>
          ))}
        </div>
      )}

      {editTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl p-6"
          >
            <div className="flex justify-between items-center mb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Edit proposal</h3>
                <p className="text-sm text-slate-500">{editTarget.title}</p>
              </div>
              <button type="button" onClick={() => setEditTarget(null)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <textarea
              value={editText}
              onChange={(event) => handleEditChange(event.target.value)}
              className="w-full h-56 rounded-lg border border-slate-200 p-3 font-mono text-xs focus:ring-2 focus:ring-emerald-400 outline-none"
              spellCheck="false"
              data-testid="edit-proposal-json"
            />
            {editError && <p className="mt-2 text-xs text-rose-500" data-testid="edit-error">{editError}</p>}
            <div className="mt-4 flex justify-end gap-3">
              <button type="button" onClick={() => setEditTarget(null)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-600 text-sm font-semibold">
                Cancel
              </button>
              <button
                type="button"
                onClick={submitEdit}
                disabled={savingEdit || Boolean(editError)}
                data-testid="save-edit"
                className="px-4 py-2 rounded-lg bg-emerald-500 text-white text-sm font-semibold hover:bg-emerald-600 disabled:opacity-50"
              >
                {savingEdit ? 'Saving…' : 'Save & approve'}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {rejectTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl p-6"
          >
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold text-slate-900">Reject proposal</h3>
              <button type="button" onClick={() => setRejectTarget(null)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-sm text-slate-500 mb-3">{rejectTarget.title}</p>
            <textarea
              value={rejectReason}
              onChange={(event) => setRejectReason(event.target.value.slice(0, 500))}
              placeholder="Reason (optional, up to 500 characters)"
              data-testid="reject-reason"
              className="w-full h-28 rounded-lg border border-slate-200 p-3 text-sm focus:ring-2 focus:ring-rose-400 outline-none"
            />
            <div className="mt-4 flex justify-end gap-3">
              <button type="button" onClick={() => setRejectTarget(null)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-600 text-sm font-semibold">
                Cancel
              </button>
              <button
                type="button"
                onClick={submitReject}
                disabled={rejecting}
                data-testid="confirm-reject"
                className="px-4 py-2 rounded-lg bg-rose-500 text-white text-sm font-semibold hover:bg-rose-600 disabled:opacity-50"
              >
                {rejecting ? 'Rejecting…' : 'Reject proposal'}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
};

export default ApprovalsPage;
