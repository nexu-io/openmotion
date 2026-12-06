import type { BillingSummary, ResolutionTier } from "@opendesignai/contracts";

export function upgradePlan(summary?: BillingSummary): "free" | "go" | undefined {
  const plan = summary?.available ? summary.plan?.trim().toLowerCase() : undefined;
  return plan === "free" || plan === "go" ? plan : undefined;
}

const RESOLUTION_RANK: Record<ResolutionTier, number> = { "1K": 1, "2K": 2, "4K": 4 };

export function parseResolutionScore(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().toUpperCase();
  const kMatch = /^(\d+(?:\.\d+)?)K$/.exec(trimmed);
  if (kMatch) {
    const score = Number.parseFloat(kMatch[1]!);
    return Number.isFinite(score) && score > 0 ? score : undefined;
  }
  const dimMatch = /^(\d{3,5})\s*[X×]\s*(\d{3,5})$/.exec(trimmed);
  if (dimMatch) {
    const longest = Math.max(Number.parseInt(dimMatch[1]!, 10), Number.parseInt(dimMatch[2]!, 10));
    if (Number.isFinite(longest) && longest > 0) return longest / 1024;
  }
  return undefined;
}

export function parseResolutionTier(value: unknown): ResolutionTier | undefined {
  if (typeof value !== "string") return undefined;
  const upper = value.trim().toUpperCase();
  if (upper === "1K" || upper === "2K" || upper === "4K") return upper;
  return undefined;
}

export function exceedsResolutionCap(
  selectedResolution: unknown,
  cap: ResolutionTier | undefined,
): boolean {
  if (!cap) return false;
  const score = parseResolutionScore(selectedResolution);
  return Boolean(score !== undefined && score > RESOLUTION_RANK[cap]);
}

export function isInsufficientBalanceError(error: string | null | undefined): boolean {
  if (!error) return false;
  // Never show top-up CTA for rate limits, concurrency limits, timeouts, or 503/5xx outages.
  if (
    /\b(429|503|502|504)\b|rate[\s_-]?limit|too many requests|concurrent|service unavailable|timed?\s?out/i.test(
      error,
    )
  ) {
    return false;
  }
  return /\b402\b|insufficient[\s_-]?(balance|credit|credits|funds|quota)|balance is too low|low[\s_-]?balance|out of credits|not enough credits|余额不足|额度不足/i.test(
    error,
  );
}
