function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

/** Image activation authorizes no writing. A manual request must name the
 * current set; legacy portfolios without a verified selection keep their queue. */
export function portfolioDraftRequiresManualRetry(metadata: unknown, payload: unknown): boolean {
  const saved = object(metadata);
  if (!Object.hasOwn(saved, "portfolioImageSet") && !Object.hasOwn(saved, "portfolioThumbnailVersion")) return false;
  const activeSetId = object(saved.portfolioImageSet).activeSetId;
  const request = object(payload);
  return typeof activeSetId !== "string" || activeSetId.length === 0
    || request.recoverStoredMockup !== true || request.portfolioImageSetId !== activeSetId;
}
