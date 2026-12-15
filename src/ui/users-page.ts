import { getPaginationItems } from "../utils/pagination";
import type { SiteApi } from "../site/api";
import { SITE_ORIGIN, USER_PROFILE_REQUEST_CONCURRENCY } from "../config/site";
import { mapWithConcurrency } from "../utils/async";

type UserRecord = Record<string, unknown>;
type UserListMode = "following" | "muted";

export interface UsersPageSettings {
  followed: string[];
  muted: string[];
  onRemoveUser: (mode: UserListMode, userId: string) => Promise<void>;
}

export interface UsersPageController {
  update(settings: UsersPageSettings): void;
  isMounted(): boolean;
  destroy(): void;
}

const USER_LIST_MODE_PARAM = "asymptoteSort";
const DEFAULT_USERS_PAGE_SIZE = 12;
const MIN_USERS_PAGE_SIZE = 1;
const MAX_USERS_PAGE_SIZE = 36;
const CUSTOM_UI_ATTRIBUTE = "data-asymptote-users-custom-ui";
const CUSTOM_CARD_ATTRIBUTE = "data-asymptote-user-list-card";
const NATIVE_HIDDEN_ATTRIBUTE = "data-asymptote-users-native-hidden";
const SAVED_LIST_CONTROLS_ATTRIBUTE = "data-asymptote-users-saved-list-controls";
const SAVED_LIST_TITLE_ATTRIBUTE = "data-asymptote-users-original-title";
const SAVED_LIST_BREADCRUMB_ATTRIBUTE = "data-asymptote-users-original-breadcrumb";
const SAVED_LIST_BREADCRUMB_HREF_ATTRIBUTE = "data-asymptote-users-original-breadcrumb-href";
const STYLE_ID = "asymptote-users-page-style";
const BLANK_AVATAR_SRC = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";

function asRecord(value: unknown): UserRecord {
  return value && typeof value === "object" ? value as UserRecord : {};
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function currentMode(): UserListMode | null {
  const value = new URL(location.href).searchParams.get(USER_LIST_MODE_PARAM);
  return value === "following" || value === "muted" ? value : null;
}

function currentPage(): number {
  const value = Number(new URL(location.href).searchParams.get("page") ?? "1");
  return Number.isInteger(value) && value > 0 ? value : 1;
}

function currentPageSize(): number {
  const value = Number(new URL(location.href).searchParams.get("perPage"));
  return Number.isInteger(value) && value >= 1
    ? value
    : DEFAULT_USERS_PAGE_SIZE;
}

function currentSortDirection(api: SiteApi): "asc" | "desc" {
  const value = new URL(location.href).searchParams.get("sortDir");
  if (value === "asc" || value === "desc") return value;
  return api.getNativeParameters().sortDir;
}

function updateUrl(
  mode: UserListMode | null,
  page = 1,
  push = true,
  pageSize?: number,
  sortDirection?: "asc" | "desc",
): void {
  const url = new URL(location.href);
  if (mode) {
    url.searchParams.set(USER_LIST_MODE_PARAM, mode);
    url.searchParams.delete("sortBy");
    if (!url.searchParams.has("perPage")) {
      url.searchParams.set("perPage", String(DEFAULT_USERS_PAGE_SIZE));
    }
  } else {
    url.searchParams.delete(USER_LIST_MODE_PARAM);
  }
  if (pageSize !== undefined) url.searchParams.set("perPage", String(pageSize));
  if (sortDirection) url.searchParams.set("sortDir", sortDirection);

  if (mode === "following" || mode === null) {
    url.searchParams.delete("page");
  } else {
    url.searchParams.set("page", String(Math.max(1, page)));
  }

  const next = `${url.pathname}${url.search}${url.hash}`;
  if (push) history.pushState(history.state, "", next);
  else history.replaceState(history.state, "", next);
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    [${NATIVE_HIDDEN_ATTRIBUTE}="true"] { display: none !important; }
    [${CUSTOM_UI_ATTRIBUTE}] { box-sizing: border-box; }
    [${CUSTOM_CARD_ATTRIBUTE}] { min-width: 0; }
  `;
  (document.head ?? document.documentElement).append(style);
}

function isUserGrid(element: HTMLElement): boolean {
  return element.classList.contains("grid")
    && element.classList.contains("grid-cols-1")
    && element.classList.contains("md:grid-cols-2")
    && element.classList.contains("lg:grid-cols-3");
}

const NATIVE_USER_CARD_SELECTOR = ".x.pane.transition.shadow.hover\\:shadow-lg.hover\\:bg-opacity-75";

function isNativeUserCard(node: Element): boolean {
  return node.matches(NATIVE_USER_CARD_SELECTOR)
    || Array.from(node.children).some((child) => child.matches(NATIVE_USER_CARD_SELECTOR));
}

function findUserGrid(): HTMLElement | null {
  return Array.from(document.querySelectorAll<HTMLElement>("div.grid"))
    .find((element) => isUserGrid(element)
      && Array.from(element.children).some((child) => isNativeUserCard(child))) ?? null;
}

function findSortMenu(): HTMLElement | null {
  for (const menu of document.querySelectorAll<HTMLElement>(".dropdown")) {
    const labels = Array.from(menu.children).map((child) => normalizeText(child.textContent));
    if (labels.includes("id") && labels.includes("name") && labels.includes("credits")
      && labels.includes("created date")) return menu;
  }
  return null;
}

function findSortWrapper(menu: HTMLElement): HTMLElement | null {
  return menu.closest<HTMLElement>(".relative.select-none.cursor-pointer");
}

function findSortControlGroup(menu: HTMLElement): HTMLElement | null {
  const group = findSortWrapper(menu)?.parentElement;
  return group instanceof HTMLElement
    && group.classList.contains("flex")
    && group.classList.contains("space-x-2")
    && group.classList.contains("items-center")
    ? group
    : null;
}

function findDirectionWrapper(menu: HTMLElement): HTMLElement | null {
  const sortWrapper = findSortWrapper(menu);
  const controls = sortWrapper?.closest<HTMLElement>(".flex.flex-wrap");
  if (!controls) return null;
  const groups = Array.from(controls.children).filter(
    (child): child is HTMLElement => child instanceof HTMLElement
      && child.classList.contains("flex")
      && child.classList.contains("space-x-2"),
  );
  const sortGroup = findSortControlGroup(menu);
  return groups.find((group) => group !== sortGroup
    && /ascending|descending/i.test(group.textContent ?? "")) ?? groups[1] ?? null;
}

function findUsersHeading(): HTMLElement | null {
  return document.querySelector<HTMLElement>("h2.font-bold.text-2xl");
}

function syncSavedListHeading(mode: UserListMode | null): void {
  const heading = findUsersHeading();
  if (!heading) return;

  if (mode) {
    if (!heading.hasAttribute(SAVED_LIST_TITLE_ATTRIBUTE)) {
      heading.setAttribute(SAVED_LIST_TITLE_ATTRIBUTE, heading.textContent ?? "Users");
    }
    const nextTitle = mode === "muted" ? "Muted" : "Following";
    if (heading.textContent !== nextTitle) heading.textContent = nextTitle;
  } else if (heading.hasAttribute(SAVED_LIST_TITLE_ATTRIBUTE)) {
    const originalTitle = heading.getAttribute(SAVED_LIST_TITLE_ATTRIBUTE) ?? "Users";
    if (heading.textContent !== originalTitle) heading.textContent = originalTitle;
    heading.removeAttribute(SAVED_LIST_TITLE_ATTRIBUTE);
  }
}

function syncSavedListBreadcrumb(mode: UserListMode | null): void {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>(
    `a[href], a[${SAVED_LIST_BREADCRUMB_ATTRIBUTE}]`,
  ));

  for (const link of links) {
    const alreadyManaged = link.hasAttribute(SAVED_LIST_BREADCRUMB_ATTRIBUTE);
    let isUsersLink = alreadyManaged;
    if (!isUsersLink && normalizeText(link.textContent) === "member list") {
      try {
        const url = new URL(link.href, location.origin);
        isUsersLink = url.origin === location.origin
          && url.pathname.replace(/\/$/, "") === "/users";
      } catch {
        isUsersLink = false;
      }
    }
    if (!isUsersLink) continue;

    if (mode) {
      if (!alreadyManaged) {
        link.setAttribute(SAVED_LIST_BREADCRUMB_ATTRIBUTE, link.textContent ?? "Member List");
        link.setAttribute(
          SAVED_LIST_BREADCRUMB_HREF_ATTRIBUTE,
          `${SITE_ORIGIN}/users?perPage=${DEFAULT_USERS_PAGE_SIZE}&sortBy=created_at`,
        );
      }

      const targetUrl = new URL(`${SITE_ORIGIN}/users`);
      const currentUrl = new URL(location.href);
      targetUrl.searchParams.set("perPage", currentUrl.searchParams.get("perPage")
        || String(DEFAULT_USERS_PAGE_SIZE));
      targetUrl.searchParams.set(USER_LIST_MODE_PARAM, "following");
      targetUrl.searchParams.delete("sortBy");
      targetUrl.searchParams.delete("page");
      const sortDir = currentUrl.searchParams.get("sortDir");
      if (sortDir === "asc" || sortDir === "desc") {
        targetUrl.searchParams.set("sortDir", sortDir);
      }

      link.href = targetUrl.toString();
      link.classList.add("cursor-pointer");
      link.removeAttribute("aria-disabled");
      const nextLabel = "Following & Muted";
      if (link.textContent !== nextLabel) link.textContent = nextLabel;
    } else if (alreadyManaged) {
      const originalLabel = link.getAttribute(SAVED_LIST_BREADCRUMB_ATTRIBUTE) ?? "Member List";
      if (link.textContent !== originalLabel) link.textContent = originalLabel;
      link.setAttribute(
        "href",
        link.getAttribute(SAVED_LIST_BREADCRUMB_HREF_ATTRIBUTE)
          ?? `${SITE_ORIGIN}/users?perPage=${DEFAULT_USERS_PAGE_SIZE}&sortBy=created_at`,
      );
      link.removeAttribute("aria-disabled");
      link.classList.remove("cursor-pointer");
      link.removeAttribute(SAVED_LIST_BREADCRUMB_ATTRIBUTE);
      link.removeAttribute(SAVED_LIST_BREADCRUMB_HREF_ATTRIBUTE);
    }
  }
}

function findNativePaginations(): HTMLElement[] {
  const paginations = new Set<HTMLElement>();
  for (const link of document.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    let isUsersPageLink = false;
    try {
      const url = new URL(link.href, location.origin);
      isUsersPageLink = url.pathname.replace(/\/$/, "") === "/users"
        && url.searchParams.has("page");
    } catch {
    }
    if (!isUsersPageLink) continue;

    const container = link.closest<HTMLElement>(".x.justify-center");
    if (!container || container.hasAttribute(CUSTOM_UI_ATTRIBUTE)
      || container.closest(`[${CUSTOM_UI_ATTRIBUTE}]`)
      || !container.querySelector(".pane")) continue;
    paginations.add(container);
  }
  return [...paginations];
}

function findNativeSummary(): HTMLElement | null {
  const candidates = Array.from(document.querySelectorAll<HTMLElement>(
    ".x.justify-between.items-center.text-sm.px-2",
  )).filter((element) => !element.hasAttribute(CUSTOM_UI_ATTRIBUTE)
    && !element.closest(`[${CUSTOM_UI_ATTRIBUTE}]`)
    && normalizeText(element.textContent).includes("results per page")
    && element.querySelector("span.rounded-md.border") !== null);

  return candidates.sort((a, b) => a.querySelectorAll("*").length - b.querySelectorAll("*").length)[0]
    ?? null;
}

function setNativeHidden(element: HTMLElement, hidden: boolean): void {
  if (hidden) element.setAttribute(NATIVE_HIDDEN_ATTRIBUTE, "true");
  else element.removeAttribute(NATIVE_HIDDEN_ATTRIBUTE);
}

function createFallbackCard(
  profile: UserRecord,
  userId: string,
  mode: UserListMode,
  onRemoveUser: (mode: UserListMode, userId: string) => Promise<void>,
): HTMLElement {
  const wrapper = document.createElement("div");
  const card = document.createElement("div");
  card.className = "x pane transition shadow hover:shadow-lg hover:bg-opacity-75 justify-between items-center px-4 py-2";

  const identity = document.createElement("div");
  identity.className = "x items-center";
  const avatarWrap = document.createElement("span");
  avatarWrap.className = "relative inline-block bg-ui-700 rounded-full w-12 mr-4";
  const avatar = document.createElement("img");
  avatar.className = "rounded-full w-12 h-12 object-cover";
  avatar.src = BLANK_AVATAR_SRC;
  avatar.alt = "";
  avatar.loading = "lazy";
  avatar.decoding = "async";
  avatarWrap.append(avatar);

  const details = document.createElement("div");
  details.className = "y space-y-1";
  const nameLink = document.createElement("a");
  nameLink.className = "inline-flex items-center text-ui-200 break-all font-bold text-lg";
  nameLink.href = new URL(`/user/${encodeURIComponent(userId)}`, SITE_ORIGIN).toString();
  nameLink.setAttribute("aria-label", `View user ${userId}'s profile`);
  const name = document.createElement("span");
  name.className = "relative w-fit cosmetic-name";
  const visible = document.createElement("span");
  visible.className = "relative z-20 cosmetic-text";
  const shadow = document.createElement("span");
  shadow.className = "absolute left-0 z-10 cosmetic-shadow";
  const background = document.createElement("span");
  background.className = "cosmetic-background";
  name.append(visible, shadow, background);
  nameLink.append(name);
  details.append(nameLink);

  identity.append(avatarWrap, details);

  const removeButton = document.createElement("button");
  removeButton.type = "button";
  removeButton.className = "shrink-0 rounded-md px-2 py-1 text-xl leading-none text-red-400 hover:text-red-300 hover:bg-ui-800 transition-colors disabled:opacity-50 disabled:cursor-wait";
  removeButton.textContent = "✕";
  removeButton.title = mode === "following" ? "Unfollow this user" : "Unmute this user";
  removeButton.setAttribute("aria-label", mode === "following"
    ? `Unfollow user ${userId}`
    : `Unmute user ${userId}`);
  removeButton.setAttribute("data-asymptote-remove-user", mode);
  removeButton.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (removeButton.disabled) return;

    removeButton.disabled = true;
    try {
      await onRemoveUser(mode, userId);
    } catch (error) {
      removeButton.disabled = false;
      console.warn(`[Asymptote] Could not ${mode === "following" ? "unfollow" : "unmute"} user ${userId}.`, error);
    }
  });

  card.append(identity, removeButton);
  wrapper.append(card);
  wrapper.setAttribute(CUSTOM_CARD_ATTRIBUTE, userId);
  updateUserCard(wrapper, profile, userId);
  return wrapper;
}

function profileAvatar(profile: UserRecord): string | null {
  return firstString(
    profile.avatar_url,
    profile.avatarUrl,
    profile.avatar_path,
    typeof profile.avatar === "string" ? profile.avatar : null,
  );
}

function applyProfileCosmetics(root: HTMLElement, profile: UserRecord): void {
  const cosmetics = asRecord(profile.cosmetics);
  const slot = (name: string) => asRecord(cosmetics[name]);
  const value = (name: string) => firstString(slot(name).value);
  const nameColor = value("name_color");
  const glowColor = value("glow_color");
  const sparkleColor = value("sparkle_color");
  const sparkleClasses = String(slot("sparkle_color").classes ?? "");
  const expiry = typeof profile.premium_expires_at === "string"
    ? Date.parse(profile.premium_expires_at)
    : Number.NaN;
  const isSupporter = Number.isFinite(expiry) && expiry > Date.now();
  const hasSparkle = Boolean(sparkleColor) || sparkleClasses.split(/\s+/).includes("cosmetic-sparkle");

  for (const element of root.querySelectorAll<HTMLElement>(".cosmetic-name")) {
    element.classList.toggle("font-bold", isSupporter);
    element.classList.toggle("cosmetic-sparkle", hasSparkle);
    for (const [property, color] of [
      ["--cosmetic-text-color", nameColor],
      ["--cosmetic-glow-color", glowColor],
      ["--cosmetic-sparkle-color", sparkleColor],
    ] as const) {
      if (color) element.style.setProperty(property, color);
      else element.style.removeProperty(property);
    }
  }
}

function updateUserCard(root: HTMLElement, rawProfile: UserRecord, userId: string): void {
  const profile = rawProfile;
  const name = firstString(profile.name, profile.username) ?? `User ${userId}`;
  const avatarUrl = profileAvatar(profile);
  const profileUrl = new URL(`/user/${encodeURIComponent(userId)}`, SITE_ORIGIN).toString();

  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[href*="/user/"]')) {
    link.href = profileUrl;
    if (link.hasAttribute("aria-label")) link.setAttribute("aria-label", `View ${name}'s profile`);
  }

  for (const text of root.querySelectorAll<HTMLElement>(".cosmetic-text, .cosmetic-shadow")) {
    text.textContent = name;
  }
  for (const avatar of root.querySelectorAll<HTMLImageElement>("img.rounded-full")) {
    const nextAvatar = avatarUrl ?? BLANK_AVATAR_SRC;
    if (avatar.getAttribute("src") !== nextAvatar) avatar.src = nextAvatar;
    avatar.alt = avatarUrl ? name : "";
    avatar.loading = "lazy";
    avatar.decoding = "async";
  }

  const bannerUrl = firstString(profile.banner_url, profile.bannerUrl);
  for (const banner of root.querySelectorAll<HTMLElement>(".x.box.shadow-xl.bg-cover.bg-center")) {
    if (bannerUrl) banner.style.backgroundImage = `url("${bannerUrl.replace(/["\\]/g, "")}")`;
    else banner.style.removeProperty("background-image");
  }

  applyProfileCosmetics(root, profile);

  const role = firstString(
    profile.custom_title,
    profile.group_name,
    profile.role_name,
    asRecord(profile.primary_group).name,
    asRecord(profile.group).name,
  );
  if (role) {
    for (const roleElement of root.querySelectorAll<HTMLElement>(".text-base.font-normal")) {
      if (roleElement.closest(".x.box")) roleElement.textContent = role;
    }
  }

}

function createPagination(
  nativeTemplate: HTMLElement | null,
  page: number,
  lastPage: number,
  onPageChange: (page: number) => void,
): HTMLElement {
  let wrapper: HTMLElement;
  let inner: HTMLElement;

  if (nativeTemplate?.firstElementChild instanceof HTMLElement) {
    wrapper = nativeTemplate.cloneNode(false) as HTMLElement;
    wrapper.removeAttribute(NATIVE_HIDDEN_ATTRIBUTE);
    wrapper.removeAttribute("style");
    wrapper.setAttribute(CUSTOM_UI_ATTRIBUTE, "pagination");
    inner = nativeTemplate.firstElementChild.cloneNode(false) as HTMLElement;
    inner.replaceChildren();
    wrapper.append(inner);
  } else {
    wrapper = document.createElement("div");
    wrapper.className = "x justify-center";
    wrapper.setAttribute(CUSTOM_UI_ATTRIBUTE, "pagination");
    inner = document.createElement("div");
    inner.className = "x items-center pane overflow-hidden !py-0 !px-0 !rounded-md w-fit";
    wrapper.append(inner);
  }

  const addPageLink = (targetPage: number) => {
    const link = document.createElement("a");
    link.href = "#";
    link.className = targetPage === page
      ? "px-2 transition-colors hover:text-ui-500 bg-ui-700"
      : "px-2 transition-colors hover:text-ui-500";
    link.textContent = String(targetPage);
    link.setAttribute("aria-label", `Page ${targetPage}`);
    if (targetPage === page) link.setAttribute("aria-current", "page");
    link.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onPageChange(targetPage);
    });
    inner.append(link);
  };

  const addArrowLink = (direction: "previous" | "next", targetPage: number) => {
    const link = document.createElement("a");
    link.href = "#";
    link.className = "hidden sm:flex px-1 hover:text-ui-500";
    link.setAttribute("aria-label", direction === "previous" ? "Previous page" : "Next page");

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("fill", "currentColor");
    svg.setAttribute("class", "w-5 h-5");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("fill-rule", "evenodd");
    path.setAttribute("clip-rule", "evenodd");
    path.setAttribute(
      "d",
      direction === "previous"
        ? "M12.79 5.23a.75.75 0 0 1-.02 1.06L8.832 10l3.938 3.71a.75.75 0 1 1-1.04 1.08l-4.5-4.25a.75.75 0 0 1 0-1.08l4.5-4.25a.75.75 0 0 1 1.06.02z"
        : "M7.21 14.77a.75.75 0 0 1-.02-1.06L11.168 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02z",
    );
    svg.append(path);
    link.append(svg);
    link.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onPageChange(targetPage);
    });
    inner.append(link);
  };

  const addEllipsis = (firstHiddenPage: number, lastHiddenPage: number) => {
    const ellipsis = document.createElement("span");
    ellipsis.className = "cursor-pointer hover:text-ui-500";
    ellipsis.textContent = "...";
    ellipsis.title = "Jump to specific page";
    ellipsis.setAttribute("role", "button");
    ellipsis.setAttribute("tabindex", "0");
    const jumpToPage = () => {
      const suggestedPage = Math.floor((firstHiddenPage + lastHiddenPage) / 2);
      const entered = window.prompt("Jump to page:", String(suggestedPage));
      if (entered === null) return;
      const targetPage = Number(entered.trim());
      if (Number.isInteger(targetPage) && targetPage >= 1 && targetPage <= lastPage) {
        onPageChange(targetPage);
      }
    };
    ellipsis.addEventListener("click", jumpToPage);
    ellipsis.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        jumpToPage();
      }
    });
    inner.append(ellipsis);
  };

  if (page > 1) addArrowLink("previous", page - 1);

  for (const item of getPaginationItems(page, lastPage)) {
    if (item.type === "page") addPageLink(item.page);
    else addEllipsis(item.firstHiddenPage, item.lastHiddenPage);
  }

  if (page < lastPage) addArrowLink("next", page + 1);
  return wrapper;
}

function createSummary(
  from: number,
  to: number,
  total: number,
  perPage: number,
  showPageSize: boolean,
  onPageSizeChange: (pageSize: number) => void,
): HTMLElement {
  const summary = document.createElement("div");
  summary.className = "x justify-between items-center text-sm px-2 !mt-0.5";
  summary.setAttribute(CUSTOM_UI_ATTRIBUTE, "summary");
  const range = document.createElement("div");
  range.textContent = total === 0 ? "0 of 0" : `${from}-${to} of ${total}`;
  summary.append(range);

  if (showPageSize) {
    const pageSize = document.createElement("div");
    pageSize.className = "x items-center space-x-1";
    const size = document.createElement("span");
    size.className = "text-sm rounded-md border border-ui-700 px-1 py-0.5 cursor-pointer";
    size.title = "Change results per page";
    size.setAttribute("role", "button");
    size.setAttribute("tabindex", "0");
    size.textContent = String(perPage);
    const promptForPageSize = () => {
      const entered = window.prompt(
        `How many results would like like to load per page? (max: ${MAX_USERS_PAGE_SIZE})`,
      );
      if (entered === null || !entered.trim()) return;

      const parsed = Number.parseInt(entered, 10);
      if (Number.isNaN(parsed)) return;
      const nextPageSize = Math.min(
        MAX_USERS_PAGE_SIZE,
        Math.max(MIN_USERS_PAGE_SIZE, parsed),
      );
      onPageSizeChange(nextPageSize);
    };
    size.addEventListener("click", promptForPageSize);
    size.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        promptForPageSize();
      }
    });
    const label = document.createElement("span");
    label.className = "pb-0.5";
    label.textContent = "results per page";
    pageSize.append(size, label);
    summary.append(pageSize);
  }
  return summary;
}

export function mountUsersPage(
  api: SiteApi,
  initialSettings: UsersPageSettings,
): UsersPageController {
  ensureStyle();
  let settings = {
    followed: [...initialSettings.followed],
    muted: [...initialSettings.muted],
  };
  let onRemoveUser = initialSettings.onRemoveUser;
  let generation = 0;
  let renderedGrid: HTMLElement | null = null;
  let mountedGrid: HTMLElement | null = null;
  let renderedKey = "";
  let pendingKey = "";
  let destroyed = false;
  let lastObservedMode = currentMode();
  let lastRenderedUrl = "";
  let cacheClearInProgress = false;

  const removeCustomPageUi = () => {
    document.querySelectorAll<HTMLElement>(`[${CUSTOM_UI_ATTRIBUTE}]`).forEach((element) => element.remove());
  };

  const removeCustomCards = () => {
    document.querySelectorAll<HTMLElement>(`[${CUSTOM_CARD_ATTRIBUTE}]`).forEach((element) => element.remove());
  };

  const removeCustomUi = () => {
    removeCustomPageUi();
    removeCustomCards();
  };

  const restoreNativeView = () => {
    generation += 1;
    renderedKey = "";
    pendingKey = "";
    renderedGrid = null;
    lastRenderedUrl = "";
    removeCustomUi();
    document.querySelectorAll<HTMLElement>(`[${NATIVE_HIDDEN_ATTRIBUTE}]`).forEach((element) => {
      element.removeAttribute(NATIVE_HIDDEN_ATTRIBUTE);
    });
    document.querySelectorAll<HTMLElement>(`[${SAVED_LIST_CONTROLS_ATTRIBUTE}]`).forEach((element) => element.remove());
    syncSavedListHeading(null);
    syncSavedListBreadcrumb(null);
  };

  const syncSortUi = (mode: UserListMode | null) => {
    const menu = findSortMenu();
    const sortGroup = menu ? findSortControlGroup(menu) : null;
    const directionGroup = menu ? findDirectionWrapper(menu) : null;
    const existingControls = document.querySelector<HTMLElement>(`[${SAVED_LIST_CONTROLS_ATTRIBUTE}]`);

    syncSavedListHeading(mode);
    syncSavedListBreadcrumb(mode);

    if (!mode) {
      if (sortGroup) setNativeHidden(sortGroup, false);
      if (directionGroup) setNativeHidden(directionGroup, false);
      existingControls?.remove();
      return;
    }

    if (sortGroup) setNativeHidden(sortGroup, true);
    if (directionGroup) setNativeHidden(directionGroup, false);

    const controlsParent = sortGroup?.parentElement ?? directionGroup?.parentElement;
    if (!controlsParent) return;

    let controls = existingControls;
    if (!controls || controls.parentElement !== controlsParent) {
      controls?.remove();
      controls = document.createElement("div");
      controls.className = "flex space-x-2 items-center";
      controls.setAttribute(SAVED_LIST_CONTROLS_ATTRIBUTE, "true");

      const selector = document.createElement("div");
      selector.className = "relative select-none cursor-pointer";
      const trigger = document.createElement("div");
      trigger.className = "flex items-center space-x-2 bg-ui-900 px-2 py-1 rounded-md text-sm cursor-pointer";
      trigger.setAttribute("role", "button");
      trigger.setAttribute("tabindex", "0");
      trigger.setAttribute("aria-haspopup", "true");
      trigger.setAttribute("aria-expanded", "false");
      const triggerLabel = document.createElement("span");
      const chevronWrap = document.createElement("div");
      const chevron = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      chevron.setAttribute("viewBox", "0 0 20 20");
      chevron.setAttribute("fill", "currentColor");
      chevron.setAttribute("class", "size-4");
      const chevronPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
      chevronPath.setAttribute("fill-rule", "evenodd");
      chevronPath.setAttribute("clip-rule", "evenodd");
      chevronPath.setAttribute("d", "M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06");
      chevron.append(chevronPath);
      chevronWrap.append(chevron);
      trigger.append(triggerLabel, chevronWrap);

      const backdrop = document.createElement("div");
      backdrop.className = "fixed inset-0 z-40";
      backdrop.style.display = "none";
      const menuPosition = document.createElement("div");
      menuPosition.className = "absolute z-50 rounded-md shadow-lg w-48 origin-top-left left-0 mt-2";
      menuPosition.style.display = "none";
      const dropdown = document.createElement("div");
      dropdown.className = "dropdown rounded-md bg-ui-900 border border-ui-700 divide-y divide-ui-700";

      const closeMenu = () => {
        backdrop.style.display = "none";
        menuPosition.style.display = "none";
        trigger.setAttribute("aria-expanded", "false");
      };
      const openMenu = () => {
        backdrop.style.display = "block";
        menuPosition.style.display = "block";
        trigger.setAttribute("aria-expanded", "true");
      };
      const toggleMenu = (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        if (menuPosition.style.display === "none") openMenu();
        else closeMenu();
      };
      trigger.addEventListener("click", toggleMenu);
      trigger.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") toggleMenu(event);
      });
      backdrop.addEventListener("click", closeMenu);

      for (const targetMode of ["following", "muted"] as const) {
        const option = document.createElement("div");
        option.className = "px-2 py-1 text-sm cursor-pointer hover:bg-ui-800 first:rounded-t last:rounded-b";
        option.textContent = targetMode === "following" ? "Following" : "Muted";
        option.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          closeMenu();
          if (currentMode() === targetMode) return;
          updateUrl(targetMode, 1, true, DEFAULT_USERS_PAGE_SIZE);
          void render();
        });
        dropdown.append(option);
      }

      menuPosition.append(dropdown);
      selector.append(trigger, backdrop, menuPosition);

      const clearCacheButton = document.createElement("button");
      clearCacheButton.type = "button";
      clearCacheButton.className = "flex items-center bg-ui-900 px-2 py-1 rounded-md text-sm cursor-pointer hover:bg-ui-800 transition-colors";
      clearCacheButton.textContent = "Clear cache";
      clearCacheButton.title = "Clear cached Following and Muted profile details, then reload them";
      clearCacheButton.setAttribute("aria-label", "Clear cached user profiles");
      clearCacheButton.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (clearCacheButton.disabled) return;

        clearCacheButton.disabled = true;
        cacheClearInProgress = true;
        clearCacheButton.textContent = "Clearing…";
        clearCacheButton.classList.add("opacity-60", "cursor-wait");

        generation += 1;
        renderedKey = "";
        pendingKey = "";
        renderedGrid = null;

        try {
          await api.clearUserProfileCache();
          cacheClearInProgress = false;
          await render();
        } catch (error) {
          cacheClearInProgress = false;
          console.warn("[Asymptote] Could not clear cached user profiles.", error);
          clearCacheButton.title = "Could not clear the cache. Try again.";
        } finally {
          cacheClearInProgress = false;
          clearCacheButton.disabled = false;
          clearCacheButton.textContent = "Clear cache";
          clearCacheButton.classList.remove("opacity-60", "cursor-wait");
        }
      });

      controls.append(clearCacheButton, selector);
    }

    const directionReference = directionGroup?.parentElement === controlsParent
      ? directionGroup
      : null;
    controlsParent.insertBefore(controls, directionReference);

    const triggerLabel = controls.querySelector<HTMLElement>("[role='button'] span");
    const selectedLabel = mode === "following" ? "Following" : "Muted";
    if (triggerLabel) triggerLabel.textContent = selectedLabel;
    const options = Array.from(controls.querySelectorAll<HTMLElement>(".dropdown > div"));
    options.forEach((option) => {
      const selected = normalizeText(option.textContent) === normalizeText(selectedLabel);
      option.classList.toggle("bg-ui-800", selected);
      option.setAttribute("aria-current", selected ? "true" : "false");
    });
  };

  const hideNativePageControls = (grid: HTMLElement) => {
    for (const pagination of findNativePaginations()) {
      if (!pagination.contains(grid)) setNativeHidden(pagination, true);
    }
    const summary = findNativeSummary();
    if (summary && !summary.contains(grid)) setNativeHidden(summary, true);
    for (const child of Array.from(grid.children)) {
      if (child instanceof HTMLElement
        && !child.hasAttribute(CUSTOM_CARD_ATTRIBUTE)
        && isNativeUserCard(child)) {
        setNativeHidden(child, true);
      }
    }
  };

  const insertCustomPageUi = (
    grid: HTMLElement,
    mode: UserListMode,
    page: number,
    lastPage: number,
    pageSize: number,
    from: number,
    to: number,
    total: number,
    visibleCount: number,
    onPageChange: (page: number) => void,
    onPageSizeChange: (pageSize: number) => void,
    paginationTemplate: HTMLElement | null,
  ) => {
    removeCustomPageUi();
    const parent = grid.parentElement;
    if (!parent) return;

    const perPage = mode === "following" ? Math.max(visibleCount, 1) : pageSize;
    const summary = createSummary(
      from,
      to,
      total,
      perPage,
      mode === "muted",
      onPageSizeChange,
    );
    if (grid.nextElementSibling) parent.insertBefore(summary, grid.nextElementSibling);
    else parent.append(summary);

    if (mode === "muted" && lastPage > 1) {
      const top = createPagination(paginationTemplate, page, lastPage, onPageChange);
      const bottom = createPagination(paginationTemplate, page, lastPage, onPageChange);
      parent.insertBefore(top, grid);
      summary.after(bottom);
    }
  };

  async function render(): Promise<void> {
    if (destroyed) return;
    const mode = currentMode();
    lastObservedMode = mode;
    syncSortUi(mode);
    const grid = findUserGrid();
    mountedGrid = grid;
    if (!mode) {
      restoreNativeView();
      return;
    }
    lastRenderedUrl = location.href;
    if (!grid) return;

    const currentUrl = new URL(location.href);
    const parsedPageSize = Number(currentUrl.searchParams.get("perPage"));
    const hasInvalidPageSize = !Number.isInteger(parsedPageSize) || parsedPageSize < 1;
    if (hasInvalidPageSize || currentUrl.searchParams.has("sortBy")) {
      updateUrl(
        mode,
        currentPage(),
        false,
        hasInvalidPageSize ? DEFAULT_USERS_PAGE_SIZE : undefined,
      );
    }
    lastRenderedUrl = location.href;

    const sourceIds = mode === "following" ? settings.followed : settings.muted;
    const sortDirection = currentSortDirection(api);
    const orderedIds = sortDirection === "desc" ? [...sourceIds].reverse() : [...sourceIds];
    const total = orderedIds.length;
    const pageSize = currentPageSize();
    const lastPage = mode === "following" ? 1 : Math.max(1, Math.ceil(total / pageSize));
    let page = mode === "following" ? 1 : currentPage();
    if (page > lastPage) {
      page = lastPage;
      updateUrl(mode, page, false);
    }
    const ids = mode === "following"
      ? orderedIds
      : orderedIds.slice((page - 1) * pageSize, page * pageSize);
    const key = `${mode}|${page}|${pageSize}|${sortDirection}|${ids.join(",")}`;
    const existingCardCount = grid.querySelectorAll(`[${CUSTOM_CARD_ATTRIBUTE}]`).length;
    const existingExpectedCount = ids.length || 1;
    if (grid === renderedGrid && key === renderedKey && pendingKey === key) return;
    if (grid === renderedGrid && key === renderedKey && existingCardCount === existingExpectedCount) return;

    const requestId = ++generation;
    const paginationTemplate = findNativePaginations()[0] ?? null;
    renderedGrid = grid;
    renderedKey = key;
    pendingKey = ids.length > 0 ? key : "";
    hideNativePageControls(grid);
    removeCustomUi();
    grid.querySelectorAll(`[${CUSTOM_CARD_ATTRIBUTE}]`).forEach((card) => card.remove());

    if (ids.length === 0) {
      const empty = document.createElement("div");
      empty.className = "col-span-full text-center text-ui-400 py-6";
      empty.style.gridColumn = "1 / -1";
      empty.style.width = "100%";
      empty.setAttribute(CUSTOM_CARD_ATTRIBUTE, "empty");
      empty.textContent = mode === "following" ? "You aren't following anyone yet." : "You haven't muted anyone yet.";
      grid.append(empty);
      insertCustomPageUi(
        grid,
        mode,
        page,
        lastPage,
        pageSize,
        0,
        0,
        total,
        0,
        (nextPage) => {
          updateUrl(mode, nextPage);
          void render();
        },
        (nextPageSize) => {
          updateUrl(mode, 1, true, nextPageSize);
          void render();
        },
        paginationTemplate,
      );
      return;
    }

    const cardsByIndex: HTMLElement[] = new Array(ids.length);

    const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
    const to = mode === "following" ? total : Math.min(page * pageSize, total);
    insertCustomPageUi(
      grid,
      mode,
      page,
      lastPage,
      pageSize,
      from,
      to,
      total,
      ids.length,
      (nextPage) => {
        updateUrl(mode, nextPage);
        void render();
      },
      (nextPageSize) => {
        updateUrl(mode, 1, true, nextPageSize);
        void render();
      },
      paginationTemplate,
    );

    for (let index = 0; index < ids.length; index += 1) {
      const userId = ids[index]!;
      const fallbackProfile: UserRecord = { id: userId, name: `User ${userId}` };
      const card = createFallbackCard(fallbackProfile, userId, mode, (targetMode, targetUserId) =>
        onRemoveUser(targetMode, targetUserId));
      card.setAttribute(CUSTOM_CARD_ATTRIBUTE, userId);
      cardsByIndex[index] = card;
      grid.append(card);
    }

    try {
      await api.preloadUserProfileCache(ids);
      if (requestId !== generation || destroyed || !grid.isConnected) return;

      await mapWithConcurrency(
        ids,
        USER_PROFILE_REQUEST_CONCURRENCY,
        async (userId, index) => {
          try {
            const profile = await api.getUserProfile(userId);
            if (!profile || requestId !== generation || destroyed
              || !grid.isConnected || mode !== currentMode()) return;
            const card = cardsByIndex[index];
            if (!card || card.parentElement !== grid) return;
            updateUserCard(card, profile, userId);
          } catch (error) {
            console.warn(`[Asymptote] Could not hydrate profile card for user ${userId}.`, error);
          }
        },
      );
    } finally {
      if (requestId === generation) pendingKey = "";
    }
  }

  const readNativeSorting = (): UserRecord | null => {
    const pageElement = document.querySelector<HTMLScriptElement>(
      'script[data-page="app"][type="application/json"]',
    );
    if (!pageElement?.textContent) return null;
    try {
      const page = JSON.parse(pageElement.textContent) as UserRecord;
      const props = asRecord(page.props);
      const sorting = asRecord(props.sorting);
      return Object.keys(sorting).length ? sorting : null;
    } catch {
      return null;
    }
  };

  const displaySortName = (value: string): string => value
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ")
    .replaceAll(" At", " Date")
    .replaceAll("Id", "ID");

  const onNativeSortOptionClick = (event: Event) => {
    if (currentMode() !== null) return;
    const target = event.target instanceof Element ? event.target : null;
    const menu = findSortMenu();
    if (!target || !menu) return;

    const option = target.closest<HTMLElement>(".dropdown > div");
    if (!option || option.parentElement !== menu) return;

    const sorting = readNativeSorting();
    const sortable = Array.isArray(sorting?.sortable)
      ? sorting!.sortable.filter((value): value is string => typeof value === "string")
      : [];
    const selectedSort = sortable.find((value) =>
      normalizeText(displaySortName(value)) === normalizeText(option.textContent),
    );
    if (!selectedSort) return;

    const url = new URL(location.href);
    const sortDirection = sorting?.sortDir === "asc" || sorting?.sortDir === "desc"
      ? sorting.sortDir
      : url.searchParams.get("sortDir") === "asc" ? "asc" : "desc";
    const filter = typeof sorting?.filter === "string"
      ? sorting.filter
      : url.searchParams.get("filter") ?? "all";

    url.searchParams.set("sortBy", selectedSort);
    url.searchParams.set("sortDir", sortDirection);
    url.searchParams.set("filter", filter);
    url.searchParams.set("perPage", String(DEFAULT_USERS_PAGE_SIZE));
    if (sortDirection === "desc") url.searchParams.delete("sortDir");
    if (filter === "all") url.searchParams.delete("filter");

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    window.location.assign(`${url.pathname}${url.search}${url.hash}`);
  };

  const onNativePageSizeClick = (event: Event) => {
    if (currentMode() !== null) return;
    const target = event.target instanceof Element ? event.target : null;
    const summary = findNativeSummary();
    const size = target?.closest<HTMLElement>("span.rounded-md.border.border-ui-700");
    if (!target || !summary || !size || !summary.contains(size)) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    const entered = window.prompt(
      `How many results would like like to load per page? (max: ${MAX_USERS_PAGE_SIZE})`,
    );
    if (entered === null || !entered.trim()) return;

    const parsed = Number.parseInt(entered, 10);
    if (Number.isNaN(parsed)) return;
    const nextPageSize = Math.min(
      MAX_USERS_PAGE_SIZE,
      Math.max(MIN_USERS_PAGE_SIZE, parsed),
    );
    const url = new URL(location.href);
    url.searchParams.set("perPage", String(nextPageSize));
    url.searchParams.delete("page");
    window.location.assign(`${url.pathname}${url.search}${url.hash}`);
  };

  const onDirectionClick = (event: Event) => {
    const mode = currentMode();
    const target = event.target instanceof Element ? event.target : null;
    const menu = findSortMenu();
    const directionWrapper = menu ? findDirectionWrapper(menu) : null;
    if (!mode || !target) return;

    const option = target.closest<HTMLElement>(".dropdown > div");
    if (!option || option.closest(".dropdown") === menu) return;
    const label = normalizeText(option.textContent);
    const direction = label.includes("ascending") || label === "asc"
      ? "asc"
      : label.includes("descending") || label === "desc"
        ? "desc"
        : null;
    if (!direction) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    updateUrl(mode, 1, true, undefined, direction);

    const menuPanel = option.closest<HTMLElement>(".absolute");
    const backdrop = menuPanel?.previousElementSibling;
    if (backdrop instanceof HTMLElement && backdrop.classList.contains("fixed")) {
      backdrop.click();
    }

    const visibleLabel = directionWrapper
      ? Array.from(directionWrapper.querySelectorAll<HTMLElement>("span"))
        .find((span) => /ascending|descending/i.test(span.textContent ?? ""))
      : null;
    if (visibleLabel) visibleLabel.textContent = direction === "asc" ? "Ascending" : "Descending";
    void render();
  };

  document.addEventListener("click", onNativeSortOptionClick, true);
  document.addEventListener("click", onNativePageSizeClick, true);
  document.addEventListener("click", onDirectionClick, true);

  const expectedSavedListCardCount = (mode: UserListMode): number => {
    const sourceIds = mode === "following" ? settings.followed : settings.muted;
    const sortDirection = currentSortDirection(api);
    const orderedIds = sortDirection === "desc" ? [...sourceIds].reverse() : sourceIds;
    if (mode === "following") return Math.max(orderedIds.length, 1);
    const pageSize = currentPageSize();
    const page = currentPage();
    return Math.max(orderedIds.slice((page - 1) * pageSize, page * pageSize).length, 1);
  };

  void render();

  return {
    update(nextSettings) {
      const followedChanged = settings.followed.length !== nextSettings.followed.length
        || settings.followed.some((userId, index) => userId !== nextSettings.followed[index]);
      const mutedChanged = settings.muted.length !== nextSettings.muted.length
        || settings.muted.some((userId, index) => userId !== nextSettings.muted[index]);
      const mode = currentMode();
      const modeChanged = mode !== lastObservedMode;

      onRemoveUser = nextSettings.onRemoveUser;
      if (followedChanged || mutedChanged) {
        settings = {
          followed: [...nextSettings.followed],
          muted: [...nextSettings.muted],
        };
      }

      const currentGrid = findUserGrid();
      mountedGrid = currentGrid;
      const gridChanged = mode !== null && currentGrid !== renderedGrid;
      const urlChanged = mode !== null && location.href !== lastRenderedUrl;
      const expectedCards = mode !== null ? expectedSavedListCardCount(mode) : 0;
      const actualCards = currentGrid?.querySelectorAll(`[${CUSTOM_CARD_ATTRIBUTE}]`).length ?? 0;
      const cardsMissing = mode !== null && currentGrid !== null && actualCards !== expectedCards;
      if (!cacheClearInProgress
        && (followedChanged || mutedChanged || modeChanged || gridChanged || urlChanged || cardsMissing)) {
        void render();
      }
    },
    isMounted() {
      return mountedGrid?.isConnected ?? false;
    },
    destroy() {
      destroyed = true;
      generation += 1;
      restoreNativeView();
      document.removeEventListener("click", onNativeSortOptionClick, true);
      document.removeEventListener("click", onNativePageSizeClick, true);
      document.removeEventListener("click", onDirectionClick, true);
      document.getElementById(STYLE_ID)?.remove();
    },
  };
}
