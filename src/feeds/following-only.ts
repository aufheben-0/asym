import {
  DISPLAY_PAGE_SIZE,
  FOLLOWING_ONLY_BULK_SIZE,
  REQUEST_CONCURRENCY,
} from "../config/site";
import type { FeedPageResult, Review } from "../shared-types";
import { mapWithConcurrency } from "../utils/async";
import { getReviewSourceFilter, reviewKey, type ReviewContentFilter } from "../utils/reviews";
import { SiteApi } from "../site/api";

interface UserStream {
  userId: string;
  reviews: Review[];
  offset: number;
  nextPage: number;
  hasMore: boolean;
  initialized: boolean;
  seenIds: Set<string>;
  unavailable: boolean;
}

interface ReviewCandidate {
  stream: UserStream;
  review: Review;
}

export class FollowingOnlyFeed {
  private readonly streams: UserStream[];
  private readonly mergedReviews: Review[] = [];
  private readonly mergedIds = new Set<string>();
  private initialized = false;

  constructor(
    private readonly api: SiteApi,
    followedUserIds: string[],
    private readonly contentFilter: ReviewContentFilter,
  ) {
    this.streams = [...new Set(followedUserIds.map(String))].map((userId) => ({
      userId,
      reviews: [],
      offset: 0,
      nextPage: 1,
      hasMore: true,
      initialized: false,
      seenIds: new Set<string>(),
      unavailable: false,
    }));
  }

  async getPage(page: number): Promise<FeedPageResult> {
    if (!Number.isInteger(page) || page < 1) {
      throw new Error("Feed page must be a positive integer.");
    }

    if (!this.initialized) {
      await this.loadInitialBatches();
      this.initialized = true;
    }

    await this.collectUntil(page * DISPLAY_PAGE_SIZE);

    this.collectAlreadyBufferedReviews();

    const hasMoreToCollect = this.streams.some((stream) =>
      stream.hasMore || stream.offset < stream.reviews.length,
    );
    const start = (page - 1) * DISPLAY_PAGE_SIZE;
    return {
      reviews: this.mergedReviews.slice(start, start + DISPLAY_PAGE_SIZE),
      hasNext: this.mergedReviews.length > page * DISPLAY_PAGE_SIZE || hasMoreToCollect,
      hasMoreToCollect,
      totalCollected: this.mergedReviews.length,
      unavailableStreams: this.streams.filter((stream) => stream.unavailable).length,
    };
  }

  private get sourcePageSize(): number {
    return FOLLOWING_ONLY_BULK_SIZE;
  }

  private async loadInitialBatches(): Promise<void> {
    await mapWithConcurrency(
      this.streams,
      REQUEST_CONCURRENCY,
      (stream) => this.fetchNextBatch(stream),
    );
  }

  private async collectUntil(targetCount: number): Promise<void> {
    while (this.mergedReviews.length < targetCount) {
      const candidate = this.peekNewestAvailable();
      if (!candidate) {
        const exhaustedStreams = this.streams.filter((stream) =>
          stream.hasMore && stream.offset >= stream.reviews.length,
        );
        if (exhaustedStreams.length === 0) return;
        await this.fetchStreams(exhaustedStreams);
        continue;
      }

      const blockingStreams = this.getBlockingExhaustedStreams(candidate.review);
      if (blockingStreams.length > 0) {
        await this.fetchStreams(blockingStreams);
        continue;
      }

      this.consumeCandidate(candidate);
    }
  }

  private collectAlreadyBufferedReviews(): void {
    while (true) {
      const candidate = this.peekNewestAvailable();
      if (!candidate) return;
      if (this.getBlockingExhaustedStreams(candidate.review).length > 0) return;
      this.consumeCandidate(candidate);
    }
  }

  private getBlockingExhaustedStreams(candidate: Review): UserStream[] {
    return this.streams.filter((stream) => {
      if (!stream.hasMore || stream.offset < stream.reviews.length) return false;

      const lastFetchedReview = stream.reviews[stream.reviews.length - 1];
      return !lastFetchedReview || this.api.compareReviews(lastFetchedReview, candidate) < 0;
    });
  }

  private peekNewestAvailable(): ReviewCandidate | null {
    let selected: ReviewCandidate | null = null;

    for (const stream of this.streams) {
      const candidate = stream.reviews[stream.offset];
      if (candidate && (!selected || this.api.compareReviews(candidate, selected.review) < 0)) {
        selected = { stream, review: candidate };
      }
    }

    return selected;
  }

  private consumeCandidate(candidate: ReviewCandidate): void {
    candidate.stream.offset += 1;
    const key = reviewKey(candidate.review);
    if (this.mergedIds.has(key)) return;

    this.mergedIds.add(key);
    this.mergedReviews.push(candidate.review);
  }

  private async fetchStreams(streams: UserStream[]): Promise<void> {
    await mapWithConcurrency(
      streams,
      REQUEST_CONCURRENCY,
      (stream) => this.fetchNextBatch(stream),
    );
  }

  private async fetchNextBatch(stream: UserStream): Promise<void> {
    if (!stream.hasMore) return;

    const page = stream.initialized ? stream.nextPage : 1;
    try {
      const response = await this.api.getUserReviews(
        stream.userId,
        page,
        this.sourcePageSize,
        getReviewSourceFilter(this.contentFilter),
      );

      for (const review of response.data) {
        const key = reviewKey(review);
        if (stream.seenIds.has(key)) continue;
        stream.seenIds.add(key);

        const endpointAuthor = review.author && typeof review.author === "object"
          ? review.author
          : { id: stream.userId };
        stream.reviews.push({
          ...review,
          author: {
            ...(response.authorProfile ?? {}),
            ...endpointAuthor,
            id: endpointAuthor.id ?? stream.userId,
          },
        });
      }

      stream.reviews.sort((a, b) => this.api.compareReviews(a, b));
      stream.nextPage = response.pagination.currentPage + 1;
      stream.hasMore =
        response.pagination.currentPage < response.pagination.lastPage &&
        response.data.length > 0;
      stream.initialized = true;
    } catch (error) {
      stream.unavailable = true;
      stream.hasMore = false;
      stream.initialized = true;
      console.warn(
        `[Asymptote] Could not load reviews for followed user ${stream.userId}; skipping that stream.`,
        error,
      );
    }
  }
}
