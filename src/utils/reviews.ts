import type { Review } from "../shared-types";

export type ReviewSortDirection = "asc" | "desc";
export type ReviewContentFilter = "all" | "reviews-only" | "long-reviews-only";
export type ReviewSourceFilter = "all" | "reviews_only" | "long_reviews_only";

export function getReviewContentFilter(filter: string | null | undefined): ReviewContentFilter {
  switch (filter?.toLowerCase()) {
    case "reviews_only":
      return "reviews-only";
    case "long_reviews_only":
      return "long-reviews-only";
    default:
      return "all";
  }
}

export function hasWrittenReviewText(value: unknown): boolean {
  if (typeof value !== "string" || !value) return false;

  const parsed = new DOMParser().parseFromString(value, "text/html");
  return (parsed.body.textContent ?? "").length > 0;
}

export function getReviewSourceFilter(filter: ReviewContentFilter): ReviewSourceFilter {
  switch (filter) {
    case "reviews-only":
      return "reviews_only";
    case "long-reviews-only":
      return "long_reviews_only";
    default:
      return "all";
  }
}

export interface ReviewSortOptions {
  sortBy: string;
  sortDir: ReviewSortDirection;
}

export function reviewKey(review: Review): string {
  return String(review.id);
}

function compareIdsDescending(a: Review, b: Review): number {
  const left = String(a.id);
  const right = String(b.id);
  if (/^\d+$/.test(left) && /^\d+$/.test(right)) {
    const leftBig = BigInt(left);
    const rightBig = BigInt(right);
    return leftBig === rightBig ? 0 : leftBig > rightBig ? -1 : 1;
  }
  return right.localeCompare(left, undefined, { numeric: true });
}

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") {
    return a === b ? 0 : a < b ? -1 : 1;
  }

  const left = String(a);
  const right = String(b);
  return left === right ? 0 : left < right ? -1 : 1;
}

function fallbackCompare(a: Review, b: Review): number {
  const aTime = Date.parse(a.created_at);
  const bTime = Date.parse(b.created_at);
  if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) {
    return bTime - aTime;
  }
  return compareIdsDescending(a, b);
}

export function compareReviews(
  a: Review,
  b: Review,
  options: ReviewSortOptions,
): number {
  const { sortBy, sortDir } = options;

  const aValue = sortBy === "created_at"
    ? Date.parse(a.created_at)
    : (a as Record<string, unknown>)[sortBy];
  const bValue = sortBy === "created_at"
    ? Date.parse(b.created_at)
    : (b as Record<string, unknown>)[sortBy];

  const aMissing = aValue === null || aValue === undefined ||
    (typeof aValue === "number" && !Number.isFinite(aValue));
  const bMissing = bValue === null || bValue === undefined ||
    (typeof bValue === "number" && !Number.isFinite(bValue));

  if (aMissing !== bMissing) {
    if (sortDir === "asc") return aMissing ? -1 : 1;
    return aMissing ? 1 : -1;
  }

  if (!aMissing && !bMissing) {
    const primary = compareValues(aValue, bValue);
    if (primary !== 0) return sortDir === "asc" ? primary : -primary;
  }

  return fallbackCompare(a, b);
}

