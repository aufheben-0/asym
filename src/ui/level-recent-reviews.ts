import { REVIEW_CARD_SELECTOR, getAuthorId } from "./home-recent-reviews";

type OriginalVisibility = {
  hidden: boolean;
  display: string;
  displayPriority: string;
};

export interface LevelRecentReviewsMutedFilterController {
  update(mutedUserIds: string[]): void;
  refresh(): void;
  destroy(): void;
}

function findRecentReviewsContainer(): HTMLElement | null {
  for (const heading of document.querySelectorAll<HTMLElement>("h2")) {
    if (heading.textContent?.trim() !== "Recent Reviews") continue;
    const container = heading.parentElement?.parentElement;
    if (container) return container;
  }
  return null;
}

export function mountLevelRecentReviewsMutedFilter(
  initialMutedUserIds: string[],
): LevelRecentReviewsMutedFilterController {
  const originalVisibility = new Map<HTMLElement, OriginalVisibility>();
  let mutedUserIds = new Set(initialMutedUserIds.map(String));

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
    for (const item of Array.from(originalVisibility.keys())) {
      if (!item.isConnected) originalVisibility.delete(item);
    }

    const container = findRecentReviewsContainer();
    if (!container) return;

    for (const item of Array.from(container.children)) {
      if (!(item instanceof HTMLElement)) continue;

      const card = item.matches(REVIEW_CARD_SELECTOR)
        ? item
        : item.querySelector<HTMLElement>(REVIEW_CARD_SELECTOR);
      if (!card) continue;

      const authorId = getAuthorId(card);
      const shouldHide = authorId !== null && mutedUserIds.has(authorId);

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

  apply();

  return {
    update(nextMutedUserIds) {
      mutedUserIds = new Set(nextMutedUserIds.map(String));
      apply();
    },
    refresh: apply,
    destroy() {
      for (const item of Array.from(originalVisibility.keys())) restore(item);
    },
  };
}
