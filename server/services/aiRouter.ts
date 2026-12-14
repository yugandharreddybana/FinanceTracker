import { db } from "../lib/prisma.js";

export type AiModelRole =
  | "FAST_ROUTER"
  | "DEEP_REASONER"
  | "DOC_PARSER"
  | "VISION_ANALYZER"
  | "EMBEDDER"
  | "RERANKER";

const DEFAULT_MODEL_MAP: Record<AiModelRole, { slug: string; fallbackSlug: string | null }> = {
  FAST_ROUTER: { slug: "nvidia/nemotron-3.5-lightning-30b-a3b", fallbackSlug: "perplexity-ai/perplexity-decider-v1.3" },
  DEEP_REASONER: { slug: "moonshotai/kimi-k3.1-pro", fallbackSlug: "nvidia/nemotron-3-ultra-550b-a55b" },
  DOC_PARSER: { slug: "nvidia/nemotron-3.5-parse", fallbackSlug: null },
  VISION_ANALYZER: { slug: "nvidia/nemotron-3.5-super-vl-120b-a12b", fallbackSlug: null },
  EMBEDDER: { slug: "nvidia/nemotron-3.5-embed-8b", fallbackSlug: null },
  RERANKER: { slug: "nvidia/nemotron-3.5-rerank-8b", fallbackSlug: null },
};

export function selectModelForRole(role: AiModelRole): { slug: string; fallbackSlug: string | null } {
  return DEFAULT_MODEL_MAP[role];
}

export type SseEventType = "trace" | "token" | "card" | "hitl" | "error" | "done";

export function formatSseEvent(event: SseEventType, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function searchDocumentChunks(userId: string, query: string, limit: number = 5) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const rows = await db().documentChunk.findMany({
    where: { userId },
    take: 50,
    orderBy: { createdAt: "desc" },
  });
  return rows
    .filter((r) => r.content.toLowerCase().includes(q))
    .slice(0, limit);
}
