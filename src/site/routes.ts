function getUserRouteMatch(pathname: string): RegExpMatchArray | null {
  return pathname.match(/^\/user\/([^/]+)(?:\/(reviews|posts|playlists|videos))?\/?$/);
}

export function getProfileUserId(pathname: string): string | null {
  const match = getUserRouteMatch(pathname);
  if (!match) return null;

  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return match[1] ?? null;
  }
}

export function isUserProfilePage(pathname: string): boolean {
  return /^\/user\/[^/]+\/?$/.test(pathname);
}

export function isUserControlsPage(pathname: string): boolean {
  return getUserRouteMatch(pathname) !== null;
}

export function isUserReviewsPage(pathname: string): boolean {
  return /^\/user\/[^/]+\/reviews\/?$/.test(pathname);
}

export function isLevelMainPage(pathname: string): boolean {
  return /^\/level\/[^/]+\/?$/.test(pathname);
}

export function isLevelReviewsPage(pathname: string): boolean {
  return /^\/level\/[^/]+\/reviews\/?$/.test(pathname);
}

export function isGlobalReviewsPage(pathname: string): boolean {
  return pathname.replace(/\/$/, "") === "/reviews";
}

export function isUsersPage(pathname: string): boolean {
  return pathname.replace(/\/$/, "") === "/users";
}
