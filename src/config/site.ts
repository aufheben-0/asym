export const FOLLOWING_ONLY_BULK_SIZE = 11;

export const DISPLAY_PAGE_SIZE = 10;

export const SITE_ORIGIN = "https://hyperbolus.net";
export const SITE_MATCHES = [`${SITE_ORIGIN}/*`];

export const USER_REVIEWS_PATH = (userId: string) =>
  `/user/${encodeURIComponent(userId)}/reviews`;

export const REQUEST_HEADERS: Record<string, string> = {
  Accept: "text/html, application/xhtml+xml",
  "X-Requested-With": "XMLHttpRequest",
  "X-Inertia": "true",
};

export const MAX_FOLLOWING = 30;
export const REQUEST_CONCURRENCY = 5;
export const USER_PROFILE_REQUEST_CONCURRENCY = 5;

