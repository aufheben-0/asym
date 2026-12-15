import type { LevelFeedMode } from "../shared-types";
import type { ReviewContentFilter } from "../utils/reviews";
import { createDropdownWidget } from "./reviews-page";

const REVIEW_CARD_SELECTOR =
  ".y.items-center.rounded-lg.shadow.bg-ui-900.p-2.relative.z-0";
const DROPDOWN_SELECTOR = ".relative.select-none.cursor-pointer";
const DIRECTION_PATTERN = /ascending|descending/i;

const MODE_LABELS: Record<LevelFeedMode, string> = {
  all: "Include Muted",
  "exclude-muted": "Exclude Muted",
};

const CONTENT_FILTER_LABELS: Record<ReviewContentFilter, string> = {
  all: "All",
  "reviews-only": "Reviews Only",
  "long-reviews-only": "Long Reviews Only",
};

type OriginalVisibility = {
  hidden: boolean;
  display: string;
  displayPriority: string;
};

export interface LevelReviewsMutedFilterState {
  mode: LevelFeedMode;
  contentFilter: ReviewContentFilter;
  muted: string[];
}

export interface LevelReviewsMutedFilterController {
  update(state: LevelReviewsMutedFilterState): void;
  isMounted(): boolean;
  destroy(): void;
}

function getUserIdFromHref(href: string): string | null {
  try {
    const url = new URL(href, location.origin);
    if (url.origin !== location.origin) return null;
    const match = url.pathname.match(/^\/user\/([^/]+)\/?$/);
    return match ? decodeURIComponent(match[1]!) : null;
  } catch {
    return null;
  }
}

function getAuthorId(card: HTMLElement): string | null {
  for (const link of card.querySelectorAll<HTMLAnchorElement>('a[href*="/user/"]')) {
    const userId = getUserIdFromHref(link.getAttribute("href") ?? link.href);
    if (userId) return userId;
  }
  return null;
}

function findReviewsSection(): { box: HTMLElement; row: HTMLElement } | null {
  for (const heading of document.querySelectorAll<HTMLElement>("h2")) {
    if (heading.textContent?.trim() !== "Reviews") continue;
    const row = heading.parentElement;
    const box = row?.parentElement;
    const hasDirectionDropdown = row && Array.from(
      row.querySelectorAll<HTMLElement>(DROPDOWN_SELECTOR),
    ).some((element) => DIRECTION_PATTERN.test(element.textContent ?? ""));
    if (row && box && hasDirectionDropdown) return { box, row };
  }
  return null;
}

export function mountLevelReviewsMutedFilter(
  initialState: LevelReviewsMutedFilterState,
  onModeChange: (mode: LevelFeedMode) => void | Promise<void>,
  onContentFilterChange: (filter: ReviewContentFilter) => void,
): LevelReviewsMutedFilterController {
  const section = findReviewsSection();
  if (!section) {
    throw new Error("Could not locate the level Reviews section.");
  }
  const { box, row } = section;

  const dropdowns = Array.from(row.querySelectorAll<HTMLElement>(DROPDOWN_SELECTOR));
  const directionDropdown = dropdowns.find((element) =>
    DIRECTION_PATTERN.test(element.textContent ?? ""),
  );
  const directionGroup = directionDropdown?.parentElement;
  const controlsRow = directionGroup?.parentElement;
  if (!directionDropdown || !directionGroup || !controlsRow) {
    throw new Error("Could not locate the level reviews sort direction control.");
  }
  const nativeFilterControl = dropdowns.find((element) => {
    const menu = element.querySelector<HTMLElement>(".dropdown");
    if (!menu) return false;
    const labels = Array.from(menu.children).map((child) =>
      child.textContent?.trim().toLowerCase() ?? "",
    );
    return labels.includes("all") && labels.includes("reviews only");
  }) ?? null;
  const nativeFilterGroup = nativeFilterControl
    ? Array.from(controlsRow.children).find((element) =>
        element instanceof HTMLElement && element.contains(nativeFilterControl),
      ) as HTMLElement | undefined
    : undefined;
  const nativeFilterOriginalVisibility = nativeFilterGroup
    ? {
        hidden: nativeFilterGroup.hidden,
        display: nativeFilterGroup.style.getPropertyValue("display"),
        displayPriority: nativeFilterGroup.style.getPropertyPriority("display"),
      }
    : null;
  if (nativeFilterGroup) {
    nativeFilterGroup.style.setProperty("display", "none", "important");
  }

  const template = nativeFilterControl ??
    dropdowns.find((element) => element !== directionDropdown) ?? directionDropdown;

  const originalVisibility = new WeakMap<HTMLElement, OriginalVisibility>();
  let mode = initialState.mode;
  let contentFilter = initialState.contentFilter;
  let mutedUserIds = new Set(initialState.muted.map(String));

  const contentFilterWidget = createDropdownWidget<ReviewContentFilter>(
    template,
    nativeFilterGroup?.className ?? directionGroup.className,
    "asymptoteLevelContentFilter",
    "Level reviews content filter",
    "Level reviews content filter",
    (Object.entries(CONTENT_FILTER_LABELS) as [ReviewContentFilter, string][]).map(([value, label]) => ({
      value,
      label,
    })),
    (value) => {
      contentFilter = value;
      contentFilterWidget.label.textContent = CONTENT_FILTER_LABELS[value];
      try {
        onContentFilterChange(value);
      } catch (error) {
        console.error("[Asymptote] Could not change the level reviews content filter.", error);
      }
    },
  );
  contentFilterWidget.group.dataset.asymptoteLevelContentFilterGroup = "true";
  contentFilterWidget.label.textContent = CONTENT_FILTER_LABELS[contentFilter];
  if (nativeFilterGroup) controlsRow.insertBefore(contentFilterWidget.group, nativeFilterGroup);
  else controlsRow.insertBefore(contentFilterWidget.group, directionGroup);

  const widget = createDropdownWidget<LevelFeedMode>(
    template,
    directionGroup.className,
    "asymptoteLevelFeedControl",
    "Level reviews feed filter",
    "Level reviews feed filter",
    (Object.entries(MODE_LABELS) as [LevelFeedMode, string][]).map(([value, label]) => ({
      value,
      label,
    })),
    (value) => {
      mode = value;
      apply();
      try {
        const result = onModeChange(value);
        if (result instanceof Promise) {
          void result.catch((error) => {
            console.error("[Asymptote] Could not save the level reviews filter.", error);
          });
        }
      } catch (error) {
        console.error("[Asymptote] Could not save the level reviews filter.", error);
      }
    },
  );
  widget.group.dataset.asymptoteLevelFeedControlGroup = "true";
  widget.label.textContent = MODE_LABELS[mode];
  controlsRow.insertBefore(widget.group, directionGroup);

  const restore = (item: HTMLElement) => {
    const original = originalVisibility.get(item);
    if (!original) return;

    item.hidden = original.hidden;
    if (original.display) {
      item.style.setProperty("display", original.display, original.displayPriority);
    } else {
      item.style.removeProperty("display");
    }
    originalVisibility.delete(item);
  };

  const apply = () => {
    const enabled = mode === "exclude-muted";
    for (const item of Array.from(box.children)) {
      if (!(item instanceof HTMLElement)) continue;

      const card = item.matches(REVIEW_CARD_SELECTOR)
        ? item
        : item.querySelector<HTMLElement>(REVIEW_CARD_SELECTOR);
      if (!card) continue;

      const authorId = getAuthorId(card);
      const shouldHide = enabled && authorId !== null && mutedUserIds.has(authorId);

      if (!shouldHide) {
        restore(item);
        continue;
      }

      if (!originalVisibility.has(item)) {
        originalVisibility.set(item, {
          hidden: item.hidden,
          display: item.style.getPropertyValue("display"),
          displayPriority: item.style.getPropertyPriority("display"),
        });
      }

      item.hidden = true;
      item.style.setProperty("display", "none", "important");
    }
  };

  const observer = new MutationObserver(apply);
  observer.observe(box, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["href"],
  });

  apply();

  return {
    update(nextState) {
      if (nextState.mode !== mode) {
        mode = nextState.mode;
        widget.label.textContent = MODE_LABELS[mode];
        widget.close();
      }
      if (nextState.contentFilter !== contentFilter) {
        contentFilter = nextState.contentFilter;
        contentFilterWidget.label.textContent = CONTENT_FILTER_LABELS[contentFilter];
        contentFilterWidget.close();
      }
      mutedUserIds = new Set(nextState.muted.map(String));
      apply();
    },
    isMounted() {
      return box.isConnected && widget.group.isConnected && contentFilterWidget.group.isConnected;
    },
    destroy() {
      observer.disconnect();
      for (const item of Array.from(box.children)) {
        if (item instanceof HTMLElement) restore(item);
      }
      widget.group.remove();
      contentFilterWidget.group.remove();
      if (nativeFilterGroup && nativeFilterOriginalVisibility) {
        nativeFilterGroup.hidden = nativeFilterOriginalVisibility.hidden;
        if (nativeFilterOriginalVisibility.display) {
          nativeFilterGroup.style.setProperty(
            "display",
            nativeFilterOriginalVisibility.display,
            nativeFilterOriginalVisibility.displayPriority,
          );
        } else {
          nativeFilterGroup.style.removeProperty("display");
        }
      }
    },
  };
}
