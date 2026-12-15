export type FeedMode = "all" | "exclude-muted" | "following-only";

export type LevelFeedMode = Exclude<FeedMode, "following-only">;

export type Identifier = string | number;

export interface Review {
  id: Identifier;
  created_at: string;
  author: {
    id: Identifier;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface PaginationMeta {
  currentPage: number;
  lastPage: number;
}

export interface ReviewsPage {
  data: Review[];
  pagination: PaginationMeta;
}

export interface ExtensionSettings {
  feedMode: FeedMode;
  levelFeedMode: LevelFeedMode;
  followed: string[];
  muted: string[];
  secondaryScores: boolean;
  reputation: boolean;
}

export interface FeedPageResult {
  reviews: Review[];
  hasNext: boolean;
  hasMoreToCollect?: boolean;
  totalCollected: number;
  unavailableStreams?: number;
}
