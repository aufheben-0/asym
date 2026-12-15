import { browser } from "wxt/browser";
import {
  REQUEST_HEADERS,
  SITE_ORIGIN,
  USER_REVIEWS_PATH,
} from "../config/site";
import type { PaginationMeta, Review, ReviewsPage } from "../shared-types";
import { getSettings } from "../storage";
import {
  compareReviews as compareReviewsWithOptions,
  type ReviewSortOptions,
  type ReviewSourceFilter,
} from "../utils/reviews";

interface NativeFeedParameters extends ReviewSortOptions {
  filter: string | null;
}

let cachedInertiaPageSource: string | null = null;
let cachedInertiaVersion: string | null = null;

function getInertiaVersion(): string {
  const candidates = Array.from(document.querySelectorAll<HTMLElement>("[data-page]"));
  const parseErrors: string[] = [];

  for (const element of candidates) {
    const isJsonScript =
      element.tagName === "SCRIPT" &&
      (element.getAttribute("type") ?? "").toLowerCase() === "application/json";

    const serializedPage = isJsonScript
      ? element.textContent?.trim()
      : element.getAttribute("data-page")?.trim();

    if (!serializedPage) {
      continue;
    }

    if (serializedPage === cachedInertiaPageSource && cachedInertiaVersion !== null) {
      return cachedInertiaVersion;
    }

    let page: { version?: unknown };
    try {
      page = JSON.parse(serializedPage) as { version?: unknown };
    } catch {
      parseErrors.push(
        `${element.tagName.toLowerCase()}[data-page]${isJsonScript ? " (script text)" : " (attribute)"}`,
      );
      continue;
    }

    if (typeof page.version === "string" || typeof page.version === "number") {
      cachedInertiaPageSource = serializedPage;
      cachedInertiaVersion = String(page.version);
      return cachedInertiaVersion;
    }
  }

  if (candidates.length === 0) {
    throw new Error(
      "Could not find an Inertia [data-page] bootstrap element. " +
        "The page may not be an Inertia page, or the extension may have run before the page finished loading.",
    );
  }

  const detected = candidates
    .map((element) => {
      const type = element.getAttribute("type");
      return type
        ? `${element.tagName.toLowerCase()}[data-page][type="${type}"]`
        : `${element.tagName.toLowerCase()}[data-page]`;
    })
    .join(", ");

  throw new Error(
    "Found Inertia-like [data-page] element(s), but could not read a page version. " +
      `Detected: ${detected}. ` +
      (parseErrors.length
        ? `Could not parse JSON from: ${parseErrors.join(", ")}. `
        : "The page JSON did not contain a string or numeric version. ") +
      "The site may use a custom Inertia bootstrap format or may not expose asset versioning.",
  );
}

function asNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

type UserProfile = Record<string, unknown>;

interface StoredUserProfile {
  cachedAt: number;
  version?: number;
  profile: UserProfile;
}

const USER_PROFILE_CACHE_VERSION = 2;
const USER_PROFILE_CACHE_TTL_MS = 60 * 60 * 1000;

function compactCachedUserProfile(profile: UserProfile, userId: string): UserProfile {
  const compact: UserProfile = {
    id: profile.id ?? userId,
    name: typeof profile.name === "string" ? profile.name : `User ${userId}`,
  };

  const stringFields = [
    "username",
    "premium_expires_at",
    "custom_title",
    "group_name",
    "role_name",
  ];
  for (const field of stringFields) {
    const value = profile[field];
    if (typeof value === "string" && value.length > 0) compact[field] = value;
  }

  const imageFields = ["avatar_url", "avatarUrl", "avatar_path", "avatar", "banner_url", "bannerUrl"];
  for (const field of imageFields) {
    const value = profile[field];
    if (typeof value === "string" && value.length > 0 && value.length <= 4096
      && !/^data:/i.test(value)) {
      compact[field] = value;
    }
  }

  const cosmetics = profile.cosmetics && typeof profile.cosmetics === "object"
    ? profile.cosmetics as Record<string, unknown>
    : {};
  const compactCosmetics: Record<string, Record<string, string>> = {};
  for (const slotName of ["name_color", "glow_color", "sparkle_color"]) {
    const rawSlot = cosmetics[slotName];
    if (!rawSlot || typeof rawSlot !== "object") continue;
    const slot = rawSlot as Record<string, unknown>;
    const compactSlot: Record<string, string> = {};
    if (typeof slot.value === "string") compactSlot.value = slot.value;
    if (typeof slot.classes === "string") compactSlot.classes = slot.classes;
    if (Object.keys(compactSlot).length > 0) compactCosmetics[slotName] = compactSlot;
  }
  if (Object.keys(compactCosmetics).length > 0) compact.cosmetics = compactCosmetics;

  for (const field of ["primary_group", "group"]) {
    const rawGroup = profile[field];
    if (!rawGroup || typeof rawGroup !== "object") continue;
    const groupName = (rawGroup as Record<string, unknown>).name;
    if (typeof groupName === "string") compact[field] = { name: groupName };
  }

  return compact;
}

const USER_PROFILE_CACHE_PREFIX = "websiteLocalTools.userProfileCache.v1.";

function isStoredUserProfile(value: unknown, userId: string): value is UserProfile {
  if (!value || typeof value !== "object") return false;
  const profile = value as UserProfile;
  return String(profile.id ?? "") === userId
    && typeof profile.name === "string"
    && profile.name.length > 0;
}

export interface UserReviewsPage extends ReviewsPage {
  authorProfile: UserProfile | null;
}

function findUserProfile(payload: unknown, userId: string): UserProfile | null {
  const root = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const props = root.props && typeof root.props === "object"
    ? root.props as Record<string, unknown>
    : {};
  for (const key of ["profile", "user", "userProfile", "member"]) {
    const candidate = props[key];
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const record = candidate as UserProfile;
    if (record.id !== undefined && String(record.id) === userId && typeof record.name === "string") {
      return record;
    }
  }

  const visited = new Set<object>();
  let best: UserProfile | null = null;
  let bestScore = -1;

  const profileFields = [
    "avatar_url",
    "banner_url",
    "name_format",
    "custom_title",
    "cosmetics",
    "premium_expires_at",
    "display_classes",
    "primary_group_id",
    "bio",
    "signature",
  ];

  const visit = (value: unknown, depth: number): void => {
    if (depth > 12 || value === null || typeof value !== "object") return;
    if (visited.has(value)) return;
    visited.add(value);

    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }

    const record = value as Record<string, unknown>;
    if (record.id !== undefined && String(record.id) === userId && typeof record.name === "string") {
      let score = 10;
      for (const field of profileFields) {
        if (record[field] !== undefined && record[field] !== null) score += 1;
      }
      if (record.cosmetics && typeof record.cosmetics === "object") score += 3;
      if (typeof record.avatar_url === "string") score += 3;
      if (score > bestScore) {
        best = record;
        bestScore = score;
      }
    }

    for (const child of Object.values(record)) visit(child, depth + 1);
  };

  visit(payload, 0);
  return best;
}

function parseReviewsPayload(
  payload: unknown,
  requestedPage: number,
  defaultAuthorId?: string,
): ReviewsPage {
  const root = payload as {
    props?: {
      reviews?: {
        data?: unknown;
        current_page?: unknown;
        last_page?: unknown;
      };
    };
  };

  const block = root?.props?.reviews;
  if (!block || !Array.isArray(block.data)) {
    throw new Error(
      "Unexpected reviews response. Expected props.reviews.data; check src/site/api.ts against the real JSON response.",
    );
  }

  const reviews = block.data.map((item, index) => {
    const review = item as Partial<Review>;
    const hasReviewId =
      typeof review.id === "string" || typeof review.id === "number";
    const hasAuthorId =
      typeof review.author?.id === "string" ||
      typeof review.author?.id === "number";

    if (!hasReviewId || typeof review.created_at !== "string") {
      throw new Error(`Review ${index} is missing id or created_at.`);
    }

    const authorId = hasAuthorId ? review.author!.id : defaultAuthorId;
    if (authorId === undefined) {
      throw new Error(
        `Review ${index} is missing author.id and no profile author ID was supplied.`,
      );
    }

    const existingAuthor =
      review.author && typeof review.author === "object" ? review.author : {};

    return {
      ...review,
      author: {
        ...existingAuthor,
        id: authorId,
      },
    } as Review;
  });

  const currentPage = asNumber(block.current_page, requestedPage);
  const lastPage = asNumber(block.last_page, currentPage);
  const pagination: PaginationMeta = {
    currentPage,
    lastPage,
  };

  return { data: reviews, pagination };
}

export class SiteApi {
  private readonly nativeParameters: NativeFeedParameters;
  private readonly userProfileCache = new Map<string, UserProfile>();
  private readonly userProfileCacheTimestamps = new Map<string, number>();
  private readonly checkedUserProfileStorage = new Set<string>();
  private readonly userProfileRequests = new Map<string, Promise<UserProfile | null>>();
  private readonly userProfileGenerations = new Map<string, number>();
  private profileCacheEpoch = 0;
  private profileCacheWriteQueue: Promise<void> = Promise.resolve();
  private profileCacheCleanupPromise: Promise<void> | null = null;

  constructor(currentPageUrl: string) {
    const url = new URL(currentPageUrl);
    let pageSorting: Record<string, unknown> = {};

    const pageElement = document.querySelector<HTMLScriptElement>(
      'script[data-page="app"][type="application/json"]',
    );
    if (pageElement?.textContent) {
      try {
        const page = JSON.parse(pageElement.textContent) as {
          props?: { sorting?: Record<string, unknown> };
        };
        pageSorting = page.props?.sorting ?? {};
      } catch {
      }
    }

    const propSortBy = pageSorting.sortBy;
    const propSortDir = pageSorting.sortDir;

    this.nativeParameters = {
      filter: url.searchParams.get("filter"),
      sortBy: typeof propSortBy === "string"
        ? propSortBy
        : url.searchParams.get("sortBy") || "created_at",
      sortDir: propSortDir === "asc" || propSortDir === "desc"
        ? propSortDir
        : url.searchParams.get("sortDir") === "asc" ? "asc" : "desc",
    };
  }

  getNativeParameters(): Readonly<NativeFeedParameters> {
    return this.nativeParameters;
  }

  compareReviews(a: Review, b: Review): number {
    return compareReviewsWithOptions(a, b, this.nativeParameters);
  }

  async clearUserProfileCache(): Promise<void> {
    this.profileCacheEpoch += 1;
    this.userProfileCache.clear();
    this.userProfileCacheTimestamps.clear();
    this.checkedUserProfileStorage.clear();
    this.userProfileRequests.clear();

    await this.profileCacheWriteQueue;

    const storedValues = await browser.storage.local.get(null);
    const keys = Object.keys(storedValues)
      .filter((key) => key.startsWith(USER_PROFILE_CACHE_PREFIX));
    if (keys.length > 0) {
      await browser.storage.local.remove(keys);
    }
  }

  private persistUserProfile(
    userId: string,
    profile: UserProfile,
    cacheEpoch: number,
    cachedAt = Date.now(),
  ): void {
    const storageKey = `${USER_PROFILE_CACHE_PREFIX}${userId}`;
    const stored: StoredUserProfile = { cachedAt, version: USER_PROFILE_CACHE_VERSION, profile };
    this.profileCacheWriteQueue = this.profileCacheWriteQueue
      .then(async () => {
        if (cacheEpoch !== this.profileCacheEpoch) return;
        await browser.storage.local.set({ [storageKey]: stored });
      })
      .catch(() => undefined);
  }

  async cleanupExpiredUserProfileCache(): Promise<void> {
    if (this.profileCacheCleanupPromise) return this.profileCacheCleanupPromise;

    const now = Date.now();

    const cleanup = (async () => {
      let settings;
      try {
        settings = await getSettings();
      } catch {
        return;
      }

      const retainedUserIds = new Set([
        ...settings.followed,
        ...settings.muted,
      ].map(String));

      await this.profileCacheWriteQueue;

      let storedValues: Record<string, unknown>;
      try {
        storedValues = await browser.storage.local.get(null);
      } catch {
        return;
      }

      const expiredUserIds = new Set<string>();
      for (const [storageKey, value] of Object.entries(storedValues)) {
        if (!storageKey.startsWith(USER_PROFILE_CACHE_PREFIX)) continue;
        const userId = storageKey.slice(USER_PROFILE_CACHE_PREFIX.length);
        if (!userId || retainedUserIds.has(userId)) continue;

        const cachedAt = (value as Partial<StoredUserProfile> | null)?.cachedAt;
        if (typeof cachedAt === "number"
          && Number.isFinite(cachedAt)
          && now - cachedAt > USER_PROFILE_CACHE_TTL_MS) {
          expiredUserIds.add(userId);
        }
      }

      for (const [userId, cachedAt] of this.userProfileCacheTimestamps) {
        if (!retainedUserIds.has(userId) && now - cachedAt > USER_PROFILE_CACHE_TTL_MS) {
          expiredUserIds.add(userId);
        }
      }

      if (expiredUserIds.size > 0) {
        const keys = [...expiredUserIds].map((userId) => `${USER_PROFILE_CACHE_PREFIX}${userId}`);
        for (const userId of expiredUserIds) {
          this.userProfileCache.delete(userId);
          this.userProfileCacheTimestamps.delete(userId);
          this.checkedUserProfileStorage.delete(userId);
        }
        try {
          await browser.storage.local.remove(keys);
        } catch {
          return;
        }
      }
    })();

    let wrappedCleanup: Promise<void>;
    wrappedCleanup = cleanup.finally(() => {
      if (this.profileCacheCleanupPromise === wrappedCleanup) {
        this.profileCacheCleanupPromise = null;
      }
    });
    this.profileCacheCleanupPromise = wrappedCleanup;
    return wrappedCleanup;
  }

  async preloadUserProfileCache(userIds: string[]): Promise<void> {
    const cacheEpoch = this.profileCacheEpoch;
    const ids = [...new Set(userIds.map(String))].filter((id) =>
      !this.userProfileCache.has(id)
      && !this.checkedUserProfileStorage.has(id)
      && !this.userProfileRequests.has(id),
    );
    if (ids.length === 0) return;

    const storageKeys = ids.map((id) => `${USER_PROFILE_CACHE_PREFIX}${id}`);
    let values: Record<string, unknown>;
    try {
      values = await browser.storage.local.get(storageKeys);
    } catch {
      if (cacheEpoch === this.profileCacheEpoch) {
        ids.forEach((id) => this.checkedUserProfileStorage.add(id));
      }
      return;
    }

    if (cacheEpoch !== this.profileCacheEpoch) return;

    for (const id of ids) {
      this.checkedUserProfileStorage.add(id);
      const storageKey = `${USER_PROFILE_CACHE_PREFIX}${id}`;
      const candidate = values[storageKey] as Partial<StoredUserProfile> | undefined;
      if (!candidate || !isStoredUserProfile(candidate.profile, id)) continue;
      const compactProfile = compactCachedUserProfile(candidate.profile, id);
      const cachedAt = typeof candidate.cachedAt === "number" && Number.isFinite(candidate.cachedAt)
        ? candidate.cachedAt
        : Date.now();
      this.userProfileCache.set(id, compactProfile);
      this.userProfileCacheTimestamps.set(id, cachedAt);
      if (candidate.version !== USER_PROFILE_CACHE_VERSION || candidate.cachedAt !== cachedAt) {
        this.persistUserProfile(id, compactProfile, cacheEpoch, cachedAt);
      }
    }
  }

  async getUserProfile(userId: string): Promise<UserProfile | null> {
    const key = String(userId);
    const cacheEpoch = this.profileCacheEpoch;
    const generation = this.userProfileGenerations.get(key) ?? 0;
    const cachedProfile = this.userProfileCache.get(key);
    if (cachedProfile) return Promise.resolve(cachedProfile);

    const cachedRequest = this.userProfileRequests.get(key);
    if (cachedRequest) return cachedRequest;

    const request = (async () => {
      const storageKey = `${USER_PROFILE_CACHE_PREFIX}${key}`;

      if (!this.checkedUserProfileStorage.has(key)) {
        this.checkedUserProfileStorage.add(key);
        try {
          const values = await browser.storage.local.get(storageKey);
          const candidate = values[storageKey] as Partial<StoredUserProfile> | undefined;
          if (candidate && isStoredUserProfile(candidate.profile, key)
            && cacheEpoch === this.profileCacheEpoch
            && (this.userProfileGenerations.get(key) ?? 0) === generation) {
            const compactProfile = compactCachedUserProfile(candidate.profile, key);
            const cachedAt = typeof candidate.cachedAt === "number" && Number.isFinite(candidate.cachedAt)
              ? candidate.cachedAt
              : Date.now();
            this.userProfileCache.set(key, compactProfile);
            this.userProfileCacheTimestamps.set(key, cachedAt);
            if (candidate.version !== USER_PROFILE_CACHE_VERSION || candidate.cachedAt !== cachedAt) {
              this.persistUserProfile(key, compactProfile, cacheEpoch, cachedAt);
            }
            return compactProfile;
          }
        } catch {
        }
      }

      return await this.fetchAndCacheUserProfile(key, cacheEpoch, generation);
    })();

    this.userProfileRequests.set(key, request);
    void request.finally(() => {
      if (this.userProfileRequests.get(key) === request) {
        this.userProfileRequests.delete(key);
      }
    }).catch(() => undefined);
    return request;
  }

  async refreshUserProfileFromCurrentPage(userId: string): Promise<UserProfile | null> {
    const key = String(userId);
    const cacheEpoch = this.profileCacheEpoch;
    const generation = (this.userProfileGenerations.get(key) ?? 0) + 1;
    this.userProfileGenerations.set(key, generation);

    const candidates = Array.from(document.querySelectorAll<HTMLElement>("[data-page]"));
    for (const element of candidates) {
      const isJsonScript = element.tagName === "SCRIPT"
        && (element.getAttribute("type") ?? "").toLowerCase() === "application/json";
      const serialized = isJsonScript
        ? element.textContent?.trim()
        : element.getAttribute("data-page")?.trim();
      if (!serialized) continue;
      try {
        const payload = JSON.parse(serialized) as unknown;
        const rawProfile = findUserProfile(payload, key);
        if (!rawProfile) continue;
        const profile = compactCachedUserProfile(rawProfile, key);
        if (cacheEpoch === this.profileCacheEpoch
          && this.userProfileGenerations.get(key) === generation) {
          this.userProfileCache.set(key, profile);
          this.userProfileCacheTimestamps.set(key, Date.now());
          this.checkedUserProfileStorage.add(key);
          this.persistUserProfile(key, profile, cacheEpoch);
        }
        return profile;
      } catch {
      }
    }

    return this.fetchAndCacheUserProfile(key, cacheEpoch, generation);
  }

  private async fetchAndCacheUserProfile(
    key: string,
    cacheEpoch: number,
    generation: number = this.userProfileGenerations.get(key) ?? 0,
  ): Promise<UserProfile | null> {
    try {
      const url = new URL(`/user/${encodeURIComponent(key)}`, SITE_ORIGIN);
      const headers = new Headers(REQUEST_HEADERS);
      headers.set("X-Inertia-Version", getInertiaVersion());
      const response = await fetch(url.toString(), {
        method: "GET",
        credentials: "include",
        headers,
      });
      if (!response.ok) {
        throw new Error(`Profile request failed (${response.status}) for ${url.pathname}.`);
      }

      const body = await response.text();
      let payload: unknown;
      try {
        payload = JSON.parse(body) as unknown;
      } catch {
        throw new Error(`Profile request for ${url.pathname} did not return Inertia JSON.`);
      }

      const rawProfile = findUserProfile(payload, key);
      const profile = rawProfile ? compactCachedUserProfile(rawProfile, key) : null;
      if (cacheEpoch === this.profileCacheEpoch) this.checkedUserProfileStorage.add(key);
      if (profile && cacheEpoch === this.profileCacheEpoch
        && (this.userProfileGenerations.get(key) ?? 0) === generation) {
        this.userProfileCache.set(key, profile);
        this.userProfileCacheTimestamps.set(key, Date.now());
        this.persistUserProfile(key, profile, cacheEpoch);
      }
      return profile;
    } catch (error) {
      console.warn(`[Asymptote] Could not load profile details for user ${key}.`, error);
      return this.userProfileCache.get(key) ?? null;
    }
  }

  getUserReviews(
    userId: string,
    page: number,
    perPage: number,
    sourceFilter: ReviewSourceFilter,
  ): Promise<UserReviewsPage> {
    return this.request<UserReviewsPage>(
      USER_REVIEWS_PATH(userId),
      page,
      perPage,
      sourceFilter,
      userId,
    );
  }

  private async request<T extends ReviewsPage = ReviewsPage>(
    path: string,
    page: number,
    perPage: number,
    sourceFilter: ReviewSourceFilter,
    defaultAuthorId?: string,
  ): Promise<T> {
    if (!Number.isInteger(page) || page < 1) {
      throw new Error("Page must be a positive integer.");
    }
    if (!Number.isInteger(perPage) || perPage < 1 || perPage > 30) {
      throw new Error("perPage must be between 1 and 30.");
    }

    const url = new URL(path, SITE_ORIGIN);
    url.searchParams.set("page", String(page));
    url.searchParams.set("perPage", String(perPage));
    url.searchParams.set("sortBy", this.nativeParameters.sortBy);
    url.searchParams.set("sortDir", this.nativeParameters.sortDir);
    url.searchParams.set("filter", sourceFilter);

    const inertiaVersion = getInertiaVersion();
    const headers = new Headers(REQUEST_HEADERS);
    headers.set("X-Inertia-Version", inertiaVersion);

    const response = await fetch(url.toString(), {
      method: "GET",
      credentials: "include",
      headers,
    });

    if (!response.ok) {
      const inertiaLocation = response.headers.get("X-Inertia-Location");
      const responseVersion = response.headers.get("X-Inertia-Version");
      if (response.status === 409 && inertiaLocation) {
        throw new Error(
          `Inertia returned 409 for ${url.pathname}. ` +
            `The server requested a full page visit to ${inertiaLocation}. ` +
            `The extension sent X-Inertia-Version ${inertiaVersion}` +
            (responseVersion ? `, but the server reports version ${responseVersion}` : "") +
            `. Reload the website page and try again. If it persists, compare the page's data-page version with the original reviews request's X-Inertia-Version header.`,
        );
      }
      throw new Error(`Reviews request failed (${response.status}) for ${url.pathname}.`);
    }

    const responseText = await response.text();
    let payload: unknown;
    try {
      payload = JSON.parse(responseText);
    } catch {
      const contentType = response.headers.get("content-type") ?? "(missing)";
      const preview = responseText
        .replace(/\s+/g, " ")
        .slice(0, 240);
      throw new Error(
        `The reviews request did not return JSON. ` +
          `HTTP ${response.status}; content-type: ${contentType}; ` +
          `final URL: ${response.url}; response starts with: ${preview || "(empty response)"}. ` +
          `Check the original site's Fetch/XHR request headers in Firefox DevTools. ` +
          `The site may require additional Inertia headers or may have redirected to a login/error page.`,
      );
    }

    const reviewsPage = parseReviewsPayload(payload, page, defaultAuthorId);
    if (defaultAuthorId === undefined) return reviewsPage as T;

    const responseProfile = findUserProfile(payload, defaultAuthorId);
    const compactProfile = responseProfile
      ? compactCachedUserProfile(responseProfile, defaultAuthorId)
      : null;

    if (compactProfile) {
      this.userProfileCache.set(defaultAuthorId, compactProfile);
      this.userProfileCacheTimestamps.set(defaultAuthorId, Date.now());
    }

    return {
      ...reviewsPage,
      authorProfile: compactProfile ?? this.userProfileCache.get(defaultAuthorId) ?? null,
    } as unknown as T;
  }
}
