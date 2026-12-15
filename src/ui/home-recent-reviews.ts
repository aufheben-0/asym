export const REVIEW_CARD_SELECTOR =
  ".y.items-center.rounded-lg.shadow.bg-ui-900.p-2.relative.z-0";
type OriginalVisibility = {
  hidden: boolean;
  display: string;
  displayPriority: string;
};

export interface HomeRecentReviewsMutedFilterController {
  update(mutedUserIds: string[]): void;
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

function findRecentLevelReviewsList(): HTMLElement | null {
  const headings = Array.from(document.querySelectorAll<HTMLElement>("h2, h3"));

  for (const heading of headings) {
    if (heading.textContent?.trim() !== "Recent Level Reviews") continue;

    const list = heading.parentElement?.nextElementSibling;
    if (!(list instanceof HTMLElement)) continue;
    if (!list.classList.contains("y") || !list.classList.contains("space-y-2")) continue;
    if (!list.querySelector(REVIEW_CARD_SELECTOR)) continue;
    return list;
  }

  return null;
}

export function getAuthorId(card: HTMLElement): string | null {
  for (const link of card.querySelectorAll<HTMLAnchorElement>('a[href*="/user/"]')) {
    const userId = getUserIdFromHref(link.getAttribute("href") ?? link.href);
    if (userId) return userId;
  }
  return null;
}

export function mountHomeRecentReviewsMutedFilter(
  initialMutedUserIds: string[],
): HomeRecentReviewsMutedFilterController {
  const list = findRecentLevelReviewsList();
  if (!list) {
    throw new Error("Could not locate the homepage Recent Level Reviews list.");
  }

  const originalVisibility = new WeakMap<HTMLElement, OriginalVisibility>();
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
    for (const item of Array.from(list.children)) {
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

  const observer = new MutationObserver(apply);
  observer.observe(list, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["href"],
  });

  apply();

  return {
    update(nextMutedUserIds) {
      mutedUserIds = new Set(nextMutedUserIds.map(String));
      apply();
    },
    isMounted() {
      return list.isConnected;
    },
    destroy() {
      observer.disconnect();
      for (const item of Array.from(list.children)) {
        if (item instanceof HTMLElement) restore(item);
      }
    },
  };
}
