import type { FeedMode, ExtensionSettings, FeedPageResult } from "../shared-types";
import {
  getSettings,
  saveSettings,
  addFollowing,
  removeFollowing,
  addMuted,
  removeMuted,
  setLevelFeedMode,
  watchSettings,
} from "../storage";
import { SiteApi } from "./api";
import { getProfileUserId, isGlobalReviewsPage, isLevelMainPage, isLevelReviewsPage, isUserControlsPage, isUserProfilePage, isUserReviewsPage, isUsersPage } from "./routes";
import { FollowingOnlyFeed } from "../feeds/following-only";
import {
  mountReviewsPage,
  type ReviewsPageCallbacks,
  type ReviewsPageController,
  type ReviewsPageViewState,
} from "../ui/reviews-page";
import { DISPLAY_PAGE_SIZE, SITE_ORIGIN } from "../config/site";
import {
  mountProfileControls,
  type ProfileControlsController,
} from "../ui/profile-controls";
import { installReviewSubmissionEnhancement } from "../ui/review-submission";
import { mountSitePreferences, type SitePreferencesController } from "../ui/site-preferences";
import { getReviewContentFilter, getReviewSourceFilter, type ReviewContentFilter } from "../utils/reviews";
import {
  mountHomeRecentReviewsMutedFilter,
  type HomeRecentReviewsMutedFilterController,
} from "../ui/home-recent-reviews";
import {
  mountLevelRecentReviewsMutedFilter,
  type LevelRecentReviewsMutedFilterController,
} from "../ui/level-recent-reviews";
import {
  mountLevelReviewsMutedFilter,
  type LevelReviewsMutedFilterController,
} from "../ui/level-reviews";
import { mountUsersPage, type UsersPageController } from "../ui/users-page";

const LEVEL_REVIEW_FILTER_NAVIGATION_KEY = "asymptote.levelReviewFilterNavigation.v1";

function initializeLevelReviewContentFilter(): {
  contentFilter: ReviewContentFilter;
  redirecting: boolean;
} {
  if (!isLevelReviewsPage(location.pathname)) {
    try {
      sessionStorage.removeItem(LEVEL_REVIEW_FILTER_NAVIGATION_KEY);
    } catch {
    }
    return { contentFilter: "all", redirecting: false };
  }

  const url = new URL(location.href);
  let pendingNavigation: { pathname?: unknown; filter?: unknown } | null = null;

  try {
    const stored = sessionStorage.getItem(LEVEL_REVIEW_FILTER_NAVIGATION_KEY);
    sessionStorage.removeItem(LEVEL_REVIEW_FILTER_NAVIGATION_KEY);
    if (stored) pendingNavigation = JSON.parse(stored) as { pathname?: unknown; filter?: unknown };
  } catch {
  }

  const queryFilter = url.searchParams.get("filter");
  const pendingFilter = pendingNavigation?.filter;
  const pendingMatches = pendingNavigation?.pathname === url.pathname
    && (pendingFilter === "all" && (queryFilter === null || queryFilter === "all")
      || pendingFilter === queryFilter
        && (pendingFilter === "reviews_only" || pendingFilter === "long_reviews_only"));

  if (pendingMatches) {
    if (queryFilter !== null) {
      url.searchParams.delete("filter");
      window.history.replaceState(window.history.state, "", url.toString());
    }
    return {
      contentFilter: getReviewContentFilter(String(pendingFilter)),
      redirecting: false,
    };
  }

  if (queryFilter !== null) {
    url.searchParams.delete("filter");
    url.searchParams.delete("page");
    window.location.replace(url.toString());
    return { contentFilter: "all", redirecting: true };
  }

  return { contentFilter: "all", redirecting: false };
}

export async function bootSite(): Promise<void> {
  if (location.origin !== SITE_ORIGIN) return;

  const initialLevelFilter = initializeLevelReviewContentFilter();
  if (initialLevelFilter.redirecting) return;

  const reviewSubmissionEnhancement = installReviewSubmissionEnhancement();
  let settings = await getSettings();
  const sitePreferences: SitePreferencesController = mountSitePreferences(
    {
      secondaryScores: settings.secondaryScores,
      reputation: settings.reputation,
    },
    async (key, value) => {
      settings = await saveSettings({ ...settings, [key]: value });
    },
  );

  const isGlobalPage = () => isGlobalReviewsPage(location.pathname);
  const isHomePage = () => location.pathname === "/";
  const getCurrentProfileId = () => getProfileUserId(location.pathname);
  const isReviewListPage = () => isGlobalPage() || isUserReviewsPage(location.pathname);

  let api = new SiteApi(location.href);
  await api.cleanupExpiredUserProfileCache();
  let nativeParametersKey = JSON.stringify(api.getNativeParameters());
  let reviewsPage: ReviewsPageController | null = null;
  let profileControls: ProfileControlsController | null = null;
  let homeRecentReviewsFilter: HomeRecentReviewsMutedFilterController | null = null;
  let levelReviewsFilter: LevelReviewsMutedFilterController | null = null;
  let levelRecentReviewsFilter: LevelRecentReviewsMutedFilterController | null = null;
  let usersPage: UsersPageController | null = null;
  let currentPage = 1;
  let busy = false;
  let status = "Choose a feed filter.";
  let displayedResult: FeedPageResult | null = null;
  let feed: FollowingOnlyFeed | null = null;
  let feedKey = "";
  let requestGeneration = 0;
  let nativeNavigationPending = false;
  let lastHandledUrl = location.href;
  let lastProfileRefreshRoute = "";
  let wasOnReviewListPage = false;
  let activeLevelReviewsPath = isLevelReviewsPage(location.pathname) ? location.pathname : "";
  let levelContentFilter: ReviewContentFilter = initialLevelFilter.contentFilter;
  let contentFilter: ReviewContentFilter = getReviewContentFilter(
    api.getNativeParameters().filter,
  );
  let useCustomResults = false;

  const resetFeedState = () => {
    requestGeneration += 1;
    busy = false;
    feedKey = "";
    feed = null;
    displayedResult = null;
    currentPage = 1;
  };

  const makeFeedKey = (mode: FeedMode, current: ExtensionSettings) => {
    const native = api.getNativeParameters();
    const profileId = getCurrentProfileId();
    return JSON.stringify({
      page: profileId ? `user:${profileId}` : "global",
      mode,
      contentFilter,
      followed: mode === "following-only" ? current.followed : [],
      filter: native.filter,
      sortBy: native.sortBy,
      sortDir: native.sortDir,
    });
  };

  const renderState = () => {
    const profileId = getCurrentProfileId();
    const pageState: ReviewsPageViewState = {
      mode: settings.feedMode,
      contentFilter,
      useCustomResults,
      page: currentPage,
      busy,
      canNext: useCustomResults && Boolean(displayedResult?.hasNext),
      canLoadMore: useCustomResults && Boolean(displayedResult?.hasMoreToCollect),
      totalCollected: displayedResult?.totalCollected ?? 0,
      availablePages: useCustomResults
        ? Math.max(
            currentPage,
            Math.floor((displayedResult?.totalCollected ?? 0) / DISPLAY_PAGE_SIZE) +
              ((displayedResult?.hasMoreToCollect ||
                (displayedResult?.totalCollected ?? 0) % DISPLAY_PAGE_SIZE > 0) ? 1 : 0),
          )
        : 1,
      status,
      reviews: displayedResult?.reviews ?? [],
      followed: settings.followed,
      muted: settings.muted,
    };
    reviewsPage?.update(pageState);
    homeRecentReviewsFilter?.update(settings.muted);
    levelReviewsFilter?.update(getLevelReviewsState());
    levelRecentReviewsFilter?.update(settings.muted);

    if (profileId && isUserControlsPage(location.pathname) && profileControls?.isMounted()) {
      profileControls.update({
        userId: profileId,
        following: settings.followed.includes(profileId),
        muted: settings.muted.includes(profileId),
      });
    }
  };

  const shouldUseNativePageResults = (profileId: string | null): boolean => {
    return profileId !== null || settings.feedMode !== "following-only";
  };

  const ensureFeed = () => {
    const key = makeFeedKey(settings.feedMode, settings);
    if (key === feedKey) return;

    feedKey = key;
    displayedResult = null;
    currentPage = 1;

    if (shouldUseNativePageResults(getCurrentProfileId())) {
      throw new Error("This filter combination uses the website's native review list.");
    }
    feed = new FollowingOnlyFeed(api, settings.followed, contentFilter);
  };

  const loadPage = async (page: number) => {
    if (!isReviewListPage() || !useCustomResults || busy) return;

    const generation = ++requestGeneration;
    busy = true;
    status = "Requesting reviews…";
    renderState();

    let activeFeed: FollowingOnlyFeed | null = null;
    try {
      ensureFeed();
      activeFeed = feed;
      if (!activeFeed) return;

      const result = await activeFeed.getPage(page);
      if (generation !== requestGeneration || activeFeed !== feed) return;
      currentPage = page;
      displayedResult = result;
      const skipped = result.unavailableStreams ?? 0;
      const warning = skipped
        ? ` ${skipped} followed user${skipped === 1 ? " was" : "s were"} unavailable.`
        : "";
      status = result.reviews.length
        ? `Collected ${result.totalCollected} matching reviews${result.hasNext ? "; another page is available." : "; no further page is available."}${warning}`
        : skipped
          ? `No matching reviews were returned.${warning}`
          : "No matching reviews were found.";
    } catch (error) {
      if (generation !== requestGeneration) return;
      status = error instanceof Error ? error.message : "The feed request failed.";
      console.error("[Asymptote] Feed error", error);
    } finally {
      if (generation === requestGeneration) {
        busy = false;
        renderState();
      }
    }
  };

  const selectNativeResults = (profileId: string | null): boolean => {
    if (!shouldUseNativePageResults(profileId)) return false;

    const desiredFilter = getReviewSourceFilter(contentFilter);
    const currentUrl = new URL(location.href);
    const queryFilter = currentUrl.searchParams.get("filter");
    const pageFilter = api.getNativeParameters().filter;
    const effectiveFilter = (queryFilter ?? pageFilter)?.toLowerCase() ?? null;
    const alreadyMatches = desiredFilter === "all"
      ? effectiveFilter === null || effectiveFilter === "all"
      : effectiveFilter === desiredFilter;

    if (!alreadyMatches) {
      currentUrl.searchParams.set("filter", desiredFilter);
      currentUrl.searchParams.set("perPage", String(DISPLAY_PAGE_SIZE));
      currentUrl.searchParams.set("sortBy", api.getNativeParameters().sortBy || "created_at");
      currentUrl.searchParams.delete("page");
      if (!nativeNavigationPending) {
        nativeNavigationPending = true;
        window.location.assign(currentUrl.toString());
      }
    }

    return true;
  };

  const applyCurrentSelection = async () => {
    resetFeedState();
    const profileId = getCurrentProfileId();
    const nativeApplied = selectNativeResults(profileId);

    useCustomResults = !nativeApplied;
    status = nativeApplied
      ? contentFilter === "all"
        ? "Showing all reviews from the website."
        : contentFilter === "reviews-only"
          ? "Showing the website's Reviews Only results."
          : "Showing the website's Long Reviews Only results."
      : "Requesting reviews…";
    renderState();
    if (useCustomResults) await loadPage(1);
  };

  const toggleFollowing = async (userId: string) => {
    try {
      if (settings.followed.includes(userId)) {
        settings = await removeFollowing(userId);
      } else {
        settings = await addFollowing(userId);
      }

      status = settings.followed.includes(userId)
        ? `Following user ${userId}.`
        : `Unfollowed user ${userId}.`;

      if (isGlobalPage() && settings.feedMode === "following-only") {
        resetFeedState();
        useCustomResults = true;
        await loadPage(1);
      } else {
        renderState();
      }
    } catch (error) {
      status = error instanceof Error ? error.message : "Could not update the following list.";
      renderState();
    }
  };

  const toggleMuted = async (userId: string) => {
    try {
      if (settings.muted.includes(userId)) {
        settings = await removeMuted(userId);
      } else {
        settings = await addMuted(userId);
      }

      status = settings.muted.includes(userId)
        ? `Muted user ${userId}. Their reviews are hidden on the homepage and in Exclude Muted.`
        : `Unmuted user ${userId}.`;

      renderState();
    } catch (error) {
      status = error instanceof Error ? error.message : "Could not update the muted list.";
      renderState();
    }
  };

  const reviewsPageCallbacks: ReviewsPageCallbacks = {
    onModeChange: async (mode) => {
      settings = await saveSettings({ ...settings, feedMode: mode });
      await applyCurrentSelection();
    },
    onContentFilterChange: async (filter) => {
      contentFilter = filter;
      if (isGlobalPage() && settings.feedMode === "following-only") {
        const targetUrl = new URL(location.href);
        const sourceFilter = getReviewSourceFilter(filter);
        if (sourceFilter === "all") targetUrl.searchParams.delete("filter");
        else targetUrl.searchParams.set("filter", sourceFilter);
        targetUrl.searchParams.set("perPage", String(DISPLAY_PAGE_SIZE));
        targetUrl.searchParams.set("sortBy", api.getNativeParameters().sortBy || "created_at");
        targetUrl.searchParams.delete("page");
        if (targetUrl.toString() !== location.href && !nativeNavigationPending) {
          nativeNavigationPending = true;
          window.location.assign(targetUrl.toString());
          return;
        }
      }
      await applyCurrentSelection();
    },
    onPageChange: async (page) => {
      if (!busy && useCustomResults && page >= 1) await loadPage(page);
    },
    onRefresh: async () => {
      if (busy || !useCustomResults || settings.feedMode !== "following-only") return;
      resetFeedState();
      await loadPage(1);
    },
    onFollowToggle: toggleFollowing,
    onMuteToggle: toggleMuted,
  };

  const mountInlineReviewsPage = (): boolean => {
    if (!isReviewListPage()) return false;
    if (reviewsPage?.isMounted()) return true;

    reviewsPage?.destroy();
    reviewsPage = null;

    try {
      reviewsPage = mountReviewsPage(reviewsPageCallbacks, {
        showFeedMode: isGlobalPage(),
      });
      return true;
    } catch (error) {
      console.debug("[Asymptote] Reviews page is not ready to mount yet.", error);
      return false;
    }
  };

  const mountHomeRecentReviewsFilter = (): boolean => {
    if (!isHomePage()) {
      homeRecentReviewsFilter?.destroy();
      homeRecentReviewsFilter = null;
      return false;
    }

    if (homeRecentReviewsFilter?.isMounted()) {
      homeRecentReviewsFilter.update(settings.muted);
      return true;
    }

    homeRecentReviewsFilter?.destroy();
    homeRecentReviewsFilter = null;
    try {
      homeRecentReviewsFilter = mountHomeRecentReviewsMutedFilter(settings.muted);
      return true;
    } catch (error) {
      console.debug("[Asymptote] Homepage recent reviews are not ready yet.", error);
      return false;
    }
  };

  const getLevelReviewsState = () => ({
    mode: settings.levelFeedMode,
    contentFilter: levelContentFilter,
    muted: settings.muted,
  });

  const mountLevelReviewsFilter = (): boolean => {
    if (levelReviewsFilter?.isMounted()) return true;

    levelReviewsFilter?.destroy();
    levelReviewsFilter = null;
    try {
      levelReviewsFilter = mountLevelReviewsMutedFilter(
        getLevelReviewsState(),
        async (mode) => {
          settings = await setLevelFeedMode(mode);
        },
        (filter) => {
          if (filter === levelContentFilter) return;

          const sourceFilter = getReviewSourceFilter(filter);
          const targetUrl = new URL(location.href);
          if (sourceFilter === "all") targetUrl.searchParams.delete("filter");
          else targetUrl.searchParams.set("filter", sourceFilter);
          targetUrl.searchParams.delete("page");

          try {
            sessionStorage.setItem(
              LEVEL_REVIEW_FILTER_NAVIGATION_KEY,
              JSON.stringify({ pathname: location.pathname, filter: sourceFilter }),
            );
          } catch (error) {
            console.error("[Asymptote] Could not prepare the level reviews filter navigation.", error);
            return;
          }

          window.location.assign(targetUrl.toString());
        },
      );
      return true;
    } catch (error) {
      console.debug("[Asymptote] Level reviews section is not ready yet.", error);
      return false;
    }
  };

  const mountInlineProfileControls = (): boolean => {
    const profileId = getCurrentProfileId();
    if (!profileId) {
      profileControls?.destroy();
      profileControls = null;
      return false;
    }

    if (profileControls?.isMounted()) return true;
    profileControls?.destroy();
    profileControls = null;

    try {
      profileControls = mountProfileControls(
        {
          userId: profileId,
          following: settings.followed.includes(profileId),
          muted: settings.muted.includes(profileId),
        },
        {
          onFollowToggle: toggleFollowing,
          onMuteToggle: toggleMuted,
        },
      );
      return true;
    } catch (error) {
      console.debug("[Asymptote] Profile controls are not ready to mount yet.", error);
      return false;
    }
  };

  const removeSavedListUser = async (
    mode: "following" | "muted",
    userId: string,
  ): Promise<void> => {
    try {
      settings = mode === "following"
        ? await removeFollowing(userId)
        : await removeMuted(userId);

      usersPage?.update({
        followed: settings.followed,
        muted: settings.muted,
        onRemoveUser: removeSavedListUser,
      });
      renderState();
    } catch (error) {
      status = error instanceof Error
        ? error.message
        : `Could not ${mode === "following" ? "unfollow" : "unmute"} user ${userId}.`;
      renderState();
      throw error;
    }
  };

  const mountManagedUsersPage = (): boolean => {
    if (!isUsersPage(location.pathname)) {
      usersPage?.destroy();
      usersPage = null;
      return false;
    }

    if (usersPage) {
      usersPage.update({
        followed: settings.followed,
        muted: settings.muted,
        onRemoveUser: removeSavedListUser,
      });
      return usersPage.isMounted();
    }

    try {
      usersPage = mountUsersPage(new SiteApi(location.href), {
        followed: settings.followed,
        muted: settings.muted,
        onRemoveUser: removeSavedListUser,
      });
      return usersPage.isMounted();
    } catch (error) {
      console.debug("[Asymptote] Users page is not ready to mount yet.", error);
      return false;
    }
  };

  const refreshAfterInertiaRender = (forceRender = false) => {
    const currentUrl = location.href;
    const urlChanged = currentUrl !== lastHandledUrl;
    if (urlChanged) {
      lastHandledUrl = currentUrl;
      nativeNavigationPending = false;
    }

    const nextLevelReviewsPath = isLevelReviewsPage(location.pathname) ? location.pathname : "";
    if (nextLevelReviewsPath !== activeLevelReviewsPath) {
      activeLevelReviewsPath = nextLevelReviewsPath;
      if (nextLevelReviewsPath) levelContentFilter = "all";
    }

    const profileId = getCurrentProfileId();
    const profileRefreshRoute = isUserProfilePage(location.pathname)
      ? location.pathname
      : "";
    if (profileRefreshRoute && profileId
      && (urlChanged || profileRefreshRoute !== lastProfileRefreshRoute)) {
      lastProfileRefreshRoute = profileRefreshRoute;
      void api.refreshUserProfileFromCurrentPage(profileId).catch((error) => {
        console.warn(`[Asymptote] Could not refresh profile ${profileId} on visit.`, error);
      });
    } else if (!profileRefreshRoute) {
      lastProfileRefreshRoute = "";
    }

    if (isUsersPage(location.pathname)) mountManagedUsersPage();
    else if (usersPage) {
      usersPage.destroy();
      usersPage = null;
    }

    if (isHomePage()) mountHomeRecentReviewsFilter();
    else {
      homeRecentReviewsFilter?.destroy();
      homeRecentReviewsFilter = null;
    }

    if (isLevelMainPage(location.pathname)) {
      if (levelRecentReviewsFilter) levelRecentReviewsFilter.refresh();
      else levelRecentReviewsFilter = mountLevelRecentReviewsMutedFilter(settings.muted);
    } else if (levelRecentReviewsFilter) {
      levelRecentReviewsFilter.destroy();
      levelRecentReviewsFilter = null;
    }

    if (isLevelReviewsPage(location.pathname)) mountLevelReviewsFilter();
    else {
      levelReviewsFilter?.destroy();
      levelReviewsFilter = null;
    }

    if (profileId && isUserControlsPage(location.pathname)) {
      mountInlineProfileControls();
    } else {
      profileControls?.destroy();
      profileControls = null;
    }

    if (!isReviewListPage()) {
      if (reviewsPage) {
        reviewsPage.destroy();
        reviewsPage = null;
      }
      wasOnReviewListPage = false;
      if (forceRender || urlChanged) renderState();
      return;
    }

    const enteredReviewListPage = !wasOnReviewListPage;
    wasOnReviewListPage = true;

    const nextApi = new SiteApi(location.href);
    const nextParametersKey = JSON.stringify(nextApi.getNativeParameters());
    const nativeParametersChanged = nextParametersKey !== nativeParametersKey;
    if (enteredReviewListPage || nativeParametersChanged || urlChanged) {
      api = nextApi;
      nativeParametersKey = nextParametersKey;
    }
    if (nativeParametersChanged) {
      contentFilter = getReviewContentFilter(nextApi.getNativeParameters().filter);
    }
    if (nativeParametersChanged || enteredReviewListPage) resetFeedState();

    const needsMount = !reviewsPage?.isMounted();
    if (needsMount) mountInlineReviewsPage();

    if (!reviewsPage?.isMounted()) return;

    const nativeApplied = selectNativeResults(profileId);
    useCustomResults = !nativeApplied;

    if (useCustomResults) {
      if (enteredReviewListPage || nativeParametersChanged || needsMount || !displayedResult) {
        void loadPage(1);
      } else if (forceRender || urlChanged) {
        renderState();
      }
    } else {
      if (displayedResult || busy) resetFeedState();
      status = contentFilter === "all"
        ? "Showing all reviews from the website."
        : contentFilter === "reviews-only"
          ? "Showing the website's Reviews Only results."
          : "Showing the website's Long Reviews Only results.";
      if (needsMount || forceRender || urlChanged || nativeParametersChanged) renderState();
    }
  };

  let pageDomObserver: MutationObserver | null = null;
  let refreshFrame: number | null = null;
  let routePollTimer: number | null = null;
  let forceRenderPending = false;

  const scheduleRefresh = (forceRender = false) => {
    forceRenderPending ||= forceRender;
    if (refreshFrame !== null) return;

    refreshFrame = window.requestAnimationFrame(() => {
      refreshFrame = null;
      const shouldForceRender = forceRenderPending;
      forceRenderPending = false;
      sitePreferences?.refresh();
      refreshAfterInertiaRender(shouldForceRender);
    });
  };

  pageDomObserver = new MutationObserver(() => scheduleRefresh(false));
  pageDomObserver.observe(document, {
    childList: true,
    characterData: true,
    subtree: true,
  });

  const inertiaEvents = [
    "inertia:navigate",
    "inertia:success",
    "inertia:finish",
  ];
  const onInertiaNavigate = () => scheduleRefresh(true);
  for (const eventName of inertiaEvents) {
    document.addEventListener(eventName, onInertiaNavigate);
    window.addEventListener(eventName, onInertiaNavigate);
  }

  const onPopState = () => scheduleRefresh(true);
  const onPageShow = () => scheduleRefresh(true);
  const onHashChange = () => scheduleRefresh(true);
  const onVisibilityChange = () => {
    if (!document.hidden) scheduleRefresh(true);
  };
  window.addEventListener("popstate", onPopState);
  window.addEventListener("pageshow", onPageShow);
  window.addEventListener("hashchange", onHashChange);
  document.addEventListener("visibilitychange", onVisibilityChange);

  routePollTimer = window.setInterval(() => {
    const routeChanged = location.href !== lastHandledUrl;
    const reviewsNeedMount = isReviewListPage() && !reviewsPage?.isMounted();
    const profileNeedsControls = isUserControlsPage(location.pathname) && !profileControls?.isMounted();
    const homeReviewsNeedFilter = isHomePage() && !homeRecentReviewsFilter?.isMounted();
    const levelReviewsNeedFilter = isLevelReviewsPage(location.pathname) && !levelReviewsFilter?.isMounted();
    const usersNeedMount = isUsersPage(location.pathname) && !usersPage?.isMounted();
    if (routeChanged || reviewsNeedMount || profileNeedsControls || homeReviewsNeedFilter || levelReviewsNeedFilter || usersNeedMount) {
      if (routeChanged) {
        console.debug("[Asymptote] Detected site navigation:", location.href);
      }
      scheduleRefresh(true);
    }
  }, 350);

  const stopWatching = watchSettings((newSettings) => {
    if (JSON.stringify(newSettings) === JSON.stringify(settings)) return;
    settings = newSettings;
    sitePreferences?.update({ secondaryScores: settings.secondaryScores, reputation: settings.reputation });
    homeRecentReviewsFilter?.update(settings.muted);
    levelReviewsFilter?.update(getLevelReviewsState());
    usersPage?.update({
      followed: settings.followed,
      muted: settings.muted,
      onRemoveUser: removeSavedListUser,
    });
    if (isGlobalPage()) {
      void applyCurrentSelection();
    } else {
      renderState();
    }
  });

  scheduleRefresh(true);

  const cleanup = () => {
    pageDomObserver?.disconnect();
    if (refreshFrame !== null) {
      window.cancelAnimationFrame(refreshFrame);
      refreshFrame = null;
    }
    if (routePollTimer !== null) {
      window.clearInterval(routePollTimer);
      routePollTimer = null;
    }
    for (const eventName of inertiaEvents) {
      document.removeEventListener(eventName, onInertiaNavigate);
      window.removeEventListener(eventName, onInertiaNavigate);
    }
    window.removeEventListener("popstate", onPopState);
    window.removeEventListener("pageshow", onPageShow);
    window.removeEventListener("hashchange", onHashChange);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    stopWatching();
    sitePreferences?.destroy();
    reviewsPage?.destroy();
    profileControls?.destroy();
    homeRecentReviewsFilter?.destroy();
    levelReviewsFilter?.destroy();
    levelRecentReviewsFilter?.destroy();
    usersPage?.destroy();
    usersPage = null;
    reviewSubmissionEnhancement.destroy();
  };

  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    cleanup();
  });
}
