import { getPaginationItems } from "../utils/pagination";
import { DISPLAY_PAGE_SIZE, SITE_ORIGIN } from "../config/site";
import type { FeedMode, Review } from "../shared-types";
import { hasWrittenReviewText, type ReviewContentFilter } from "../utils/reviews";

export interface ReviewsPageViewState {
  mode: FeedMode;
  contentFilter: ReviewContentFilter;
  useCustomResults: boolean;
  page: number;
  busy: boolean;
  canNext: boolean;
  canLoadMore: boolean;
  totalCollected: number;
  availablePages: number;
  status: string;
  reviews: Review[];
  followed: string[];
  muted: string[];
}

export interface ReviewsPageCallbacks {
  onModeChange(mode: FeedMode): void;
  onContentFilterChange(filter: ReviewContentFilter): void;
  onPageChange(page: number): void;
  onRefresh(): void;
  onFollowToggle(userId: string): void;
  onMuteToggle(userId: string): void;
}

export interface ReviewsPageController {
  update(state: ReviewsPageViewState): void;
  isMounted(): boolean;
  destroy(): void;
}

type RecordValue = Record<string, unknown>;

const CARD_SELECTOR =
  ".y.items-center.rounded-lg.shadow.bg-ui-900.p-2.relative.z-0";

function asRecord(value: unknown): RecordValue {
  return value && typeof value === "object" ? value as RecordValue : {};
}

function textValue(value: unknown, fallback = ""): string {
  return value === null || value === undefined ? fallback : String(value);
}

function internalUrl(path: string): string {
  return new URL(path, SITE_ORIGIN).toString();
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

function findCurrentUserId(nativeList: HTMLElement): string | null {
  for (const item of Array.from(nativeList.children)) {
    const hasOwnRatingLabel = Array.from(
      item.querySelectorAll<HTMLElement>("span.ml-4.text-xs.font-bold.bg-amber-500"),
    ).some((label) => {
      const text = label.textContent?.trim();
      return text === "Your Rating" || text === "Your Review";
    });
    if (!hasOwnRatingLabel) continue;

    const ownCard = item.querySelector<HTMLElement>(CARD_SELECTOR);
    const authorLink = ownCard?.querySelector<HTMLAnchorElement>('a[href*="/user/"]');
    const userId = authorLink
      ? getUserIdFromHref(authorLink.getAttribute("href") ?? authorLink.href)
      : null;
    if (userId) return userId;
  }

  const pageElements = Array.from(document.querySelectorAll<HTMLElement>("[data-page]"));
  for (const element of pageElements) {
    const isJsonScript = element.tagName === "SCRIPT" &&
      (element.getAttribute("type") ?? "").toLowerCase() === "application/json";
    const serialized = isJsonScript
      ? element.textContent?.trim()
      : element.getAttribute("data-page")?.trim();
    if (!serialized) continue;

    try {
      const page = asRecord(JSON.parse(serialized));
      const props = asRecord(page.props);
      const auth = asRecord(props.auth ?? page.auth);
      const authUser = asRecord(auth.user);
      const nestedAuthUser = asRecord(authUser.data);
      const candidates = [authUser, nestedAuthUser];
      for (const user of candidates) {
        const id = user.id ?? user.user_id;
        if (typeof id === "string" || typeof id === "number") return String(id);
      }
    } catch {
    }
  }

  return null;
}

function hasActiveSupporterStatus(author: RecordValue): boolean {
  const premiumExpiry = typeof author.premium_expires_at === "string"
    ? Date.parse(author.premium_expires_at)
    : Number.NaN;
  return Number.isFinite(premiumExpiry) && premiumExpiry > Date.now();
}

function createSupporterBadge(): HTMLElement {
  const badge = document.createElement("div");
  badge.className = "relative group/tooltip inline w-3.5 ml-1 mr-1 badge-cover";
  badge.style.color = "rgb(210, 142, 255)";
  badge.setAttribute("aria-label", "Supporter");
  badge.title = "Supporter";

  const iconOuter = document.createElement("div");
  iconOuter.className = "static inline";
  const iconInner = document.createElement("div");
  iconInner.className = "scale-[205%] badge";
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "size-2.5");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("viewBox", "0 0 20 20");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute(
    "d",
    "m9.653 16.915l-.005-.003l-.019-.01l-.067-.035l-.243-.135a22 22 0 0 1-3.434-2.412C4.045 12.733 2 10.352 2 7.5a4.5 4.5 0 0 1 8-2.828A4.5 4.5 0 0 1 18 7.5c0 2.852-2.044 5.233-3.885 6.82a22 22 0 0 1-3.744 2.582l-.019.01l-.005.003h-.002a.74.74 0 0 1-.69.001z",
  );
  path.setAttribute("fill", "currentColor");
  svg.append(path);
  iconInner.append(svg);
  iconOuter.append(iconInner);

  const tooltip = document.createElement("div");
  tooltip.className = "z-10 font-normal h-fit absolute p-1 transition-[visibility] duration-0 invisible group-hover/tooltip:visible bottom-full left-[50%] translate-x-[-50%]";
  const tooltipContent = document.createElement("div");
  tooltipContent.className = "y items-center justify-center w-full p-2 transition ease-out transform duration-75 opacity-0 scale-95 group-hover/tooltip:opacity-100 group-hover/tooltip:duration-200 group-hover/tooltip:scale-100";
  const tooltipLabel = document.createElement("div");
  tooltipLabel.className = "translate-x-[0%] shadow-lg rounded py-1 px-2 bg-ui-1000";
  const label = document.createElement("span");
  label.className = "block text-center text-sm select-none whitespace-nowrap";
  label.textContent = "Supporter";
  tooltipLabel.append(label);
  tooltipContent.append(tooltipLabel);
  const arrow = document.createElement("div");
  arrow.className = "z-10 absolute border-[8px] border-b-0 -bottom-0 border-transparent border-t-ui-1000";
  tooltipContent.append(arrow);
  tooltip.append(tooltipContent);

  badge.append(iconOuter, tooltip);
  return badge;
}

function updateSupporterBadge(bottomRow: HTMLElement, author: RecordValue): void {
  const authorNameRow = bottomRow.querySelector<HTMLElement>(
    ".inline-flex.items-center.text-ui-200.break-all",
  );
  if (!authorNameRow) return;

  authorNameRow.querySelectorAll(":scope > .badge-cover").forEach((badge) => badge.remove());
  if (!hasActiveSupporterStatus(author)) return;

  const profileLink = authorNameRow.querySelector<HTMLAnchorElement>('a[href*="/user/"]');
  if (!profileLink) return;

  let nameComponent: HTMLElement | null = profileLink;
  while (nameComponent?.parentElement && nameComponent.parentElement !== authorNameRow) {
    nameComponent = nameComponent.parentElement;
  }
  if (!nameComponent || nameComponent.parentElement !== authorNameRow) return;
  authorNameRow.insertBefore(createSupporterBadge(), nameComponent);
}

function applyAuthorFormatting(bottomRow: HTMLElement, author: RecordValue): void {
  const cosmetics = asRecord(author.cosmetics);
  const cosmetic = (slot: string) => asRecord(cosmetics[slot]);
  const slotValue = (slot: string): string | null => {
    const value = cosmetic(slot).value;
    return typeof value === "string" && value.trim() ? value : null;
  };

  const nameColor = slotValue("name_color");
  const glowColor = slotValue("glow_color");
  const sparkleColor = slotValue("sparkle_color");
  const sparkleClasses = textValue(cosmetic("sparkle_color").classes, "");
  const isPremium = hasActiveSupporterStatus(author);

  const nameElements = Array.from(
    bottomRow.querySelectorAll<HTMLElement>(".cosmetic-name"),
  );

  for (const nameElement of nameElements) {
    nameElement.classList.remove("font-bold", "cosmetic-sparkle");
    nameElement.style.removeProperty("--cosmetic-text-color");
    nameElement.style.removeProperty("--cosmetic-glow-color");
    nameElement.style.removeProperty("--cosmetic-sparkle-color");

    if (isPremium) nameElement.classList.add("font-bold");
    if (sparkleColor || sparkleClasses.split(/\s+/).includes("cosmetic-sparkle")) {
      nameElement.classList.add("cosmetic-sparkle");
    }

    if (nameColor) nameElement.style.setProperty("--cosmetic-text-color", nameColor);
    if (glowColor) nameElement.style.setProperty("--cosmetic-glow-color", glowColor);
    if (sparkleColor) nameElement.style.setProperty("--cosmetic-sparkle-color", sparkleColor);
  }
}

function syncCosmeticTextLayers(root: HTMLElement, authorName: string): void {
  for (const name of Array.from(root.querySelectorAll<HTMLElement>(".cosmetic-name"))) {
    const visibleText = name.querySelector<HTMLElement>(":scope > .cosmetic-text");
    const shadowText = name.querySelector<HTMLElement>(":scope > .cosmetic-shadow");
    const background = name.querySelector<HTMLElement>(":scope > .cosmetic-background");

    name.style.position = "relative";
    name.style.display = "inline-block";
    name.style.verticalAlign = "baseline";
    name.style.isolation = "isolate";

    if (visibleText) {
      visibleText.textContent = authorName;
      visibleText.style.position = "relative";
      visibleText.style.zIndex = "20";
    }

    if (shadowText) {
      shadowText.textContent = authorName;
      shadowText.style.position = "absolute";
      shadowText.style.top = "0";
      shadowText.style.left = "0";
      shadowText.style.zIndex = "10";
      shadowText.style.whiteSpace = "pre";
      shadowText.style.pointerEvents = "none";
    }

    if (background) {
      background.style.position = "absolute";
      background.style.inset = "0";
      background.style.zIndex = "0";
      background.style.pointerEvents = "none";
    }
  }
}

const relativeTimeFormatter = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

function relativeTime(value: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return value;

  const seconds = Math.max(0, (Date.now() - timestamp) / 1000);
  if (seconds < 45) return "just now";
  if (seconds < 3600) return relativeTimeFormatter.format(-Math.max(1, Math.round(seconds / 60)), "minute");
  if (seconds < 86400) return relativeTimeFormatter.format(-Math.max(1, Math.round(seconds / 3600)), "hour");

  const days = Math.round(seconds / 86400);
  if (days < 7) return relativeTimeFormatter.format(-Math.max(1, days), "day");
  const weeks = Math.round(days / 7);
  if (weeks < 5) return relativeTimeFormatter.format(-Math.max(1, weeks), "week");
  const months = Math.round(days / 30.436875);
  if (months < 12) return relativeTimeFormatter.format(-Math.max(1, months), "month");
  const years = Math.round(days / 365.2425);
  return relativeTimeFormatter.format(-Math.max(1, years), "year");
}

function isLevelFlagEnabled(value: unknown): boolean {
  if (value === true) return true;
  if (value === false || value === null || value === undefined) return false;
  const normalized = String(value).trim().toLowerCase();
  if (!normalized) return false;
  if (["0", "false", "no", "off", "null", "undefined"].includes(normalized)) return false;
  const numeric = Number(normalized);
  return Number.isFinite(numeric) ? numeric > 0 : true;
}

let levelDecorationAssetMapPromise: Promise<Map<string, string>> | null = null;

function getLevelDecorationAssetMap(): Promise<Map<string, string>> {
  if (!levelDecorationAssetMapPromise) {
    levelDecorationAssetMapPromise = (async () => {
      const response = await fetch(new URL("/build/manifest.json", SITE_ORIGIN), {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) return new Map<string, string>();

      const manifest = await response.json() as Record<string, unknown>;
      const assets = new Map<string, string>();
      for (const [key, rawEntry] of Object.entries(manifest)) {
        const entry = asRecord(rawEntry);
        const file = textValue(entry.file, "");
        if (!file) continue;

        const sourceNames = [key, textValue(entry.src, ""), file].join(" ");
        const tierMatch = sourceNames.match(/feature(Epic|Legendary|Mythic)?-[^/\\s]*/i);
        if (!tierMatch) continue;

        const tier = (tierMatch[1] ?? "featured").toLowerCase();
        const fileUrl = file.startsWith("/")
          ? new URL(file, SITE_ORIGIN)
          : new URL(`/build/${file.replace(/^\/+/, "")}`, SITE_ORIGIN);
        assets.set(tier, fileUrl.toString());
      }
      return assets;
    })().catch((error: unknown) => {
      console.warn("[Asymptote] Could not read the site's feature decoration manifest.", error);
      return new Map<string, string>();
    });
  }
  return levelDecorationAssetMapPromise;
}

function getEpicTier(level: RecordValue): "epic" | "legendary" | "mythic" | null {
  const value = level.epic;
  if (value === null || value === undefined) return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  if (numeric === 2) return "legendary";
  if (numeric >= 3) return "mythic";
  return "epic";
}

function syncLevelDecorationOverlays(
  root: HTMLElement,
  level: RecordValue,
): void {
  const preview = getLevelPreviewElement(root) ?? root;
  const featured = isLevelFlagEnabled(level.featured);
  const tier = getEpicTier(level);

  for (const image of Array.from(preview.querySelectorAll<HTMLImageElement>("img"))) {
    const source = `${image.getAttribute("src") ?? ""} ${image.alt}`.toLowerCase();
    if (source.includes("feature")) image.remove();
  }

  if (!featured && !tier) return;

  const assetKey = tier ?? "featured";
  const patterns: Record<string, RegExp> = {
    featured: /(?:^|\/)feature-[^/]+/i,
    epic: /(?:^|\/)featureEpic-[^/]+/i,
    legendary: /(?:^|\/)featureLegendary-[^/]+/i,
    mythic: /(?:^|\/)featureMythic-[^/]+/i,
  };

  const addOverlay = (assetSource: string | undefined) => {
    if (!assetSource) return;
    const overlay = document.createElement("img");
    overlay.alt = "";
    overlay.className = "scale-[200%] z-0 absolute top-0 pointer-events-none";
    overlay.src = new URL(assetSource, SITE_ORIGIN).toString();
    const difficultyImage = getDifficultyImage(preview);
    if (difficultyImage) preview.insertBefore(overlay, difficultyImage);
    else preview.append(overlay);
  };

  const nativeAsset = Array.from(
    document.querySelectorAll<HTMLImageElement>('img[src*="feature"]'),
  ).find((image) => patterns[assetKey]!.test(image.getAttribute("src") ?? ""));
  const nativeSource = nativeAsset?.getAttribute("src");
  if (nativeSource) {
    addOverlay(nativeSource);
    return;
  }

  void getLevelDecorationAssetMap().then((assets) => {
    addOverlay(assets.get(assetKey));
  });
}

function safeReviewContent(html: string): DocumentFragment {
  const source = new DOMParser().parseFromString(html, "text/html");
  const fragment = document.createDocumentFragment();
  const allowed = new Set([
    "A", "B", "BLOCKQUOTE", "BR", "CODE", "DEL", "DIV", "EM", "H1", "H2",
    "H3", "H4", "H5", "H6", "HR", "I", "LI", "MARK", "OL", "P", "PRE",
    "S", "SMALL", "SPAN", "STRONG", "SUB", "SUP", "U", "UL",
  ]);
  const safeStyleProperties = [
    "background-color",
    "color",
    "font-family",
    "font-size",
    "font-style",
    "font-weight",
    "line-height",
    "text-align",
    "text-decoration",
    "text-decoration-color",
    "text-decoration-line",
    "text-decoration-style",
    "vertical-align",
    "white-space",
    "text-indent",
    "letter-spacing",
    "word-spacing",
    "word-break",
    "overflow-wrap",
    "text-transform",
    "text-shadow",
    "text-decoration-thickness",
    "text-underline-offset",
    "font-variant",
    "direction",
    "list-style-type",
    "margin-left",
    "margin-right",
    "margin-top",
    "margin-bottom",
    "padding-left",
    "padding-right",
    "padding-top",
    "padding-bottom",
  ];
  const safeClassNames = new Set([
    "text-align-left",
    "text-align-center",
    "text-align-right",
    "text-align-justify",
    "text-left",
    "text-center",
    "text-right",
    "text-justify",
    "list-disc",
    "list-decimal",
    "list-inside",
    "list-outside",
    "is-empty",
    "is-editor-empty",
    "ProseMirror-selectednode",
  ]);

  const copySafeFormatting = (sourceElement: Element, targetElement: HTMLElement): void => {
    const classNames = (sourceElement.getAttribute("class") ?? "")
      .split(/\s+/)
      .filter((className) =>
        safeClassNames.has(className) ||
        /^(?:text-align|has-text-align)-(?:left|center|right|justify)$/.test(className) ||
        /^(?:text|bg)-[a-z0-9]+(?:-[a-z0-9]+)*(?:\/\d+)?$/.test(className) ||
        /^(?:font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black|[1-9]00)|leading-(?:none|tight|snug|normal|relaxed|loose|\d+)|tracking-(?:tighter|tight|normal|wide|wider|widest)|(?:underline|overline|line-through|no-underline)|decoration-(?:solid|double|dotted|dashed|wavy)|indent-\d+|(?:ml|mr|mt|mb|pl|pr|pt|pb)-\d+)$/.test(className),
      );
    if (classNames.length) targetElement.className = classNames.join(" ");

    const sourceStyle = (sourceElement as HTMLElement).style;
    for (const property of safeStyleProperties) {
      const value = sourceStyle.getPropertyValue(property).trim();
      if (!value || /url\s*\(|expression\s*\(|javascript:/i.test(value)) continue;
      if (typeof CSS !== "undefined" && CSS.supports(property, value)) {
        targetElement.style.setProperty(property, value);
      }
    }
  };

  const copyNode = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.textContent ?? "");
    }
    if (!(node instanceof Element)) return null;

    const tag = node.tagName.toUpperCase();
    if (!allowed.has(tag)) {
      const children = document.createDocumentFragment();
      for (const child of Array.from(node.childNodes)) {
        const copied = copyNode(child);
        if (copied) children.append(copied);
      }
      return children;
    }

    const element = document.createElement(tag.toLowerCase());
    copySafeFormatting(node, element);

    if (tag === "A") {
      const rawHref = node.getAttribute("href") ?? "";
      try {
        const href = new URL(rawHref, location.origin);
        if (href.protocol === "https:" || href.protocol === "http:") {
          element.setAttribute("href", href.toString());
          element.setAttribute("target", "_blank");
          element.setAttribute("rel", "noopener noreferrer");
        }
      } catch {
      }
    }

    for (const child of Array.from(node.childNodes)) {
      const copied = copyNode(child);
      if (copied) element.append(copied);
    }
    return element;
  };

  for (const child of Array.from(source.body.childNodes)) {
    const copied = copyNode(child);
    if (copied) fragment.append(copied);
  }
  return fragment;
}

function findReviewBodySection(card: HTMLElement): HTMLElement | null {
  return Array.from(card.children).find(
    (child): child is HTMLElement =>
      child instanceof HTMLElement &&
      child.querySelector(".tiptap-parent.prose-ui .tiptap.ProseMirror") !== null,
  ) ?? null;
}

function updateReviewBody(
  card: HTMLElement,
  html: string,
  hasWrittenText: boolean,
  nativeBodyTemplate: HTMLElement | null,
): void {
  let reviewSection = findReviewBodySection(card);

  if (!hasWrittenText) {
    reviewSection?.remove();
    return;
  }

  if (!reviewSection) {
    if (nativeBodyTemplate) {
      reviewSection = nativeBodyTemplate.cloneNode(true) as HTMLElement;
    } else {
      reviewSection = document.createElement("div");
      reviewSection.className =
        "y items-center mt-2 bg-ui-800/90 rounded-lg w-full relative px-2 py-1";
      const clippingBox = document.createElement("div");
      clippingBox.className = "w-full max-h-48 overflow-hidden";
      const inner = document.createElement("div");
      inner.className = "y items-center relative";
      inner.setAttribute("data-v-308dc68e", "");
      const body = document.createElement("div");
      body.className = "tiptap-parent prose-ui grow";
      body.setAttribute("data-v-308dc68e", "");
      const prose = document.createElement("div");
      prose.className = "tiptap ProseMirror";
      prose.setAttribute("contenteditable", "false");
      prose.setAttribute("role", "textbox");
      prose.setAttribute("translate", "no");
      body.append(prose);
      inner.append(document.createComment(""), body, document.createComment(""));
      clippingBox.append(inner, document.createComment(""));
      reviewSection.append(clippingBox, document.createComment(""));
    }

    const authorRow = Array.from(card.children).find(
      (child): child is HTMLElement =>
        child instanceof HTMLElement &&
        child.querySelector('a[href*="/user/"]') !== null,
    );
    card.insertBefore(reviewSection, authorRow ?? null);
  }

  const prose = reviewSection.querySelector<HTMLElement>(
    ".tiptap-parent.prose-ui .tiptap.ProseMirror",
  );
  const clippingBox = prose?.parentElement?.parentElement?.parentElement as HTMLElement | null | undefined;
  if (!prose || !clippingBox) return;

  prose.replaceChildren(safeReviewContent(html));
  clippingBox.classList.add("w-full", "max-h-48", "overflow-hidden");
  clippingBox.style.removeProperty("mask-image");
  clippingBox.style.removeProperty("-webkit-mask-image");
  for (const className of Array.from(clippingBox.classList)) {
    if (className.startsWith("[mask-image:")) clippingBox.classList.remove(className);
  }

  reviewSection.querySelectorAll("button").forEach((button) => button.remove());

  const readMore = document.createElement("button");
  readMore.type = "button";
  readMore.className =
    "py-1 z-20 bg-ui-600 px-2 rounded text-xs my-1 absolute bottom-1 tracking-widest uppercase";
  readMore.textContent = "read more...";
  readMore.hidden = true;
  reviewSection.append(readMore);

  requestAnimationFrame(() => {
    if (!clippingBox.isConnected || !prose.isConnected || !readMore.isConnected) return;

    const isClipped = prose.getBoundingClientRect().height > clippingBox.clientHeight + 1;
    if (!isClipped) {
      readMore.remove();
      return;
    }

    const fade =
      "linear-gradient(to bottom, rgba(0, 0, 0, 1) 25%, rgba(0, 0, 0, 0.1) 85%, rgba(0, 0, 0, 0) 100%)";
    clippingBox.style.setProperty("mask-image", fade);
    clippingBox.style.setProperty("-webkit-mask-image", fade);
    readMore.hidden = false;

    readMore.addEventListener("click", () => {
      clippingBox.classList.remove("max-h-48", "overflow-hidden");
      clippingBox.style.setProperty("max-height", "none");
      clippingBox.style.setProperty("overflow", "visible");
      clippingBox.style.setProperty("mask-image", "none");
      clippingBox.style.setProperty("-webkit-mask-image", "none");
      readMore.remove();
    }, { once: true });
  });
}

interface DifficultyIconMap {
  byLevelId: Map<string, string>;
  byDifficulty: Map<string, string>;
}

function getLevelPreviewElement(card: HTMLElement | undefined): HTMLElement | null {
  if (!card) return null;
  if (card.matches(".relative.select-none.z-0.w-16[id]")) return card;
  return card.querySelector<HTMLElement>(
    ".relative.select-none.z-0.w-16[id]",
  );
}

function getLevelIdFromCard(card: HTMLElement | undefined): string | null {
  if (!card) return null;

  const levelDetails = getLevelPreviewElement(card);
  const attributeId = levelDetails?.id?.trim();
  if (attributeId) return attributeId;

  const link = card.querySelector<HTMLAnchorElement>('a[href*="/level/"]');
  if (!link) return null;

  try {
    const url = new URL(link.href, location.origin);
    const match = url.pathname.match(/^\/level\/([^/]+)\/?$/);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

function getDifficultyImage(root: HTMLElement | null | undefined): HTMLImageElement | null {
  if (!root) return null;
  const preview = getLevelPreviewElement(root) ?? root;
  const images = Array.from(preview.querySelectorAll<HTMLImageElement>("img"));

  return images.find((image) =>
    image.classList.contains("z-10") &&
    image.classList.contains("relative") &&
    !image.classList.contains("absolute"),
  ) ?? images.find((image) =>
    /(?:^|\/)diffIcon_/i.test(
      image.getAttribute("src") ?? image.currentSrc ?? image.src,
    ),
  ) ?? null;
}

function ensureDifficultyImage(root: HTMLElement | null | undefined): HTMLImageElement | null {
  if (!root) return null;
  const preview = getLevelPreviewElement(root) ?? root;
  const existing = getDifficultyImage(preview);
  if (existing) return existing;
  if (!preview.matches(".relative.select-none.z-0.w-16[id]")) return null;

  const image = document.createElement("img");
  image.alt = "";
  image.className = "scale-[200%] z-10 relative pointer-events-none";
  preview.append(image);
  return image;
}

function getDifficultyKey(level: RecordValue): string | null {
  const value = level.difficulty;
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const numeric = Number(value);
  return Number.isFinite(numeric)
    ? String(numeric)
    : String(value).trim().toLowerCase();
}

let difficultyAssetMapPromise: Promise<Map<string, string>> | null = null;

function getDifficultyAssetMap(): Promise<Map<string, string>> {
  if (!difficultyAssetMapPromise) {
    difficultyAssetMapPromise = (async () => {
      const response = await fetch(new URL("/build/manifest.json", SITE_ORIGIN), {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) return new Map<string, string>();

      const manifest = await response.json() as Record<string, unknown>;
      const assets = new Map<string, string>();
      for (const [key, rawEntry] of Object.entries(manifest)) {
        const entry = asRecord(rawEntry);
        const file = textValue(entry.file, "");
        if (!file) continue;

        const sourceNames = [key, textValue(entry.src, ""), file].join(" ");
        const match = sourceNames.match(/diffIcon_(\d{2}|auto)_btn_001/i);
        if (!match) continue;

        const fileUrl = file.startsWith("/")
          ? new URL(file, SITE_ORIGIN)
          : new URL(`/build/${file.replace(/^\/+/, "")}`, SITE_ORIGIN);
        assets.set(match[1]!, fileUrl.toString());
      }
      return assets;
    })().catch((error: unknown) => {
      console.warn("[Asymptote] Could not read the site's difficulty icon manifest.", error);
      return new Map<string, string>();
    });
  }
  return difficultyAssetMapPromise;
}

function getDifficultyAssetIndex(level: RecordValue): string | null {
  const value = level.difficulty;
  if (value === null || value === undefined || String(value).trim() === "") return null;

  const numeric = Number(value);
  if (Number.isInteger(numeric) && numeric >= 0 && numeric <= 11) {
    if (numeric === 0) return "00";
    if (numeric === 1) return "auto";
    if (numeric === 7) return "07";
    if (numeric === 8) return "08";
    if (numeric === 9) return "06";
    return String(numeric - 1).padStart(2, "0");
  }

  const normalized = String(value).trim().toLowerCase().replace(/[_-]+/g, " ");
  const namedDifficulties: Record<string, string> = {
    auto: "auto",
    unrated: "00",
    none: "00",
    na: "00",
    "n/a": "00",
    easy: "01",
    normal: "02",
    hard: "03",
    harder: "04",
    insane: "05",
    "easy demon": "07",
    "medium demon": "08",
    "hard demon": "06",
    "insane demon": "09",
    "extreme demon": "10",
  };
  return namedDifficulties[normalized] ?? null;
}

const levelDifficultyIconRequests = new Map<string, Promise<string | null>>();

function fetchLevelDifficultyIcon(levelId: string): Promise<string | null> {
  const cached = levelDifficultyIconRequests.get(levelId);
  if (cached) return cached;

  const request = (async () => {
    const response = await fetch(
      new URL(`/level/${encodeURIComponent(levelId)}`, SITE_ORIGIN),
      {
        credentials: "same-origin",
        headers: { Accept: "text/html,application/xhtml+xml" },
      },
    );
    if (!response.ok) return null;

    const html = await response.text();
    const page = new DOMParser().parseFromString(html, "text/html");
    const preview = Array.from(
      page.querySelectorAll<HTMLElement>(".relative.select-none.z-0.w-16[id]"),
    ).find((element) => element.id === levelId) ?? null;
    const image = getDifficultyImage(preview);
    const src = image?.getAttribute("src") ?? image?.currentSrc ?? image?.src;
    return src ? new URL(src, SITE_ORIGIN).toString() : null;
  })().catch((error: unknown) => {
    console.warn(`[Asymptote] Could not resolve the difficulty face for level ${levelId}.`, error);
    return null;
  });

  levelDifficultyIconRequests.set(levelId, request);
  void request.then((source) => {
    if (!source && levelDifficultyIconRequests.get(levelId) === request) {
      levelDifficultyIconRequests.delete(levelId);
    }
  });
  return request;
}

function readDifficultyIconMap(nativeList: HTMLElement): DifficultyIconMap {
  const byLevelId = new Map<string, string>();
  const byDifficulty = new Map<string, string>();
  const conflictingDifficultyKeys = new Set<string>();

  const nativeCards = Array.from(
    nativeList.querySelectorAll<HTMLElement>(CARD_SELECTOR),
  );

  for (const card of nativeCards) {
    const levelId = getLevelIdFromCard(card);
    const image = getDifficultyImage(card);
    const src = image?.getAttribute("src") ?? image?.currentSrc ?? image?.src;
    if (levelId && src) byLevelId.set(levelId, src);
  }

  const pageElement = document.querySelector<HTMLScriptElement>(
    'script[data-page="app"][type="application/json"]',
  );
  if (pageElement?.textContent) {
    try {
      const page = JSON.parse(pageElement.textContent) as {
        props?: { reviews?: { data?: RecordValue[] } };
      };
      const initialReviews = page.props?.reviews?.data ?? [];

      for (const review of initialReviews) {
        const level = asRecord(review.level);
        const levelId = textValue(level.id ?? review.level_id, "");
        const key = getDifficultyKey(level);
        if (!levelId || !key) continue;

        const nativeCard = nativeCards.find(
          (candidate) => getLevelIdFromCard(candidate) === levelId,
        );
        const source = getDifficultyImage(nativeCard);
        const src = source?.getAttribute("src") ?? source?.currentSrc ?? source?.src;
        if (!src) continue;

        const existing = byDifficulty.get(key);
        if (existing && existing !== src) {
          conflictingDifficultyKeys.add(key);
        } else if (!conflictingDifficultyKeys.has(key)) {
          byDifficulty.set(key, src);
        }
      }
    } catch {
    }
  }

  for (const key of conflictingDifficultyKeys) byDifficulty.delete(key);
  return { byLevelId, byDifficulty };
}

function createPermalinkMenu(reviewId: string): HTMLElement {
  const container = document.createElement("div");
  container.className = "x space-x-2 items-center bg-ui-800 px-1.5 p-1 rounded-md";

  const popover = document.createElement("div");
  popover.className = "relative select-none cursor-pointer";

  const triggerOuter = document.createElement("div");
  triggerOuter.setAttribute("role", "button");
  triggerOuter.setAttribute("tabindex", "0");
  triggerOuter.setAttribute("aria-label", "Review options");
  triggerOuter.setAttribute("aria-haspopup", "menu");
  triggerOuter.setAttribute("aria-expanded", "false");

  const triggerInner = document.createElement("div");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "size-5");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("fill", "currentColor");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute(
    "d",
    "M3 10a1.5 1.5 0 1 1 3 0a1.5 1.5 0 0 1-3 0m5.5 0a1.5 1.5 0 1 1 3 0a1.5 1.5 0 0 1-3 0m7-1.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 0 0 0-3",
  );
  path.setAttribute("fill", "currentColor");
  svg.append(path);
  triggerInner.append(svg);
  triggerOuter.append(triggerInner);

  const backdrop = document.createElement("div");
  backdrop.className = "fixed inset-0 z-40";
  backdrop.style.display = "none";

  const menuWrapper = document.createElement("div");
  menuWrapper.className = "absolute z-50 rounded-md shadow-lg w-48 origin-bottom-right right-0 bottom-0 mb-8";
  menuWrapper.style.display = "none";

  const menu = document.createElement("div");
  menu.className = "dropdown rounded-md bg-ui-900 border border-ui-700 divide-y divide-ui-700";
  const permalink = document.createElement("a");
  permalink.className = "block rounded-t px-2 py-1 hover:bg-ui-700";
  permalink.href = internalUrl(`/review/${encodeURIComponent(reviewId)}`);
  permalink.textContent = "Permalink";
  menu.append(permalink);
  menuWrapper.append(menu);

  const close = () => {
    backdrop.style.display = "none";
    menuWrapper.style.display = "none";
    triggerOuter.setAttribute("aria-expanded", "false");
  };
  const open = () => {
    backdrop.style.display = "";
    menuWrapper.style.display = "";
    triggerOuter.setAttribute("aria-expanded", "true");
  };
  const toggle = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    if (menuWrapper.style.display === "none") open();
    else close();
  };

  triggerOuter.addEventListener("click", toggle);
  triggerOuter.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") toggle(event);
    else if (event.key === "Escape") close();
  });
  backdrop.addEventListener("click", close);

  popover.append(triggerOuter, backdrop, menuWrapper);
  container.append(popover);
  return container;
}

export type DropdownItem<T extends string> = { value: T; label: string };

export interface DropdownWidget {
  root: HTMLElement;
  group: HTMLDivElement;
  label: HTMLElement;
  close(): void;
}

export function createDropdownWidget<T extends string>(
  template: HTMLElement,
  groupClassName: string,
  datasetName: string,
  ariaLabel: string,
  title: string,
  items: DropdownItem<T>[],
  onSelect: (value: T, label: string) => void,
): DropdownWidget {
  const root = template.cloneNode(true) as HTMLElement;
  root.dataset[datasetName] = "true";
  root.setAttribute("aria-label", ariaLabel);
  root.title = title;

  const trigger = root.firstElementChild?.firstElementChild as HTMLElement | null;
  const label = trigger?.querySelector<HTMLElement>("span") ?? null;
  const backdrop = root.querySelector<HTMLElement>(".fixed.inset-0.z-40");
  const menuWrapper = Array.from(root.children).find(
    (child): child is HTMLElement => child instanceof HTMLElement &&
      child.classList.contains("absolute") && child.querySelector(".dropdown") !== null,
  ) ?? null;
  const menu = menuWrapper?.querySelector<HTMLElement>(".dropdown") ?? null;

  if (!trigger || !label || !backdrop || !menuWrapper || !menu) {
    throw new Error(`Could not prepare the ${ariaLabel} dropdown.`);
  }

  const close = () => {
    backdrop.style.display = "none";
    menuWrapper.style.display = "none";
    trigger.setAttribute("aria-expanded", "false");
  };
  const open = () => {
    backdrop.style.display = "";
    menuWrapper.style.display = "";
    trigger.setAttribute("aria-expanded", "true");
  };

  const optionClassName = menu.firstElementChild instanceof HTMLElement
    ? menu.firstElementChild.className
    : "px-2 py-1 text-sm cursor-pointer hover:bg-ui-700 first:rounded-t last:rounded-b";
  menu.replaceChildren();
  for (const item of items) {
    const option = document.createElement("div");
    option.className = optionClassName;
    option.textContent = item.label;
    option.dataset.value = item.value;
    option.setAttribute("role", "option");
    option.addEventListener("click", (event) => {
      event.stopPropagation();
      label.textContent = item.label;
      close();
      onSelect(item.value, item.label);
    });
    menu.append(option);
  }

  trigger.setAttribute("role", "button");
  trigger.setAttribute("tabindex", "0");
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "false");
  trigger.addEventListener("click", (event) => {
    event.stopPropagation();
    if (menuWrapper.style.display === "none") open();
    else close();
  });
  trigger.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (menuWrapper.style.display === "none") open();
      else close();
    } else if (event.key === "Escape") {
      close();
    }
  });
  backdrop.addEventListener("click", close);

  const group = document.createElement("div");
  group.className = groupClassName;
  group.append(root);

  return { root, group, label, close };
}

export function mountReviewsPage(
  callbacks: ReviewsPageCallbacks,
  options: { showFeedMode: boolean },
): ReviewsPageController {
  const isDedicatedUserReviewsRoute = /^\/user\/[^/]+\/reviews\/?$/.test(location.pathname);

  const findReviewsContainer = (candidateHeading: HTMLElement | undefined): HTMLElement | null => {
    const headingRow = candidateHeading?.parentElement;
    const hasUserReviewControls = isDedicatedUserReviewsRoute && headingRow !== null &&
      headingRow !== undefined && Array.from(headingRow.children).some(
        (element) => element instanceof HTMLElement && element !== candidateHeading &&
          element.querySelector(".relative.select-none.cursor-pointer") !== null,
      );
    let ancestor = headingRow?.parentElement ?? null;
    for (let depth = 0; ancestor && depth < 8; depth += 1, ancestor = ancestor.parentElement) {
      const children = Array.from(ancestor.children).filter(
        (element): element is HTMLElement => element instanceof HTMLElement,
      );
      const hasReviewList = children.some((element) =>
        element.classList.contains("y") && element.classList.contains("space-y-2") &&
        !element.dataset.asymptoteReviewList,
      );
      const pagerCount = children.filter((element) =>
        element.classList.contains("x") && element.classList.contains("justify-center"),
      ).length;
      const containsHeadingRow = headingRow !== null && headingRow !== undefined &&
        children.includes(headingRow);
      if (hasReviewList && (pagerCount >= 2 || isDedicatedUserReviewsRoute)) return ancestor;
      if (hasUserReviewControls && containsHeadingRow) return ancestor;
    }
    return null;
  };

  const findReviewsHeading = (): HTMLElement | undefined => {
    const headings = Array.from(document.querySelectorAll<HTMLElement>("h1, h2, h3"));
    const exactMatches = headings.filter((element) =>
      element.textContent?.trim().toLowerCase() === "reviews",
    );
    const candidates = isDedicatedUserReviewsRoute
      ? [
          ...exactMatches,
          ...headings.filter((element) =>
            !exactMatches.includes(element) && /reviews/i.test(element.textContent ?? ""),
          ),
        ]
      : exactMatches;

    return candidates.find((candidate) => findReviewsContainer(candidate) !== null);
  };

  const heading = findReviewsHeading();
  const headingRow = heading?.parentElement;
  const mainContainer = findReviewsContainer(heading);

  if (!heading || !headingRow || !mainContainer) {
    throw new Error("Could not find the Hyperbolus Reviews page heading/container.");
  }

  const directChildren = Array.from(mainContainer.children).filter(
    (element): element is HTMLElement => element instanceof HTMLElement,
  );
  const nativeListCandidates = directChildren.filter(
    (element) => element.classList.contains("y") &&
      element.classList.contains("space-y-2") &&
      !element.dataset.asymptoteReviewList,
  );
  let nativeList = nativeListCandidates.find((element) =>
    Boolean(element.querySelector(CARD_SELECTOR)),
  ) ?? nativeListCandidates[0] ?? null;
  let nativeCountRow = directChildren.find(
    (element) => element.classList.contains("x") &&
      element.classList.contains("justify-between") &&
      element.textContent?.includes("results per page"),
  ) ?? null;
  const nativePaginators = directChildren.filter(
    (element) => element.classList.contains("x") && element.classList.contains("justify-center"),
  );

  if (isDedicatedUserReviewsRoute) {
    if (!nativeList) {
      nativeList = document.createElement("div");
      nativeList.className = "y space-y-2";
      mainContainer.insertBefore(nativeList, nativeCountRow);
    }
    if (!nativeCountRow) {
      nativeCountRow = document.createElement("div");
      nativeCountRow.className = "x justify-between items-center text-sm";
      nativeCountRow.hidden = true;
      mainContainer.append(nativeCountRow);
    }
    while (nativePaginators.length < 2) {
      const pagination = document.createElement("div");
      pagination.className = "x justify-center";
      const paginationInner = document.createElement("div");
      paginationInner.className = "x items-center gap-1";
      pagination.append(paginationInner);
      pagination.hidden = true;
      mainContainer.append(pagination);
      nativePaginators.push(pagination);
    }
  }

  if (!nativeList || !nativeCountRow || nativePaginators.length < 2) {
    throw new Error(
      "Could not locate the native review list, count row, or pagination.",
    );
  }

  const nativeTemplate = nativeList.firstElementChild as HTMLElement | null;

  const nativeCards = Array.from(
    nativeList.querySelectorAll<HTMLElement>(CARD_SELECTOR),
  );

  const currentUserId = findCurrentUserId(nativeList);

  const restoreNativeCardVisibility = (item: HTMLElement) => {
    if (item.dataset.asymptoteMutedDisplay === undefined) return;
    const originalDisplay = item.dataset.asymptoteMutedDisplay;
    const originalPriority = item.dataset.asymptoteMutedDisplayPriority ?? "";
    item.hidden = item.dataset.asymptoteMutedHidden === "true";
    if (originalDisplay) {
      item.style.setProperty("display", originalDisplay, originalPriority);
    } else {
      item.style.removeProperty("display");
    }
    delete item.dataset.asymptoteMutedDisplay;
    delete item.dataset.asymptoteMutedDisplayPriority;
    delete item.dataset.asymptoteMutedHidden;
  };

  const applyNativeMutedFilter = (mutedUserIds: Set<string>, enabled: boolean) => {
    for (const card of nativeList.querySelectorAll<HTMLElement>(CARD_SELECTOR)) {
      let listItem = card;
      while (listItem.parentElement && listItem.parentElement !== nativeList) {
        listItem = listItem.parentElement;
      }
      if (listItem.parentElement !== nativeList) continue;

      const profileLink = card.querySelector<HTMLAnchorElement>('a[href*="/user/"]');
      const authorId = profileLink
        ? getUserIdFromHref(profileLink.getAttribute("href") ?? profileLink.href)
        : null;
      const shouldHide = enabled && authorId !== null && mutedUserIds.has(authorId);

      if (shouldHide) {
        if (listItem.dataset.asymptoteMutedDisplay === undefined) {
          listItem.dataset.asymptoteMutedDisplay = listItem.style.getPropertyValue("display");
          listItem.dataset.asymptoteMutedDisplayPriority =
            listItem.style.getPropertyPriority("display");
          listItem.dataset.asymptoteMutedHidden = String(listItem.hidden);
        }
        listItem.hidden = true;
        listItem.style.setProperty("display", "none", "important");
      } else {
        restoreNativeCardVisibility(listItem);
      }
    }
  };

  let nativeMutedUserIds = new Set<string>();
  let nativeMutedFilterEnabled = false;
  const applyCurrentNativeMutedFilter = () => {
    applyNativeMutedFilter(nativeMutedUserIds, nativeMutedFilterEnabled);
  };
  const nativeListObserver = new MutationObserver(applyCurrentNativeMutedFilter);
  nativeListObserver.observe(nativeList, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["href"],
  });

  const nativeBodyTemplate = nativeCards
    .map((card) => findReviewBodySection(card))
    .find((section): section is HTMLElement => section !== null) ?? null;

  const difficultyIcons = readDifficultyIconMap(nativeList);
  const nativeTopPagination = nativePaginators[0] as HTMLElement;
  const nativeBottomPagination = nativePaginators[1] as HTMLElement;
  const createFallbackReviewTemplate = (): HTMLElement => {
    const wrapper = document.createElement("div");
    const card = document.createElement("div");
    card.className = "y items-center rounded-lg shadow bg-ui-900 p-2 relative z-0";

    const background = document.createElement("div");
    background.className = "absolute inset-0";

    const levelPreview = document.createElement("div");
    levelPreview.className = "relative select-none z-0 w-16";
    levelPreview.id = "";

    const levelNameLink = document.createElement("a");
    levelNameLink.className = "font-bold";
    levelNameLink.href = "/level/";

    const creatorLink = document.createElement("a");
    creatorLink.href = "/profile/";

    const levelRow = document.createElement("div");
    levelRow.className = "x items-center gap-2";
    levelRow.append(levelPreview, levelNameLink, creatorLink);

    const ratingsGroup = document.createElement("div");
    ratingsGroup.className = "x items-stretch h-full text-sm";
    for (let index = 0; index < 3; index += 1) {
      const ratingBox = document.createElement("div");
      ratingBox.className = "y items-end";
      const rating = document.createElement("span");
      rating.className = "font-bold text-2xl";
      ratingBox.append(rating);
      ratingsGroup.append(ratingBox);
    }

    const bottomRow = document.createElement("div");
    bottomRow.className = "mt-2 w-full x items-center justify-between";
    const authorLink = document.createElement("a");
    authorLink.href = "/user/";
    bottomRow.append(authorLink);

    const timeTooltip = document.createElement("div");
    timeTooltip.className = "group/tooltip select-none";
    const relativeTime = document.createElement("div");
    relativeTime.className = "static";
    const exactTime = document.createElement("span");
    exactTime.className = "block text-center";
    timeTooltip.append(relativeTime, exactTime);
    bottomRow.append(timeTooltip);

    const actionContainer = document.createElement("div");
    actionContainer.className = "x gap-2 items-end";

    card.append(background, levelRow, ratingsGroup, bottomRow, actionContainer);
    wrapper.append(card);
    return wrapper;
  };

  const nativeTemplateHasCard = Boolean(
    nativeTemplate && (nativeTemplate.matches(CARD_SELECTOR) || nativeTemplate.querySelector(CARD_SELECTOR)),
  );
  const template = nativeTemplateHasCard
    ? nativeTemplate!.cloneNode(true) as HTMLElement
    : createFallbackReviewTemplate();

  template.classList.remove(
    "opacity-0",
    "-translate-x-6",
    "fade-enter-active",
    "fade-enter-from",
    "fade-enter-to",
    "fade-leave-active",
    "fade-leave-from",
    "fade-leave-to",
  );
  template.style.removeProperty("opacity");
  template.style.removeProperty("transform");
  template.style.removeProperty("transition");
  template.style.removeProperty("transition-delay");
  template.style.removeProperty("transition-duration");

  const headerControls = Array.from(headingRow.children).find(
    (element): element is HTMLElement =>
      element instanceof HTMLElement && element !== heading,
  );
  if (!headerControls) {
    throw new Error("Could not find the native review sorting controls.");
  }

  const nativeFilterControl = Array.from(
    headerControls.querySelectorAll<HTMLElement>(".relative.select-none.cursor-pointer"),
  ).find((control) => {
    const menu = control.querySelector<HTMLElement>(".dropdown");
    if (!menu) return false;
    const labels = Array.from(menu.children).map((child) =>
      child.textContent?.trim().toLowerCase() ?? "",
    );
    return labels.includes("all") && labels.includes("ratings only") &&
      labels.includes("reviews only");
  }) ?? null;
  const nativeFilterGroup = nativeFilterControl
    ? Array.from(headerControls.children).find((element) =>
        element instanceof HTMLElement && element.contains(nativeFilterControl),
      ) as HTMLElement | undefined
    : undefined;
  const nativeFilterOriginalDisplay = nativeFilterGroup?.style.display ?? "";
  const nativeFilterOriginalPriority = nativeFilterGroup?.style.getPropertyPriority("display") ?? "";
  if (nativeFilterGroup) {
    nativeFilterGroup.style.setProperty("display", "none", "important");
  }

  const nativeSortDropdown = headerControls.querySelector<HTMLElement>(
    ".relative.select-none.cursor-pointer",
  );
  if (!nativeSortDropdown) {
    throw new Error("Could not find a native dropdown to use as a filter-control template.");
  }

  const contentFilterTemplate = nativeFilterControl ?? nativeSortDropdown;
  const contentFilterLabels: Record<ReviewContentFilter, string> = {
    all: "All",
    "reviews-only": "Reviews Only",
    "long-reviews-only": "Long Reviews Only",
  };
  const contentFilterWidget = createDropdownWidget<ReviewContentFilter>(
    contentFilterTemplate,
    nativeFilterGroup?.className ?? "x space-x-2 items-center",
    "asymptoteContentFilter",
    "Review content filter",
    "Review content filter",
    (Object.entries(contentFilterLabels) as [ReviewContentFilter, string][]).map(
      ([value, label]) => ({ value, label }),
    ),
    (value) => callbacks.onContentFilterChange(value),
  );
  contentFilterWidget.group.dataset.asymptoteContentFilterGroup = "true";
  if (nativeFilterGroup) {
    headerControls.insertBefore(contentFilterWidget.group, nativeFilterGroup);
  } else {
    const directionGroup = Array.from(headerControls.children).find((element) =>
      /ascending|descending/i.test(element.textContent ?? ""),
    );
    if (directionGroup) headerControls.insertBefore(contentFilterWidget.group, directionGroup);
    else headerControls.append(contentFilterWidget.group);
  }

  const modeLabels: Record<FeedMode, string> = {
    all: "Include Muted",
    "exclude-muted": "Exclude Muted",
    "following-only": "Following Only",
  };
  const modeWidget = options.showFeedMode
    ? createDropdownWidget<FeedMode>(
        nativeSortDropdown,
        "flex space-x-2 items-center",
        "asymptoteFeedControl",
        "Feed filter",
        "Feed filter",
        (Object.entries(modeLabels) as [FeedMode, string][]).map(([value, label]) => ({
          value,
          label,
        })),
        (value) => callbacks.onModeChange(value),
      )
    : null;
  if (modeWidget) {
    modeWidget.group.dataset.asymptoteFeedControlGroup = "true";
    const directionGroup = Array.from(headerControls.children).find((element) =>
      /ascending|descending/i.test(element.textContent ?? ""),
    );
    if (directionGroup) headerControls.insertBefore(modeWidget.group, directionGroup);
    else headerControls.append(modeWidget.group);
  }

  const customList = document.createElement("div");
  let lastRenderedReviews: Review[] | null = null;
  customList.className = "y space-y-2";
  customList.dataset.asymptoteReviewList = "true";
  customList.hidden = true;
  mainContainer.insertBefore(customList, nativeList.nextSibling);

  const createPagination = (nativePagination: HTMLElement): HTMLDivElement => {
    const outer = nativePagination.cloneNode(false) as HTMLDivElement;
    const nativeInner = nativePagination.firstElementChild;
    if (!nativeInner) {
      throw new Error("Could not clone the native pagination container.");
    }
    const inner = nativeInner.cloneNode(false) as HTMLElement;
    inner.replaceChildren();
    outer.append(inner);
    outer.hidden = true;
    outer.removeAttribute("style");
    return outer;
  };

  const topPagination = createPagination(nativeTopPagination);
  const bottomPagination = createPagination(nativeBottomPagination);
  mainContainer.insertBefore(topPagination, nativeTopPagination);
  mainContainer.insertBefore(bottomPagination, nativeBottomPagination);

  const customCountRow = document.createElement("div");
  customCountRow.className = "x justify-between items-center text-sm px-2 !mt-0.5";
  customCountRow.hidden = true;
  const customCount = document.createElement("div");
  const customPerPage = document.createElement("div");
  customPerPage.className = "x items-center space-x-1";
  const customPageSize = document.createElement("span");
  customPageSize.className = "text-sm rounded-md border border-ui-700 px-1 py-0.5";
  const customPageSizeText = document.createElement("span");
  customPageSizeText.className = "pb-0.5";
  customPageSizeText.textContent = "results per page";
  customPerPage.append(customPageSize, customPageSizeText);
  customCountRow.append(customCount, customPerPage);
  mainContainer.insertBefore(customCountRow, nativeCountRow.nextSibling);

  const setRating = (container: HTMLElement, value: unknown) => {
    const number = container.querySelector<HTMLElement>(".font-bold.text-2xl");
    if (!number) return;
    number.replaceChildren(document.createTextNode(value == null ? "-" : String(value)));
    const denominator = document.createElement("span");
    denominator.className = "text-sm font-normal text-ui-700";
    denominator.textContent = "/10";
    number.append(denominator);
  };

  const renderReviewCard = (review: Review): HTMLElement => {
    const wrapper = template.cloneNode(true) as HTMLElement;
    const card = wrapper.querySelector<HTMLElement>(CARD_SELECTOR);
    if (!card) return wrapper;

    const level = asRecord(review.level);
    const author = asRecord(review.author);
    const userId = textValue(author.id ?? review.user_id, "");
    const rawReviewHtml = typeof review.review === "string" ? review.review : "";
    const reviewHasWrittenText = hasWrittenReviewText(rawReviewHtml);

    wrapper.querySelectorAll<HTMLElement>("span.ml-4.text-xs.font-bold.bg-amber-500")
      .forEach((label) => {
        const text = label.textContent?.trim();
        if (text === "Your Rating" || text === "Your Review") label.remove();
      });
    card.classList.remove("border-2", "border-amber-500", "-mt-0.5");

    if (currentUserId && userId === currentUserId) {
      const hasWrittenReview = reviewHasWrittenText;
      const ownershipLabel = document.createElement("span");
      ownershipLabel.className = "ml-4 text-xs font-bold bg-amber-500 w-fit text-black px-1.5 rounded-t";
      ownershipLabel.textContent = hasWrittenReview ? "Your Review" : "Your Rating";
      (card.parentElement ?? wrapper).insertBefore(ownershipLabel, card);
      card.classList.add("-mt-0.5", "border-2", "border-amber-500");
    }

    const levelId = textValue(level.id ?? review.level_id, "");
    const authorName = textValue(author.name, userId ? `User ${userId}` : "Unknown user");
    const avatarUrl = typeof author.avatar_url === "string" ? author.avatar_url : "";
    const createdAt = textValue(review.created_at, "");
    const levelName = textValue(level.name, `Level ${levelId}`);
    const creator = textValue(level.creator, "");
    const reviewId = String(review.id);

    const background = card.querySelector<HTMLElement>(":scope > .absolute.inset-0");
    if (background && levelId) {
      const thumbnail = `https://levelthumbs.prevter.me/thumbnail/${encodeURIComponent(levelId)}/small`;
      background.style.backgroundImage = `url("${thumbnail}")`;
    }

    const levelLinks = Array.from(card.querySelectorAll<HTMLAnchorElement>('a[href*="/level/"]'));
    for (const link of levelLinks) link.href = internalUrl(`/level/${encodeURIComponent(levelId)}`);
    const levelDetails = getLevelPreviewElement(card);
    if (levelDetails) {
      if (levelId) levelDetails.id = levelId;
      levelDetails.setAttribute("name", levelName);
      levelDetails.setAttribute("creator", creator);
      levelDetails.setAttribute("description", textValue(level.description, ""));
      for (const key of ["coins", "coins_verified", "stars", "length", "objects", "downloads", "likes", "song_id", "song_name", "song_author", "song_url", "difficulty", "featured", "epic"]) {
        const value = level[key];
        if (value !== null && value !== undefined) {
          levelDetails.setAttribute(key, String(value));
        } else {
          levelDetails.removeAttribute(key);
        }
      }
    }
    const levelNameLink = levelLinks.find((link) => link.classList.contains("font-bold")) ?? levelLinks[1];
    if (levelNameLink) levelNameLink.textContent = levelName;

    const creatorLink = card.querySelector<HTMLAnchorElement>('a[href*="/profile/"]');
    if (creatorLink) {
      creatorLink.textContent = creator;
      if (creator) {
        creatorLink.href = internalUrl(`/profile/${encodeURIComponent(creator)}`);
        creatorLink.hidden = false;
      } else {
        creatorLink.hidden = true;
      }
    }

    if (levelDetails) syncLevelDecorationOverlays(levelDetails, level);

    const difficultyIcon = ensureDifficultyImage(levelDetails ?? card);
    if (difficultyIcon) {
      const iconSource = difficultyIcons.byLevelId.get(levelId);

      if (iconSource) {
        difficultyIcon.src = new URL(iconSource, SITE_ORIGIN).toString();
        difficultyIcon.style.removeProperty("visibility");
      } else {
        difficultyIcon.style.visibility = "hidden";
        void (async () => {
          const assetIndex = getDifficultyAssetIndex(level);
          const assets = assetIndex ? await getDifficultyAssetMap() : new Map<string, string>();
          let resolved = (assetIndex ? assets.get(assetIndex) : undefined) ?? null;
          if (!resolved && levelId) {
            resolved = await fetchLevelDifficultyIcon(levelId);
          }

          if (resolved) {
            if (levelId) difficultyIcons.byLevelId.set(levelId, resolved);
          }

          if (!wrapper.isConnected) return;
          if (resolved) {
            difficultyIcon.src = new URL(resolved, SITE_ORIGIN).toString();
            difficultyIcon.style.removeProperty("visibility");
          } else {
            difficultyIcon.remove();
          }
        })();
      }
    }

    const ratingsGroup = Array.from(card.querySelectorAll<HTMLElement>("div")).find(
      (element) => element.classList.contains("x") &&
        element.classList.contains("items-stretch") &&
        element.classList.contains("h-full") &&
        element.classList.contains("text-sm"),
    );
    if (ratingsGroup) {
      const ratingBoxes = Array.from(ratingsGroup.children).filter(
        (element): element is HTMLElement =>
          element instanceof HTMLElement && element.classList.contains("y") &&
          element.classList.contains("items-end"),
      );
      if (ratingBoxes[0]) setRating(ratingBoxes[0], review.rating_overall);
      if (ratingBoxes[1]) setRating(ratingBoxes[1], review.rating_visuals);
      if (ratingBoxes[2]) setRating(ratingBoxes[2], review.rating_gameplay);
    }

    const authorProfileLink = card.querySelector<HTMLAnchorElement>('a[href*="/user/"]');
    let bottomRow: HTMLElement | null = authorProfileLink;
    while (bottomRow && bottomRow.parentElement !== card) {
      bottomRow = bottomRow.parentElement;
    }

    if (!bottomRow) {
      bottomRow = Array.from(card.children).find(
        (element): element is HTMLElement =>
          element instanceof HTMLElement &&
          element.querySelector('a[href*="/user/"]') !== null &&
          Array.from(element.querySelectorAll<HTMLElement>("div")).some((candidate) =>
            candidate.classList.contains("group/tooltip") &&
            candidate.classList.contains("select-none") &&
            candidate.querySelector(":scope > .static") !== null,
          ),
      ) ?? Array.from(card.children).find(
        (element): element is HTMLElement =>
          element instanceof HTMLElement && element.classList.contains("mt-2") &&
          element.classList.contains("w-full"),
      ) ?? null;
    }

    if (bottomRow) {
      const userLinks = Array.from(bottomRow.querySelectorAll<HTMLAnchorElement>('a[href*="/user/"]'));
      for (const link of userLinks) {
        if (userId) {
          link.href = internalUrl(`/user/${encodeURIComponent(userId)}`);
          link.setAttribute("aria-label", `View ${authorName}'s profile`);
        }
      }

      syncCosmeticTextLayers(bottomRow, authorName);
      updateSupporterBadge(bottomRow, author);
      applyAuthorFormatting(bottomRow, author);

      const avatars = Array.from(bottomRow.querySelectorAll<HTMLImageElement>("img"));
      for (const avatar of avatars) {
        if (avatarUrl) {
          avatar.src = avatarUrl;
          avatar.alt = authorName;
        } else {
          avatar.remove();
        }
      }

      const banner = Array.from(bottomRow.querySelectorAll<HTMLElement>("div")).find(
        (element) => element.classList.contains("box") && element.classList.contains("shadow-xl"),
      );
      if (banner) {
        banner.style.backgroundImage = typeof author.banner_url === "string"
          ? `url("${author.banner_url}")`
          : "none";
      }

      const customTitle = Array.from(bottomRow.querySelectorAll<HTMLElement>("span")).find(
        (element) => element.classList.contains("text-base") && element.classList.contains("font-normal"),
      );
      if (customTitle) {
        const title = textValue(author.custom_title, "");
        customTitle.textContent = title;
        customTitle.hidden = !title;
      }

      const timeTooltip = Array.from(bottomRow.querySelectorAll<HTMLElement>("div")).find(
        (element) => element.classList.contains("group/tooltip") &&
          element.classList.contains("select-none") &&
          element.querySelector(":scope > .static") !== null,
      );
      const date = new Date(createdAt);
      if (timeTooltip) {
        const relative = timeTooltip.querySelector<HTMLElement>(":scope > .static");
        if (relative) relative.textContent = relativeTime(createdAt);
        const exact = timeTooltip.querySelector<HTMLElement>("span.block.text-center");
        if (exact && Number.isFinite(date.getTime())) exact.textContent = date.toLocaleString();
      }

    }

    const reviewHtml = reviewHasWrittenText ? rawReviewHtml.trim() : "";
    updateReviewBody(card, reviewHtml, reviewHasWrittenText, nativeBodyTemplate);

    const actionContainer = card.querySelector<HTMLElement>(".x.gap-2.items-end");
    if (actionContainer) {
      actionContainer.replaceChildren(createPermalinkMenu(reviewId));
    }

    return wrapper;
  };

  const renderPaginator = (
    target: HTMLElement,
    state: ReviewsPageViewState,
  ) => {
    const inner = target.firstElementChild as HTMLElement;
    inner.replaceChildren();

    const leftArrowPath =
      "M12.79 5.23a.75.75 0 0 1-.02 1.06L8.832 10l3.938 3.71a.75.75 0 1 1-1.04 1.08l-4.5-4.25a.75.75 0 0 1 0-1.08l4.5-4.25a.75.75 0 0 1 1.06.02z";
    const rightArrowPath =
      "M7.21 14.77a.75.75 0 0 1-.02-1.06L11.168 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06.02z";

    const addRefreshButton = () => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "mr-2 px-2 transition-colors hover:text-ui-500 inline-flex items-center justify-center bg-transparent border-0 text-inherit";
      button.setAttribute("aria-label", "Refresh Following Only feed");
      button.title = "Refresh Following Only feed";
      button.disabled = state.busy;
      if (state.busy) {
        button.setAttribute("aria-disabled", "true");
        button.classList.add("opacity-50", "pointer-events-none");
      } else {
        button.addEventListener("click", () => callbacks.onRefresh());
      }

      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "2");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("class", "w-4 h-4");
      svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute(
        "d",
        "M20 7v5h-5M4 17v-5h5M5.64 5.64A9 9 0 0 1 20 12M4 12a9 9 0 0 0 14.36 6.36",
      );
      svg.append(path);
      button.append(svg);
      inner.append(button);
    };

    const addPageLink = (page: number) => {
      const link = document.createElement("a");
      link.href = "#";
      link.className = page === state.page
        ? "px-2 transition-colors hover:text-ui-500 bg-ui-700"
        : "px-2 transition-colors hover:text-ui-500";
      link.textContent = String(page);
      if (page === state.page) link.setAttribute("aria-current", "page");
      link.setAttribute("aria-label", `Page ${page}`);
      const isPendingPage = state.canLoadMore && page === highestAvailablePage;
      if (isPendingPage) {
        link.dataset.asymptotePendingPage = "true";
        link.title = "Load this page";
      } else {
        link.title = "Already loaded — switch instantly";
      }
      if (state.busy) {
        link.setAttribute("aria-disabled", "true");
        link.classList.add("pointer-events-none", "opacity-50");
      } else {
        link.addEventListener("click", (event) => {
          event.preventDefault();
          callbacks.onPageChange(page);
        });
      }
      inner.append(link);
    };

    const addArrowLink = (direction: "previous" | "next", path: string, page: number) => {
      const link = document.createElement("a");
      link.href = "#";
      link.className = "hidden sm:flex px-1 hover:text-ui-500";
      link.setAttribute("aria-label", direction === "previous" ? "Previous page" : "Next page");
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 20 20");
      svg.setAttribute("fill", "currentColor");
      svg.setAttribute("class", "w-5 h-5");
      const pathElement = document.createElementNS("http://www.w3.org/2000/svg", "path");
      pathElement.setAttribute("fill-rule", "evenodd");
      pathElement.setAttribute("clip-rule", "evenodd");
      pathElement.setAttribute("d", path);
      svg.append(pathElement);
      link.append(svg);
      if (state.busy) {
        link.setAttribute("aria-disabled", "true");
        link.classList.add("pointer-events-none", "opacity-50");
      } else {
        link.addEventListener("click", (event) => {
          event.preventDefault();
          callbacks.onPageChange(page);
        });
      }
      inner.append(link);
    };

    const highestAvailablePage = Math.max(1, state.page, state.availablePages);
    const addEllipsis = (firstHiddenPage: number, lastHiddenPage: number) => {
      const ellipsis = document.createElement("span");
      ellipsis.className = "cursor-pointer hover:text-ui-500";
      ellipsis.textContent = "...";
      ellipsis.title = "Jump to specific page";
      ellipsis.setAttribute("role", "button");
      ellipsis.setAttribute("tabindex", state.busy ? "-1" : "0");
      if (state.busy) {
        ellipsis.setAttribute("aria-disabled", "true");
        ellipsis.classList.add("opacity-50", "pointer-events-none");
      } else {
        const jumpToPage = () => {
          const suggestedPage = Math.floor((firstHiddenPage + lastHiddenPage) / 2);
          const entered = window.prompt("Jump to page:", String(suggestedPage));
          if (entered === null) return;
          const page = Number(entered.trim());
          if (Number.isInteger(page) && page >= 1) callbacks.onPageChange(page);
        };
        ellipsis.addEventListener("click", jumpToPage);
        ellipsis.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            jumpToPage();
          }
        });
      }
      inner.append(ellipsis);
    };

    if (state.mode === "following-only") addRefreshButton();
    if (state.page > 1) addArrowLink("previous", leftArrowPath, state.page - 1);

    for (const item of getPaginationItems(state.page, highestAvailablePage)) {
      if (item.type === "page") addPageLink(item.page);
      else addEllipsis(item.firstHiddenPage, item.lastHiddenPage);
    }

    if (state.page < highestAvailablePage || state.canNext) {
      addArrowLink("next", rightArrowPath, state.page + 1);
    }
  };

  const setElementVisible = (element: HTMLElement, visible: boolean) => {
    element.hidden = !visible;
    if (visible) {
      element.style.removeProperty("display");
    } else {
      element.style.setProperty("display", "none", "important");
    }
  };

  const updateVisibility = (customMode: boolean) => {
    setElementVisible(nativeList, !customMode);
    setElementVisible(nativeCountRow, !customMode);
    setElementVisible(nativeTopPagination, !customMode);
    setElementVisible(nativeBottomPagination, !customMode);
    setElementVisible(customList, customMode);
    setElementVisible(customCountRow, customMode);
    setElementVisible(topPagination, customMode);
    setElementVisible(bottomPagination, customMode);
  };

  return {
    update(state) {
      contentFilterWidget.label.textContent = contentFilterLabels[state.contentFilter];
      contentFilterWidget.close();
      if (modeWidget) {
        modeWidget.label.textContent = modeLabels[state.mode];
        modeWidget.close();
      }
      const customMode = state.useCustomResults;
      customPageSize.textContent = String(DISPLAY_PAGE_SIZE);
      updateVisibility(customMode);

      nativeMutedUserIds = new Set(state.muted.map(String));
      nativeMutedFilterEnabled = options.showFeedMode && state.mode === "exclude-muted";
      applyCurrentNativeMutedFilter();

      if (!customMode) return;

      const reviewsUnchanged = lastRenderedReviews !== null &&
        lastRenderedReviews.length === state.reviews.length &&
        lastRenderedReviews.every((review, index) => review === state.reviews[index]);
      if (!reviewsUnchanged) {
        const fragment = document.createDocumentFragment();
        state.reviews.forEach((review) => {
          fragment.append(renderReviewCard(review));
        });
        customList.replaceChildren(fragment);
        lastRenderedReviews = state.reviews.slice();
      }

      const pageSize = DISPLAY_PAGE_SIZE;
      const start = state.reviews.length ? (state.page - 1) * pageSize + 1 : 0;
      const end = state.reviews.length ? start + state.reviews.length - 1 : 0;
      customCount.textContent = state.reviews.length
        ? `${start}-${end} · ${state.totalCollected} reviews loaded`
        : state.busy ? "Loading reviews…" : "No matching reviews.";

      renderPaginator(topPagination, state);
      renderPaginator(bottomPagination, state);
    },
    isMounted() {
      const currentHeading = findReviewsHeading();
      const currentMainContainer = findReviewsContainer(currentHeading);
      const ownsCurrentPage = currentMainContainer === mainContainer;

      return ownsCurrentPage && [
        contentFilterWidget.root,
        ...(modeWidget ? [modeWidget.root] : []),
        customList,
        topPagination,
        bottomPagination,
        customCountRow,
        nativeList,
        nativeCountRow,
        nativeTopPagination,
        nativeBottomPagination,
      ].every((element) => element.isConnected);
    },
    destroy() {
      nativeListObserver.disconnect();
      nativeMutedFilterEnabled = false;
      applyCurrentNativeMutedFilter();
      contentFilterWidget.group.remove();
      modeWidget?.group.remove();
      if (nativeFilterGroup) {
        if (nativeFilterOriginalDisplay) {
          nativeFilterGroup.style.setProperty(
            "display",
            nativeFilterOriginalDisplay,
            nativeFilterOriginalPriority,
          );
        } else {
          nativeFilterGroup.style.removeProperty("display");
        }
      }
      customList.remove();
      topPagination.remove();
      bottomPagination.remove();
      customCountRow.remove();
      setElementVisible(nativeList, true);
      setElementVisible(nativeCountRow, true);
      setElementVisible(nativeTopPagination, true);
      setElementVisible(nativeBottomPagination, true);
    },
  };
}
