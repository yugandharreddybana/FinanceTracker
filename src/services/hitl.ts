import { apiFetch } from "./api";
import type { HitlAction, HitlActionSummary, HitlActionDetail, HitlCreatePayload, HitlEditPayload, HitlRejectPayload } from "../types";

export const hitlApi = {
  listHitlActions: (status?: string): Promise<{ entries: HitlActionSummary[] }> => {
    const url = status
      ? `${window.location.origin}/api/finance/hitl?status=${encodeURIComponent(status)}`
      : `${baseUrl}/api/finance/hitl`;
    return apiFetch(url);
  },

  getHitlAction: (id: string): Promise<HitlActionDetail> => {
    return apiFetch(`${baseUrl}/api/finance/hitl/${id}`);
  },

  createHitlAction: (payload: HitlCreatePayload): Promise<{ id: string; status: string }> => {
    return apiFetch(`${baseUrl}/api/finance/hitl`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  approveHitlAction: (id: string): Promise<{ id: string; status: string }> => {
    return apiFetch(`${baseUrl}/api/finance/hitl/${id}/approve`, {
      method: "POST",
    });
  },

  editHitlAction: (id: string, payload: HitlEditPayload): Promise<{ id: string; status: string; diffJson: Record<string, unknown> }> => {
    return apiFetch(`${baseUrl}/api/finance/hitl/${id}/edit`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  rejectHitlAction: (id: string, payload: HitlRejectPayload): Promise<{ id: string; status: string }> => {
    return apiFetch(`${baseUrl}/api/finance/hitl/${id}/reject`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getAiModels: (): Promise<{ models: Array<{ role: string; slug: string; fallbackSlug?: string; embeddingDims?: number }> }> => {
    return apiFetch(`${baseUrl}/api/finance/hitl/ai/models`);
  },
};

const baseUrl = "";
